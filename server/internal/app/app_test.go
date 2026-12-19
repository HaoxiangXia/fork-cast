package app

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"path/filepath"
	"strings"
	"testing"
	"testing/fstest"

	"github.com/HaoxiangXia/fork-cast/server/internal/config"
	"github.com/HaoxiangXia/fork-cast/server/internal/engine"
	"github.com/HaoxiangXia/fork-cast/server/internal/store"
)

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func newTestServer(t *testing.T, cfg config.Config, rt http.RoundTripper) (*Server, *store.Store) {
	t.Helper()
	st, err := store.Open(filepath.Join(t.TempDir(), "test.db"), 30)
	if err != nil {
		t.Fatalf("open store: %v", err)
	}
	t.Cleanup(func() { _ = st.Close() })

	var client *http.Client
	if rt != nil {
		client = &http.Client{Transport: rt}
	}
	eng := engine.New(cfg, client)
	webFS := fstest.MapFS{
		"index.html": &fstest.MapFile{Data: []byte("<html><body>fork-cast-test</body></html>")},
	}
	return New(cfg, st, eng, webFS), st
}

func baseCfg() config.Config {
	return config.Config{
		MockMode:        false,
		DailyFreeLimit:  2,
		DailyIPLimit:    3,
		HistoryWindow:   48,
		PublicPoolModel: config.DefaultGeminiModel,
		GeminiAPIKey:    "server-gemini-key",
		GeminiModel:     config.DefaultGeminiModel,
		GeminiBaseURL:   config.DefaultGeminiBaseURL,
		JevModel:        config.DefaultJevModel,
		TypeSafeBaseURL: config.DefaultTypeSafeBaseURL,
		D1Model:         config.DefaultD1Model,
		LiquidBaseURL:   config.DefaultLiquidBaseURL,
		TrustedProxies:  []netip.Prefix{netip.MustParsePrefix("127.0.0.1/32")},
	}
}

func TestPublicMuxHidesStatsAndDeadEndpoints(t *testing.T) {
	cfg := baseCfg()
	cfg.MockMode = true
	srv, _ := newTestServer(t, cfg, nil)
	pub := srv.PublicHandler()

	for _, tc := range []struct {
		method string
		path   string
	}{
		{"GET", "/stats"},
		{"GET", "/api/stats"},
		{"GET", "/api/candidates"},
		{"POST", "/api/candidates"},
		{"DELETE", "/api/candidates/foo"},
		{"GET", "/api/history"},
		{"POST", "/api/history/revoke"},
		{"POST", "/api/blind-box"},
		{"GET", "/api/copy"},
	} {
		req := httptest.NewRequest(tc.method, tc.path, nil)
		rr := httptest.NewRecorder()
		pub.ServeHTTP(rr, req)
		if tc.method == "GET" && tc.path == "/stats" {
			// /stats on public mux must NOT return the stats dashboard.
			if strings.Contains(rr.Body.String(), "独立内网运维看板") {
				t.Fatalf("public mux leaked stats dashboard on %s %s", tc.method, tc.path)
			}
			continue
		}
		if rr.Code != http.StatusNotFound && rr.Code != http.StatusMethodNotAllowed {
			t.Fatalf("expected 404/405 for %s %s on public mux, got %d", tc.method, tc.path, rr.Code)
		}
	}
}

func TestAdminMuxServesStatsAndOptionalToken(t *testing.T) {
	cfg := baseCfg()
	cfg.StatsToken = "secret-token-123"
	srv, _ := newTestServer(t, cfg, nil)
	admin := srv.AdminHandler()

	// GET /stats HTML shell is served without token (no sensitive data embedded)
	rrPage := httptest.NewRecorder()
	admin.ServeHTTP(rrPage, httptest.NewRequest("GET", "/stats", nil))
	if rrPage.Code != http.StatusOK {
		t.Fatalf("expected 200 for /stats shell, got %d", rrPage.Code)
	}
	// Query token must NOT be accepted on /api/stats -> 401
	rrQuery := httptest.NewRecorder()
	admin.ServeHTTP(rrQuery, httptest.NewRequest("GET", "/api/stats?token=secret-token-123", nil))
	if rrQuery.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 with query token, got %d", rrQuery.Code)
	}
	// Without token -> 401
	rr := httptest.NewRecorder()
	admin.ServeHTTP(rr, httptest.NewRequest("GET", "/api/stats", nil))
	if rr.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 without token, got %d", rr.Code)
	}
	// With bearer token -> 200
	req := httptest.NewRequest("GET", "/api/stats?days=7", nil)
	req.Header.Set("Authorization", "Bearer secret-token-123")
	rr2 := httptest.NewRecorder()
	admin.ServeHTTP(rr2, req)
	if rr2.Code != http.StatusOK {
		t.Fatalf("expected 200 with valid token, got %d", rr2.Code)
	}
}

func TestCORSDisablesCredentialsAnd304DoesNotDoubleCountPV(t *testing.T) {
	cfg := baseCfg()
	srv, st := newTestServer(t, cfg, nil)
	pub := srv.PublicHandler()

	// CORS check
	req := httptest.NewRequest("GET", "/api/health", nil)
	req.Header.Set("Origin", "https://evil.example")
	rr := httptest.NewRecorder()
	pub.ServeHTTP(rr, req)
	if rr.Header().Get("Access-Control-Allow-Credentials") != "" {
		t.Fatalf("expected no Access-Control-Allow-Credentials header")
	}
	if rr.Header().Get("Access-Control-Allow-Origin") != "*" {
		t.Fatalf("expected wildcard ACAO, got %q", rr.Header().Get("Access-Control-Allow-Origin"))
	}

	// First GET / counts PV = 1
	rr1 := httptest.NewRecorder()
	pub.ServeHTTP(rr1, httptest.NewRequest("GET", "/", nil))
	etag := rr1.Header().Get("ETag")
	if rr1.Code != http.StatusOK || etag == "" {
		t.Fatalf("expected 200 with ETag, got %d %q", rr1.Code, etag)
	}
	// Conditional GET / returns 304 and does NOT increment PV
	req304 := httptest.NewRequest("GET", "/", nil)
	req304.Header.Set("If-None-Match", etag)
	rr304 := httptest.NewRecorder()
	pub.ServeHTTP(rr304, req304)
	if rr304.Code != http.StatusNotModified {
		t.Fatalf("expected 304, got %d", rr304.Code)
	}
	sum, _ := st.StatsSummary(srv.nowFunc(), 1)
	if sum.Today.PageViews != 1 {
		t.Fatalf("expected PV=1 after 304 revalidation, got %d", sum.Today.PageViews)
	}
}

func TestBYOKFailureIsolationAndShortcutQuotaRefund(t *testing.T) {
	// Mock upstream that fails 401 for BYOK bad key and 500 for public server key.
	rt := roundTripFunc(func(r *http.Request) (*http.Response, error) {
		code := http.StatusInternalServerError
		if r.Header.Get("x-goog-api-key") == "bad-byok" {
			code = http.StatusUnauthorized
		}
		return &http.Response{
			StatusCode: code,
			Body:       http.NoBody,
			Header:     make(http.Header),
		}, nil
	})
	cfg := baseCfg()
	srv, st := newTestServer(t, cfg, rt)
	pub := srv.PublicHandler()

	// 1. Spontaneous shortcut refunds quota (remaining stays 2).
	shortBody, _ := json.Marshal(map[string]any{
		"craving":    "随便都行",
		"candidates": []string{"拉面", "麦当劳"},
		"device_id":  "dev_short",
	})
	rrShort := httptest.NewRecorder()
	pub.ServeHTTP(rrShort, httptest.NewRequest("POST", "/api/decide", bytes.NewReader(shortBody)))
	if rrShort.Code != http.StatusOK {
		t.Fatalf("shortcut expected 200, got %d: %s", rrShort.Code, rrShort.Body.String())
	}
	var shortResp engine.Output
	_ = json.Unmarshal(rrShort.Body.Bytes(), &shortResp)
	if shortResp.QuotaRemaining == nil || *shortResp.QuotaRemaining != 2 {
		t.Fatalf("shortcut must refund quota to 2, got %+v", shortResp.QuotaRemaining)
	}

	// 2. BYOK 401 returns 401 directly (NO silent mock fallback!).
	byokBody, _ := json.Marshal(map[string]any{
		"craving":    "想吃热汤面",
		"candidates": []string{"拉面", "麦当劳"},
		"api_key":    "bad-byok",
		"model":      "gemini-decision-1",
	})
	rrByok := httptest.NewRecorder()
	pub.ServeHTTP(rrByok, httptest.NewRequest("POST", "/api/decide", bytes.NewReader(byokBody)))
	if rrByok.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for bad BYOK key, got %d: %s", rrByok.Code, rrByok.Body.String())
	}

	// 3. Public pool upstream 500 returns 502 and refunds quota!
	pubBody, _ := json.Marshal(map[string]any{
		"craving":    "想吃热汤面",
		"candidates": []string{"拉面", "麦当劳"},
		"device_id":  "dev_pub",
	})
	rrPub := httptest.NewRecorder()
	pub.ServeHTTP(rrPub, httptest.NewRequest("POST", "/api/decide", bytes.NewReader(pubBody)))
	if rrPub.Code != http.StatusBadGateway {
		t.Fatalf("expected 502 for upstream 500, got %d: %s", rrPub.Code, rrPub.Body.String())
	}
	_, rem, _ := st.QuotaStatus(srv.nowFunc(), "192.0.2.1", "dev_pub", cfg.DailyFreeLimit, cfg.DailyIPLimit)
	if rem != 2 {
		t.Fatalf("expected quota refunded to 2 after upstream 502, got %d", rem)
	}
}

func TestValidationRejectsOversizedPoolAndUnsafeCustomURL(t *testing.T) {
	cfg := baseCfg()
	cfg.MockMode = false
	srv, _ := newTestServer(t, cfg, nil)
	pub := srv.PublicHandler()

	// 37 candidates rejected
	tooMany := make([]string, 37)
	for i := range tooMany {
		tooMany[i] = "菜" + string(rune('A'+i%26)) + string(rune('0'+i/26))
	}
	body1, _ := json.Marshal(map[string]any{"craving": "想吃点啥", "candidates": tooMany})
	rr1 := httptest.NewRecorder()
	pub.ServeHTTP(rr1, httptest.NewRequest("POST", "/api/decide", bytes.NewReader(body1)))
	if rr1.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for >36 candidates, got %d", rr1.Code)
	}

	// SSRF base_url rejected
	body2, _ := json.Marshal(map[string]any{
		"craving":    "想吃面",
		"candidates": []string{"拉面", "米饭"},
		"api_key":    "k",
		"base_url":   "http://169.254.169.254/metadata",
	})
	rr2 := httptest.NewRecorder()
	pub.ServeHTTP(rr2, httptest.NewRequest("POST", "/api/decide", bytes.NewReader(body2)))
	if rr2.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for SSRF base_url, got %d: %s", rr2.Code, rr2.Body.String())
	}

	// XSS in model rejected
	body3, _ := json.Marshal(map[string]any{
		"craving":    "想吃面",
		"candidates": []string{"拉面", "米饭"},
		"api_key":    "k",
		"model":      "<img src=x onerror=alert(1)>",
	})
	rr3 := httptest.NewRecorder()
	pub.ServeHTTP(rr3, httptest.NewRequest("POST", "/api/decide", bytes.NewReader(body3)))
	if rr3.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for XSS model name, got %d", rr3.Code)
	}
}

func TestIsD1ModelNoFalseSubstringMatch(t *testing.T) {
	if config.IsD1Model("custom-model-d1-test") {
		t.Fatalf("expected custom-model-d1-test NOT to match D1")
	}
	if !config.IsD1Model("d1") || !config.IsD1Model("d1:free") || !config.IsD1Model("liquid/d1") {
		t.Fatalf("expected valid D1 identifiers to match")
	}
}
