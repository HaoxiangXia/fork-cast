package store

import (
	"database/sql"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"time"

	_ "modernc.org/sqlite"
)

var BeijingLoc = time.FixedZone("CST", 8*3600)

func BeijingToday(now time.Time) string {
	return now.In(BeijingLoc).Format("20060102")
}

type Store struct {
	db            *sql.DB
	retentionDays int
}

func Open(dbPath string, retentionDays int) (*Store, error) {
	if retentionDays < 1 {
		retentionDays = 90
	}
	if dbPath != ":memory:" {
		if err := os.MkdirAll(filepath.Dir(dbPath), 0o750); err != nil {
			return nil, fmt.Errorf("create db dir: %w", err)
		}
	}
	dsn := dbPath
	if dbPath != ":memory:" {
		dsn = fmt.Sprintf("file:%s?_pragma=journal_mode(WAL)&_pragma=busy_timeout(5000)&_pragma=synchronous(NORMAL)&_pragma=foreign_keys(ON)", dbPath)
	}
	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, fmt.Errorf("open sqlite: %w", err)
	}
	db.SetMaxOpenConns(1)
	db.SetMaxIdleConns(1)

	s := &Store{db: db, retentionDays: retentionDays}
	if err := s.migrate(); err != nil {
		_ = db.Close()
		return nil, err
	}
	return s, nil
}

func (s *Store) Close() error {
	return s.db.Close()
}

func (s *Store) migrate() error {
	const schema = `
CREATE TABLE IF NOT EXISTS quota_device_daily (
	day TEXT NOT NULL,
	ip TEXT NOT NULL,
	device_id TEXT NOT NULL,
	used INTEGER NOT NULL DEFAULT 0,
	PRIMARY KEY (day, ip, device_id)
);
CREATE TABLE IF NOT EXISTS quota_ip_daily (
	day TEXT NOT NULL,
	ip TEXT NOT NULL,
	used INTEGER NOT NULL DEFAULT 0,
	PRIMARY KEY (day, ip)
);
CREATE TABLE IF NOT EXISTS stats_daily (
	day TEXT PRIMARY KEY,
	page_views INTEGER NOT NULL DEFAULT 0,
	share_views INTEGER NOT NULL DEFAULT 0,
	mobile_views INTEGER NOT NULL DEFAULT 0,
	desktop_views INTEGER NOT NULL DEFAULT 0,
	decide_total INTEGER NOT NULL DEFAULT 0,
	decide_byok INTEGER NOT NULL DEFAULT 0,
	decide_public INTEGER NOT NULL DEFAULT 0,
	decide_plugin INTEGER NOT NULL DEFAULT 0,
	decide_web INTEGER NOT NULL DEFAULT 0,
	quota_429 INTEGER NOT NULL DEFAULT 0,
	upstream_error INTEGER NOT NULL DEFAULT 0,
	shortcut_calls INTEGER NOT NULL DEFAULT 0,
	latency_ms_sum REAL NOT NULL DEFAULT 0,
	latency_samples INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS stats_verdict_daily (
	day TEXT NOT NULL,
	verdict TEXT NOT NULL,
	count INTEGER NOT NULL DEFAULT 0,
	PRIMARY KEY (day, verdict)
);
CREATE TABLE IF NOT EXISTS stats_model_daily (
	day TEXT NOT NULL,
	model TEXT NOT NULL,
	count INTEGER NOT NULL DEFAULT 0,
	PRIMARY KEY (day, model)
);
`
	if _, err := s.db.Exec(schema); err != nil {
		return fmt.Errorf("migrate sqlite schema: %w", err)
	}
	return nil
}

// QuotaStatus returns the effective used and remaining quota for (ip, deviceID),
// respecting both the per-device limit and the per-IP hard ceiling.
func (s *Store) QuotaStatus(now time.Time, ip, deviceID string, deviceLimit, ipLimit int) (used, remaining int, err error) {
	day := BeijingToday(now)
	var devUsed, ipUsed int
	if err = s.db.QueryRow(
		`SELECT used FROM quota_device_daily WHERE day = ? AND ip = ? AND device_id = ?`,
		day, ip, deviceID,
	).Scan(&devUsed); err != nil && err != sql.ErrNoRows {
		return 0, 0, err
	}
	if err = s.db.QueryRow(
		`SELECT used FROM quota_ip_daily WHERE day = ? AND ip = ?`,
		day, ip,
	).Scan(&ipUsed); err != nil && err != sql.ErrNoRows {
		return 0, 0, err
	}
	devRem := deviceLimit - devUsed
	ipRem := ipLimit - ipUsed
	rem := devRem
	if ipRem < rem {
		rem = ipRem
	}
	if rem < 0 {
		rem = 0
	}
	return devUsed, rem, nil
}

// ReserveQuota atomically reserves 1 quota unit against both (day, ip, deviceID)
// and (day, ip) ceilings inside a single SQLite transaction.
func (s *Store) ReserveQuota(now time.Time, ip, deviceID string, deviceLimit, ipLimit int) (allowed bool, remaining int, err error) {
	day := BeijingToday(now)
	tx, err := s.db.Begin()
	if err != nil {
		return false, 0, err
	}
	defer func() {
		if err != nil {
			_ = tx.Rollback()
		}
	}()

	// Evict stale days opportunistically.
	if _, err = tx.Exec(`DELETE FROM quota_device_daily WHERE day < ?`, day); err != nil {
		return false, 0, err
	}
	if _, err = tx.Exec(`DELETE FROM quota_ip_daily WHERE day < ?`, day); err != nil {
		return false, 0, err
	}

	var devUsed, ipUsed int
	if err = tx.QueryRow(
		`SELECT used FROM quota_device_daily WHERE day = ? AND ip = ? AND device_id = ?`,
		day, ip, deviceID,
	).Scan(&devUsed); err != nil && err != sql.ErrNoRows {
		return false, 0, err
	}
	if err = tx.QueryRow(
		`SELECT used FROM quota_ip_daily WHERE day = ? AND ip = ?`,
		day, ip,
	).Scan(&ipUsed); err != nil && err != sql.ErrNoRows {
		return false, 0, err
	}

	if devUsed >= deviceLimit || ipUsed >= ipLimit {
		err = tx.Commit()
		return false, 0, err
	}

	devUsed++
	ipUsed++
	if _, err = tx.Exec(
		`INSERT INTO quota_device_daily(day, ip, device_id, used) VALUES(?, ?, ?, ?)
		 ON CONFLICT(day, ip, device_id) DO UPDATE SET used = excluded.used`,
		day, ip, deviceID, devUsed,
	); err != nil {
		return false, 0, err
	}
	if _, err = tx.Exec(
		`INSERT INTO quota_ip_daily(day, ip, used) VALUES(?, ?, ?)
		 ON CONFLICT(day, ip) DO UPDATE SET used = excluded.used`,
		day, ip, ipUsed,
	); err != nil {
		return false, 0, err
	}

	if err = tx.Commit(); err != nil {
		return false, 0, err
	}
	devRem := deviceLimit - devUsed
	ipRem := ipLimit - ipUsed
	rem := devRem
	if ipRem < rem {
		rem = ipRem
	}
	if rem < 0 {
		rem = 0
	}
	return true, rem, nil
}

// RefundQuota returns 1 reserved quota unit (e.g. for non-model shortcuts or upstream errors).
func (s *Store) RefundQuota(now time.Time, ip, deviceID string, deviceLimit, ipLimit int) (int, error) {
	day := BeijingToday(now)
	tx, err := s.db.Begin()
	if err != nil {
		return 0, err
	}
	defer func() {
		if err != nil {
			_ = tx.Rollback()
		}
	}()

	if _, err = tx.Exec(
		`UPDATE quota_device_daily SET used = MAX(0, used - 1) WHERE day = ? AND ip = ? AND device_id = ?`,
		day, ip, deviceID,
	); err != nil {
		return 0, err
	}
	if _, err = tx.Exec(
		`UPDATE quota_ip_daily SET used = MAX(0, used - 1) WHERE day = ? AND ip = ?`,
		day, ip,
	); err != nil {
		return 0, err
	}

	var devUsed, ipUsed int
	if err = tx.QueryRow(
		`SELECT used FROM quota_device_daily WHERE day = ? AND ip = ? AND device_id = ?`,
		day, ip, deviceID,
	).Scan(&devUsed); err != nil && err != sql.ErrNoRows {
		return 0, err
	}
	if err = tx.QueryRow(
		`SELECT used FROM quota_ip_daily WHERE day = ? AND ip = ?`,
		day, ip,
	).Scan(&ipUsed); err != nil && err != sql.ErrNoRows {
		return 0, err
	}

	if err = tx.Commit(); err != nil {
		return 0, err
	}
	devRem := deviceLimit - devUsed
	ipRem := ipLimit - ipUsed
	rem := devRem
	if ipRem < rem {
		rem = ipRem
	}
	if rem < 0 {
		rem = 0
	}
	return rem, nil
}

func (s *Store) RecordPageView(now time.Time, isShare, isMobile bool) {
	day := BeijingToday(now)
	shareInc, mobInc, deskInc := 0, 0, 1
	if isShare {
		shareInc = 1
	}
	if isMobile {
		mobInc = 1
		deskInc = 0
	}
	_, _ = s.db.Exec(
		`INSERT INTO stats_daily(day, page_views, share_views, mobile_views, desktop_views)
		 VALUES(?, 1, ?, ?, ?)
		 ON CONFLICT(day) DO UPDATE SET
		   page_views = page_views + 1,
		   share_views = share_views + excluded.share_views,
		   mobile_views = mobile_views + excluded.mobile_views,
		   desktop_views = desktop_views + excluded.desktop_views`,
		day, shareInc, mobInc, deskInc,
	)
	s.pruneStats(now)
}

func (s *Store) RecordQuota429(now time.Time) {
	day := BeijingToday(now)
	_, _ = s.db.Exec(
		`INSERT INTO stats_daily(day, quota_429) VALUES(?, 1)
		 ON CONFLICT(day) DO UPDATE SET quota_429 = quota_429 + 1`,
		day,
	)
}

func (s *Store) RecordUpstreamError(now time.Time) {
	day := BeijingToday(now)
	_, _ = s.db.Exec(
		`INSERT INTO stats_daily(day, upstream_error) VALUES(?, 1)
		 ON CONFLICT(day) DO UPDATE SET upstream_error = upstream_error + 1`,
		day,
	)
}

func (s *Store) RecordShortcut(now time.Time) {
	day := BeijingToday(now)
	_, _ = s.db.Exec(
		`INSERT INTO stats_daily(day, shortcut_calls) VALUES(?, 1)
		 ON CONFLICT(day) DO UPDATE SET shortcut_calls = shortcut_calls + 1`,
		day,
	)
}

type DecisionMetric struct {
	Byok      bool
	IsPlugin  bool
	Model     string
	Verdict   string
	LatencyMS float64
}

func (s *Store) RecordDecision(now time.Time, m DecisionMetric) {
	day := BeijingToday(now)
	if m.LatencyMS < 0 {
		m.LatencyMS = 0
	}
	byokInc, pubInc, pluginInc, webInc := 0, 1, 0, 1
	if m.Byok {
		byokInc = 1
		pubInc = 0
	}
	if m.IsPlugin {
		pluginInc = 1
		webInc = 0
	}
	model := m.Model
	if model == "" {
		model = "unknown"
	}

	tx, err := s.db.Begin()
	if err != nil {
		return
	}
	_, _ = tx.Exec(
		`INSERT INTO stats_daily(
		   day, decide_total, decide_byok, decide_public, decide_plugin, decide_web, latency_ms_sum, latency_samples
		 ) VALUES(?, 1, ?, ?, ?, ?, ?, 1)
		 ON CONFLICT(day) DO UPDATE SET
		   decide_total = decide_total + 1,
		   decide_byok = decide_byok + excluded.decide_byok,
		   decide_public = decide_public + excluded.decide_public,
		   decide_plugin = decide_plugin + excluded.decide_plugin,
		   decide_web = decide_web + excluded.decide_web,
		   latency_ms_sum = latency_ms_sum + excluded.latency_ms_sum,
		   latency_samples = latency_samples + 1`,
		day, byokInc, pubInc, pluginInc, webInc, m.LatencyMS,
	)
	if m.Verdict != "" {
		_, _ = tx.Exec(
			`INSERT INTO stats_verdict_daily(day, verdict, count) VALUES(?, ?, 1)
			 ON CONFLICT(day, verdict) DO UPDATE SET count = count + 1`,
			day, m.Verdict,
		)
	}
	_, _ = tx.Exec(
		`INSERT INTO stats_model_daily(day, model, count) VALUES(?, ?, 1)
		 ON CONFLICT(day, model) DO UPDATE SET count = count + 1`,
		day, model,
	)
	_ = tx.Commit()
	s.pruneStats(now)
}

func (s *Store) pruneStats(now time.Time) {
	cutoff := now.In(BeijingLoc).AddDate(0, 0, -s.retentionDays).Format("20060102")
	_, _ = s.db.Exec(`DELETE FROM stats_daily WHERE day < ?`, cutoff)
	_, _ = s.db.Exec(`DELETE FROM stats_verdict_daily WHERE day < ?`, cutoff)
	_, _ = s.db.Exec(`DELETE FROM stats_model_daily WHERE day < ?`, cutoff)
}

type DayStats struct {
	Date           string         `json:"date"`
	Key            string         `json:"key"`
	PageViews      int            `json:"page_views"`
	ShareViews     int            `json:"share_views"`
	MobileViews    int            `json:"mobile_views"`
	DesktopViews   int            `json:"desktop_views"`
	DecideTotal    int            `json:"decide_total"`
	DecideByok     int            `json:"decide_byok"`
	DecidePublic   int            `json:"decide_public"`
	DecidePlugin   int            `json:"decide_plugin"`
	DecideWeb      int            `json:"decide_web"`
	Quota429       int            `json:"quota_429"`
	UpstreamError  int            `json:"upstream_error"`
	ShortcutCalls  int            `json:"shortcut_calls"`
	LatencyMSSum   float64        `json:"latency_ms_sum"`
	LatencySamples int            `json:"latency_samples"`
	AvgLatencyMS   float64        `json:"avg_latency_ms"`
	Verdicts       map[string]int `json:"verdicts"`
	Models         map[string]int `json:"models"`
}

type StatsSummary struct {
	Timezone  string     `json:"timezone"`
	UpdatedAt string     `json:"updated_at"`
	Days      int        `json:"days"`
	Today     DayStats   `json:"today"`
	Totals    DayStats   `json:"totals"`
	Series    []DayStats `json:"series"`
}

func newEmptyDay(dateStr, key string) DayStats {
	return DayStats{
		Date:     dateStr,
		Key:      key,
		Verdicts: map[string]int{},
		Models:   map[string]int{},
	}
}

func round1(v float64) float64 {
	return float64(int(v*10+0.5)) / 10
}

func (s *Store) StatsSummary(now time.Time, days int) (StatsSummary, error) {
	if days < 1 {
		days = 1
	}
	if days > 90 {
		days = 90
	}
	today := now.In(BeijingLoc)
	start := today.AddDate(0, 0, -(days - 1))
	startKey := start.Format("20060102")

	byDay := make(map[string]DayStats, days)
	rows, err := s.db.Query(
		`SELECT day, page_views, share_views, mobile_views, desktop_views,
		        decide_total, decide_byok, decide_public, decide_plugin, decide_web,
		        quota_429, upstream_error, shortcut_calls, latency_ms_sum, latency_samples
		 FROM stats_daily WHERE day >= ?`,
		startKey,
	)
	if err != nil {
		return StatsSummary{}, err
	}
	defer rows.Close()
	for rows.Next() {
		var d DayStats
		if err := rows.Scan(
			&d.Key, &d.PageViews, &d.ShareViews, &d.MobileViews, &d.DesktopViews,
			&d.DecideTotal, &d.DecideByok, &d.DecidePublic, &d.DecidePlugin, &d.DecideWeb,
			&d.Quota429, &d.UpstreamError, &d.ShortcutCalls, &d.LatencyMSSum, &d.LatencySamples,
		); err != nil {
			return StatsSummary{}, err
		}
		d.Verdicts = map[string]int{}
		d.Models = map[string]int{}
		byDay[d.Key] = d
	}

	vRows, err := s.db.Query(
		`SELECT day, verdict, count FROM stats_verdict_daily WHERE day >= ?`,
		startKey,
	)
	if err == nil {
		defer vRows.Close()
		for vRows.Next() {
			var day, v string
			var cnt int
			if scanErr := vRows.Scan(&day, &v, &cnt); scanErr == nil {
				d, ok := byDay[day]
				if !ok {
					d = newEmptyDay("", day)
				}
				d.Verdicts[v] = cnt
				byDay[day] = d
			}
		}
	}

	mRows, err := s.db.Query(
		`SELECT day, model, count FROM stats_model_daily WHERE day >= ?`,
		startKey,
	)
	if err == nil {
		defer mRows.Close()
		for mRows.Next() {
			var day, m string
			var cnt int
			if scanErr := mRows.Scan(&day, &m, &cnt); scanErr == nil {
				d, ok := byDay[day]
				if !ok {
					d = newEmptyDay("", day)
				}
				d.Models[m] = cnt
				byDay[day] = d
			}
		}
	}

	series := make([]DayStats, 0, days)
	totals := newEmptyDay("", "")
	for i := days - 1; i >= 0; i-- {
		dt := today.AddDate(0, 0, -i)
		key := dt.Format("20060102")
		dateStr := dt.Format("2006-01-02")
		d, ok := byDay[key]
		if !ok {
			d = newEmptyDay(dateStr, key)
		} else {
			d.Date = dateStr
			d.Key = key
		}
		if d.LatencySamples > 0 {
			d.AvgLatencyMS = round1(d.LatencyMSSum / float64(d.LatencySamples))
		}
		series = append(series, d)

		totals.PageViews += d.PageViews
		totals.ShareViews += d.ShareViews
		totals.MobileViews += d.MobileViews
		totals.DesktopViews += d.DesktopViews
		totals.DecideTotal += d.DecideTotal
		totals.DecideByok += d.DecideByok
		totals.DecidePublic += d.DecidePublic
		totals.DecidePlugin += d.DecidePlugin
		totals.DecideWeb += d.DecideWeb
		totals.Quota429 += d.Quota429
		totals.UpstreamError += d.UpstreamError
		totals.ShortcutCalls += d.ShortcutCalls
		totals.LatencyMSSum += d.LatencyMSSum
		totals.LatencySamples += d.LatencySamples
		for k, v := range d.Verdicts {
			totals.Verdicts[k] += v
		}
		for k, v := range d.Models {
			totals.Models[k] += v
		}
	}
	if totals.LatencySamples > 0 {
		totals.AvgLatencyMS = round1(totals.LatencyMSSum / float64(totals.LatencySamples))
	}
	// Keep JSON map ordering deterministic when callers inspect.
	_ = sort.Strings

	todayStats := series[len(series)-1]
	return StatsSummary{
		Timezone:  "Asia/Shanghai (UTC+8)",
		UpdatedAt: today.Format(time.RFC3339),
		Days:      days,
		Today:     todayStats,
		Totals:    totals,
		Series:    series,
	}, nil
}
