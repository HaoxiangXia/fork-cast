package engine

import (
	"context"
	"io"
	"net/http"
	"strings"
	"sync"
	"testing"

	"github.com/HaoxiangXia/fork-cast/server/internal/config"
)

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) {
	return f(r)
}

func TestConcurrentRandomAndDuelRaceFree(t *testing.T) {
	cfg := config.Config{
		MockMode:         true,
		PublicPoolModel:  config.DefaultGeminiModel,
		UpstreamTimeoutS: 5,
	}
	eng := New(cfg, nil)
	pool := []string{"麻辣烫", "重庆小面", "兰州牛肉面", "黄焖鸡米饭", "减脂轻食沙拉"}

	var wg sync.WaitGroup
	for i := 0; i < 32; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			craving := "今天好纠结，麻辣烫还是重庆小面"
			if idx%2 == 0 {
				craving = "随便都行"
			}
			out, err := eng.Decide(context.Background(), Input{
				Craving:    craving,
				Candidates: pool,
				Model:      "gemini-decision-1",
			})
			if err != nil {
				t.Errorf("unexpected error: %v", err)
				return
			}
			if out.Verdict == VerdictDilemmaDuel {
				if len(out.Alternatives) != 2 {
					t.Errorf("expected 2 duel alternatives, got %v", out.Alternatives)
				}
			} else if out.Primary == nil || *out.Primary == "" {
				t.Errorf("expected non-empty primary decision for verdict %s", out.Verdict)
			}
		}(i)
	}
	wg.Wait()
}

func TestMockDuelPrefersMentionedContenders(t *testing.T) {
	cfg := config.Config{
		MockMode:         true,
		PublicPoolModel:  config.DefaultGeminiModel,
		UpstreamTimeoutS: 5,
	}
	eng := New(cfg, nil)
	pool := []string{"兰州牛肉面", "麻辣烫", "重庆小面", "黄焖鸡米饭", "减脂轻食沙拉"}

	out, err := eng.Decide(context.Background(), Input{
		Craving:    "今天好纠结，麻辣烫还是重庆小面",
		Candidates: pool,
		Model:      "gemini-decision-1",
	})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if out.Verdict != VerdictDilemmaDuel {
		t.Fatalf("expected dilemma_duel, got %s", out.Verdict)
	}
	got := map[string]bool{}
	for _, c := range out.Alternatives {
		got[c] = true
	}
	if !got["麻辣烫"] || !got["重庆小面"] {
		t.Fatalf("expected alternatives [麻辣烫, 重庆小面], got %v", out.Alternatives)
	}
}

func TestBYOKJevDoesNotRouteToLiquidWhenServerHasLiquidKey(t *testing.T) {
	var seenHost string
	client := &http.Client{
		Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
			seenHost = r.URL.Host
			body := `{"answers":{"is_achievable":{"noul":0.9},"is_indifferent":{"noul":0.1},"candidate_choice":{"confidence":0.8,"probabilities":{"麻辣烫":0.8,"黄焖鸡米饭":0.2}}}}`
			return &http.Response{
				StatusCode: http.StatusOK,
				Header:     http.Header{"Content-Type": []string{"application/json"}},
				Body:       io.NopCloser(strings.NewReader(body)),
			}, nil
		}),
	}
	cfg := config.Config{
		MockMode:         false,
		PublicPoolModel:  config.DefaultGeminiModel,
		JevModel:         config.DefaultJevModel,
		LiquidAPIKey:     "server-liquid-key",
		TypeSafeAPIKey:   "",
		TypeSafeBaseURL:  config.DefaultTypeSafeBaseURL,
		LiquidBaseURL:    config.DefaultLiquidBaseURL,
		UpstreamTimeoutS: 5,
	}
	eng := New(cfg, client)

	_, err := eng.Decide(context.Background(), Input{
		Craving:    "想吃辣的",
		Candidates: []string{"麻辣烫", "黄焖鸡米饭"},
		Model:      "jev-latest",
		APIKey:     "ts_user_personal_key",
		HasBYOK:    true,
	})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if seenHost != "api.typesafe.ai" {
		t.Fatalf("expected BYOK jev-latest to route to api.typesafe.ai, got %q", seenHost)
	}
}
