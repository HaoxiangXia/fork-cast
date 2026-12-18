package store

import (
	"path/filepath"
	"sync"
	"testing"
	"time"
)

func TestQuotaReserveRefundAndIPCeiling(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "test.db")
	st, err := Open(dbPath, 30)
	if err != nil {
		t.Fatalf("open store: %v", err)
	}
	defer st.Close()

	now := time.Date(2026, 12, 19, 10, 0, 0, 0, BeijingLoc)

	// Device limit = 2, IP limit = 3
	allowed, rem, err := st.ReserveQuota(now, "203.0.113.10", "dev_1", 2, 3)
	if err != nil || !allowed || rem != 1 {
		t.Fatalf("step1 got allowed=%v rem=%d err=%v", allowed, rem, err)
	}
	allowed, rem, err = st.ReserveQuota(now, "203.0.113.10", "dev_1", 2, 3)
	if err != nil || !allowed || rem != 0 {
		t.Fatalf("step2 got allowed=%v rem=%d err=%v", allowed, rem, err)
	}
	// Third call same device blocked.
	allowed, rem, err = st.ReserveQuota(now, "203.0.113.10", "dev_1", 2, 3)
	if err != nil || allowed || rem != 0 {
		t.Fatalf("step3 expected blocked, got allowed=%v rem=%d err=%v", allowed, rem, err)
	}
	// Rotating device_id still shares IP ceiling of 3.
	allowed, rem, err = st.ReserveQuota(now, "203.0.113.10", "dev_2", 2, 3)
	if err != nil || !allowed || rem != 0 {
		t.Fatalf("step4 dev_2 expected allowed with 0 rem due to IP cap, got allowed=%v rem=%d err=%v", allowed, rem, err)
	}
	allowed, _, err = st.ReserveQuota(now, "203.0.113.10", "dev_3", 2, 3)
	if err != nil || allowed {
		t.Fatalf("step5 dev_3 expected blocked by IP ceiling, got allowed=%v err=%v", allowed, err)
	}
	// Refund returns 1 slot.
	rem, err = st.RefundQuota(now, "203.0.113.10", "dev_2", 2, 3)
	if err != nil || rem != 1 {
		t.Fatalf("refund expected rem=1, got rem=%d err=%v", rem, err)
	}
}

func TestConcurrentQuotaReserveNoOvershoot(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "conc.db")
	st, err := Open(dbPath, 30)
	if err != nil {
		t.Fatalf("open store: %v", err)
	}
	defer st.Close()

	now := time.Now()
	const workers = 25
	var (
		wg      sync.WaitGroup
		mu      sync.Mutex
		allowed int
	)
	wg.Add(workers)
	for i := 0; i < workers; i++ {
		go func() {
			defer wg.Done()
			ok, _, err := st.ReserveQuota(now, "203.0.113.9", "dev_x", 5, 10)
			if err != nil {
				t.Errorf("reserve error: %v", err)
				return
			}
			if ok {
				mu.Lock()
				allowed++
				mu.Unlock()
			}
		}()
	}
	wg.Wait()
	if allowed != 5 {
		t.Fatalf("expected exactly 5 reservations allowed, got %d", allowed)
	}
}

func TestStatsAggregationAndRetention(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "stats.db")
	st, err := Open(dbPath, 7)
	if err != nil {
		t.Fatalf("open store: %v", err)
	}
	defer st.Close()

	oldDay := time.Date(2025, 1, 1, 12, 0, 0, 0, BeijingLoc)
	now := time.Date(2026, 12, 19, 12, 0, 0, 0, BeijingLoc)
	st.RecordPageView(oldDay, false, false)
	st.RecordPageView(now, true, true)
	st.RecordDecision(now, DecisionMetric{
		Byok:      true,
		IsPlugin:  true,
		Model:     "jev-latest",
		Verdict:   "decisive_pick",
		LatencyMS: 120,
	})
	st.RecordQuota429(now)
	st.RecordUpstreamError(now)
	st.RecordShortcut(now)

	summary, err := st.StatsSummary(now, 7)
	if err != nil {
		t.Fatalf("stats summary: %v", err)
	}
	if summary.Today.PageViews != 1 || summary.Today.ShareViews != 1 || summary.Today.MobileViews != 1 {
		t.Fatalf("unexpected pv stats: %+v", summary.Today)
	}
	if summary.Today.DecideTotal != 1 || summary.Today.DecideByok != 1 || summary.Today.DecidePlugin != 1 {
		t.Fatalf("unexpected decision stats: %+v", summary.Today)
	}
	if summary.Today.Quota429 != 1 || summary.Today.UpstreamError != 1 || summary.Today.ShortcutCalls != 1 {
		t.Fatalf("unexpected ops stats: %+v", summary.Today)
	}
	if summary.Totals.PageViews != 1 {
		t.Fatalf("old day should have been pruned, totals=%+v", summary.Totals)
	}
}
