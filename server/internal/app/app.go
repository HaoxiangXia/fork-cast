package app

import (
	"crypto/md5"
	"crypto/subtle"
	"embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"net/http"
	"path"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/HaoxiangXia/fork-cast/server/internal/config"
	"github.com/HaoxiangXia/fork-cast/server/internal/engine"
	"github.com/HaoxiangXia/fork-cast/server/internal/netguard"
	"github.com/HaoxiangXia/fork-cast/server/internal/store"
)

//go:embed stats.html
var statsHTML []byte

var (
	deviceIDPattern = regexp.MustCompile(`^[a-zA-Z0-9_-]{1,80}$`)
	modelPattern    = regexp.MustCompile(`^[a-zA-Z0-9._:/-]{1,64}$`)
)

type Server struct {
	cfg       config.Config
	store     *store.Store
	engine    *engine.Engine
	webFS     fs.FS
	indexHTML []byte
	indexETag string
	nowFunc   func() time.Time
}

func New(cfg config.Config, st *store.Store, eng *engine.Engine, webFS fs.FS) *Server {
	s := &Server{
		cfg:     cfg,
		store:   st,
		engine:  eng,
		webFS:   webFS,
		nowFunc: time.Now,
	}
	if webFS != nil {
		if raw, err := fs.ReadFile(webFS, "index.html"); err == nil {
			s.indexHTML = raw
			sum := md5.Sum(raw)
			s.indexETag = `"` + hex.EncodeToString(sum[:8]) + `"`
		}
	}
	return s
}

// PublicHandler serves ONLY the public API and embedded Web frontend.
// /stats and /api/stats are intentionally NOT registered here.
func (s *Server) PublicHandler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/health", s.handleHealth)
	mux.HandleFunc("GET /api/quota", s.handleQuota)
	mux.HandleFunc("POST /api/decide", s.handleDecide)
	mux.HandleFunc("/", s.handleWeb)
	return withCORS(withSecurityHeaders(mux))
}

// AdminHandler serves ONLY the private stats dashboard and stats JSON API
// on a separate listener bound to Tailscale / loopback.
func (s *Server) AdminHandler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /stats", s.requireStatsAuth(s.handleStatsPage))
	mux.HandleFunc("GET /api/stats", s.requireStatsAuth(s.handleStatsAPI))
	mux.HandleFunc("GET /", func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/" {
			http.Redirect(w, r, "/stats", http.StatusFound)
			return
		}
		http.NotFound(w, r)
	})
	return withSecurityHeaders(mux)
}

func withSecurityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "no-referrer")
		next.ServeHTTP(w, r)
	})
}

func withCORS(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/api/") {
			w.Header().Set("Access-Control-Allow-Origin", "*")
			w.Header().Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
			w.Header().Set("Access-Control-Allow-Headers", "Content-Type, X-Device-Id, X-Client")
			// Never set Access-Control-Allow-Credentials: true with wildcard origin.
			if r.Method == http.MethodOptions {
				w.WriteHeader(http.StatusNoContent)
				return
			}
		}
		next.ServeHTTP(w, r)
	})
}

func (s *Server) requireStatsAuth(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if s.cfg.StatsToken == "" {
			next(w, r)
			return
		}
		auth := r.Header.Get("Authorization")
		if strings.HasPrefix(auth, "Bearer ") {
			token := strings.TrimSpace(strings.TrimPrefix(auth, "Bearer "))
			if subtle.ConstantTimeCompare([]byte(token), []byte(s.cfg.StatsToken)) == 1 {
				next(w, r)
				return
			}
		}
		if q := strings.TrimSpace(r.URL.Query().Get("token")); q != "" {
			if subtle.ConstantTimeCompare([]byte(q), []byte(s.cfg.StatsToken)) == 1 {
				next(w, r)
				return
			}
		}
		w.Header().Set("WWW-Authenticate", `Bearer realm="fork-cast-stats"`)
		writeError(w, http.StatusUnauthorized, "Unauthorized")
	}
}

func (s *Server) handleHealth(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"status":            "ok",
		"version":           config.Version,
		"mock_mode":         s.cfg.MockMode,
		"public_pool_model": s.cfg.PublicPoolModel,
	})
}

func (s *Server) handleQuota(w http.ResponseWriter, r *http.Request) {
	now := s.nowFunc()
	ip := netguard.ClientIP(r, s.cfg.TrustedProxies)
	devID := sanitizeDeviceID(r.Header.Get("X-Device-Id"), r.URL.Query().Get("device_id"))

	used, remaining, err := s.store.QuotaStatus(now, ip, devID, s.cfg.DailyFreeLimit, s.cfg.DailyIPLimit)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "读取配额状态失败")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"limit":       s.cfg.DailyFreeLimit,
		"used":        used,
		"remaining":   remaining,
		"date":        store.BeijingToday(now),
		"byok_active": false,
	})
}

type decideRequest struct {
	Craving            string                `json:"craving"`
	Exclusions         []string              `json:"exclusions"`
	Candidates         []string              `json:"candidates"`
	RecentHistory      []engine.HistoryEntry `json:"recent_history"`
	APIKey             string                `json:"api_key"`
	BaseURL            string                `json:"base_url"`
	Model              string                `json:"model"`
	DeviceID           string                `json:"device_id"`
	HistoryWindowHours *int                  `json:"history_window_hours"`
}

func (s *Server) handleDecide(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, config.MaxRequestBodyBytes)
	var req decideRequest
	dec := json.NewDecoder(r.Body)
	if err := dec.Decode(&req); err != nil {
		var maxErr *http.MaxBytesError
		if errors.As(err, &maxErr) {
			writeError(w, http.StatusRequestEntityTooLarge, "请求体过大（上限 64KB）")
			return
		}
		writeError(w, http.StatusBadRequest, "请求 JSON 格式无效")
		return
	}

	input, err := validateDecideRequest(req, s.cfg)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}

	now := s.nowFunc()
	ip := netguard.ClientIP(r, s.cfg.TrustedProxies)
	devID := sanitizeDeviceID(r.Header.Get("X-Device-Id"), req.DeviceID)
	isPlugin := isPluginRequest(r)

	var (
		reserved   bool
		quotaRem   int
		quotaLimit = s.cfg.DailyFreeLimit
	)

	if !input.HasBYOK && !s.cfg.MockMode {
		var allowed bool
		allowed, quotaRem, err = s.store.ReserveQuota(now, ip, devID, s.cfg.DailyFreeLimit, s.cfg.DailyIPLimit)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "配额检查失败")
			return
		}
		if !allowed {
			s.store.RecordQuota429(now)
			writeError(
				w,
				http.StatusTooManyRequests,
				fmt.Sprintf("今日 %d 次免费额度已用尽（北京时间次日重置）。请在设置中配置个人 API Key 继续使用！", s.cfg.DailyFreeLimit),
			)
			return
		}
		reserved = true
	} else {
		_, quotaRem, _ = s.store.QuotaStatus(now, ip, devID, s.cfg.DailyFreeLimit, s.cfg.DailyIPLimit)
	}

	started := time.Now()
	out, decErr := s.engine.Decide(r.Context(), input)
	latencyMS := float64(time.Since(started).Microseconds()) / 1000.0

	if decErr != nil {
		if reserved {
			_, _ = s.store.RefundQuota(now, ip, devID, s.cfg.DailyFreeLimit, s.cfg.DailyIPLimit)
		}
		s.store.RecordUpstreamError(now)
		var upErr *engine.UpstreamError
		if errors.As(decErr, &upErr) {
			writeError(w, upErr.Status, upErr.Message)
			return
		}
		writeError(w, http.StatusBadGateway, "决策服务调用失败")
		return
	}

	// Refund reserved quota for shortcuts (empty pool / single candidate / random mode).
	if reserved && !out.UsedModelCall {
		if rem, refErr := s.store.RefundQuota(now, ip, devID, s.cfg.DailyFreeLimit, s.cfg.DailyIPLimit); refErr == nil {
			quotaRem = rem
		}
		s.store.RecordShortcut(now)
	} else if !out.UsedModelCall {
		s.store.RecordShortcut(now)
	} else {
		s.store.RecordDecision(now, store.DecisionMetric{
			Byok:      input.HasBYOK,
			IsPlugin:  isPlugin,
			Model:     out.Model,
			Verdict:   string(out.Verdict),
			LatencyMS: latencyMS,
		})
	}

	out.QuotaRemaining = &quotaRem
	out.QuotaLimit = &quotaLimit
	writeJSON(w, http.StatusOK, out)
}

func validateDecideRequest(req decideRequest, cfg config.Config) (engine.Input, error) {
	craving := strings.TrimSpace(req.Craving)
	if craving == "" {
		return engine.Input{}, errors.New("诉求内容不能为空")
	}
	if utf8.RuneCountInString(craving) > config.MaxCravingRunes {
		return engine.Input{}, fmt.Errorf("诉求内容过长（最多 %d 字）", config.MaxCravingRunes)
	}

	if len(req.Candidates) == 0 {
		return engine.Input{}, errors.New("候选池不能为空")
	}
	if len(req.Candidates) > config.CandidatePoolCap {
		return engine.Input{}, fmt.Errorf("候选池数量超出上限（最多 %d 项）", config.CandidatePoolCap)
	}
	candidates, err := cleanStringList(req.Candidates, config.CandidatePoolCap, config.MaxItemRunes, "候选菜名")
	if err != nil {
		return engine.Input{}, err
	}
	if len(candidates) == 0 {
		return engine.Input{}, errors.New("候选池不能为空")
	}

	if len(req.Exclusions) > config.CandidatePoolCap {
		return engine.Input{}, fmt.Errorf("排除名单超出上限（最多 %d 项）", config.CandidatePoolCap)
	}
	exclusions, err := cleanStringList(req.Exclusions, config.CandidatePoolCap, config.MaxItemRunes, "排除项")
	if err != nil {
		return engine.Input{}, err
	}

	if len(req.RecentHistory) > config.MaxHistoryEntries {
		return engine.Input{}, fmt.Errorf("历史记录条数超出上限（最多 %d 条）", config.MaxHistoryEntries)
	}
	history := make([]engine.HistoryEntry, 0, len(req.RecentHistory))
	for _, h := range req.RecentHistory {
		cand := strings.TrimSpace(h.Candidate)
		if cand == "" {
			continue
		}
		if utf8.RuneCountInString(cand) > config.MaxItemRunes {
			return engine.Input{}, fmt.Errorf("历史菜名过长（最多 %d 字）", config.MaxItemRunes)
		}
		cr := strings.TrimSpace(h.Craving)
		if utf8.RuneCountInString(cr) > config.MaxCravingRunes {
			cr = string([]rune(cr)[:config.MaxCravingRunes])
		}
		ts := strings.TrimSpace(h.Timestamp)
		if len(ts) > 64 {
			ts = ts[:64]
		}
		history = append(history, engine.HistoryEntry{
			ID:          strings.TrimSpace(h.ID),
			Timestamp:   ts,
			Candidate:   cand,
			VerdictType: strings.TrimSpace(h.VerdictType),
			Craving:     cr,
		})
	}

	apiKey := strings.TrimSpace(req.APIKey)
	if len(apiKey) > config.MaxFieldBytes {
		return engine.Input{}, errors.New("API Key 长度超出限制")
	}
	baseURL := strings.TrimSpace(req.BaseURL)
	if len(baseURL) > config.MaxFieldBytes {
		return engine.Input{}, errors.New("自定义网关地址过长")
	}
	hasBYOK := apiKey != ""

	model := strings.TrimSpace(req.Model)
	if hasBYOK && model != "" {
		if !modelPattern.MatchString(model) {
			return engine.Input{}, errors.New("模型名称格式不合法")
		}
	}

	winHours := cfg.HistoryWindow
	if req.HistoryWindowHours != nil {
		if *req.HistoryWindowHours < 1 || *req.HistoryWindowHours > 8760 {
			return engine.Input{}, errors.New("防腻回溯窗口必须在 1 到 8760 小时之间")
		}
		winHours = *req.HistoryWindowHours
	}

	return engine.Input{
		Craving:            craving,
		Exclusions:         exclusions,
		Candidates:         candidates,
		RecentHistory:      history,
		APIKey:             apiKey,
		BaseURL:            baseURL,
		Model:              model,
		HasBYOK:            hasBYOK,
		HistoryWindowHours: winHours,
	}, nil
}

func cleanStringList(raw []string, maxCount, maxRunes int, label string) ([]string, error) {
	seen := make(map[string]struct{}, len(raw))
	out := make([]string, 0, len(raw))
	for _, item := range raw {
		clean := strings.TrimSpace(item)
		if clean == "" {
			continue
		}
		if utf8.RuneCountInString(clean) > maxRunes {
			return nil, fmt.Errorf("%s过长（最多 %d 字）", label, maxRunes)
		}
		if _, dup := seen[clean]; dup {
			continue
		}
		seen[clean] = struct{}{}
		out = append(out, clean)
		if len(out) > maxCount {
			return nil, fmt.Errorf("%s数量超出上限（最多 %d 项）", label, maxCount)
		}
	}
	return out, nil
}

func sanitizeDeviceID(headerVal, bodyVal string) string {
	for _, cand := range []string{headerVal, bodyVal} {
		v := strings.TrimSpace(cand)
		if v != "" && deviceIDPattern.MatchString(v) {
			return v
		}
	}
	return "unknown_dev"
}

func isPluginRequest(r *http.Request) bool {
	client := strings.ToLower(strings.TrimSpace(r.Header.Get("X-Client")))
	if client == "orahako-plugin" || client == "plugin" {
		return true
	}
	if client == "web" {
		return false
	}
	ref := strings.ToLower(r.Header.Get("Referer"))
	orig := strings.ToLower(r.Header.Get("Origin"))
	return strings.Contains(ref, "orahako") || strings.Contains(orig, "orahako")
}

func (s *Server) handleWeb(w http.ResponseWriter, r *http.Request) {
	if s.webFS == nil || len(s.indexHTML) == 0 {
		writeJSON(w, http.StatusOK, map[string]string{
			"service": "fork-cast",
			"version": config.Version,
			"message": "web bundle not embedded",
		})
		return
	}
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		http.Error(w, "Method Not Allowed", http.StatusMethodNotAllowed)
		return
	}

	cleaned := strings.TrimPrefix(path.Clean("/"+r.URL.Path), "/")
	if cleaned == "" || cleaned == "index.html" {
		s.serveIndex(w, r)
		return
	}
	if f, err := s.webFS.Open(cleaned); err == nil {
		stat, statErr := f.Stat()
		_ = f.Close()
		if statErr == nil && !stat.IsDir() {
			if strings.HasPrefix(cleaned, "assets/") || strings.HasPrefix(cleaned, "fonts/") {
				w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
			} else {
				w.Header().Set("Cache-Control", "no-cache, must-revalidate")
			}
			http.FileServer(http.FS(s.webFS)).ServeHTTP(w, r)
			return
		}
	}
	if strings.HasPrefix(cleaned, "api/") {
		writeError(w, http.StatusNotFound, "Not Found")
		return
	}
	s.serveIndex(w, r)
}

func (s *Server) serveIndex(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-cache, must-revalidate")
	w.Header().Set("ETag", s.indexETag)
	w.Header().Set("Content-Type", "text/html; charset=utf-8")

	if r.Header.Get("If-None-Match") == s.indexETag {
		w.WriteHeader(http.StatusNotModified)
		return
	}
	ua := strings.ToLower(r.UserAgent())
	isMobile := strings.Contains(ua, "iphone") || strings.Contains(ua, "ipad") ||
		strings.Contains(ua, "android") || strings.Contains(ua, "mobile") || strings.Contains(ua, "harmony")
	isShare := r.URL.Query().Get("share") == "1"
	if r.Method == http.MethodGet {
		s.store.RecordPageView(s.nowFunc(), isShare, isMobile)
	}
	w.WriteHeader(http.StatusOK)
	if r.Method == http.MethodGet {
		_, _ = w.Write(s.indexHTML)
	}
}

func (s *Server) handleStatsPage(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Content-Security-Policy", "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(statsHTML)
}

func (s *Server) handleStatsAPI(w http.ResponseWriter, r *http.Request) {
	days := 14
	if raw := strings.TrimSpace(r.URL.Query().Get("days")); raw != "" {
		v, err := strconv.Atoi(raw)
		if err != nil || v < 1 || v > 90 {
			writeError(w, http.StatusBadRequest, "days 参数必须在 1 到 90 之间")
			return
		}
		days = v
	}
	summary, err := s.store.StatsSummary(s.nowFunc(), days)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "查询统计数据失败")
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, summary)
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeError(w http.ResponseWriter, status int, detail string) {
	writeJSON(w, status, map[string]string{"detail": detail})
}

// Keep unused embed import satisfied via statsHTML directive.
var _ embed.FS
