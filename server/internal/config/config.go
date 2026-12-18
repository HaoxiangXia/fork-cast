package config

import (
	"net/netip"
	"os"
	"strconv"
	"strings"
)

const (
	Version              = "2.0.0"
	CandidatePoolCap     = 36
	MaxHistoryEntries    = 120
	MaxCravingRunes      = 400
	MaxItemRunes         = 64
	MaxFieldBytes        = 512
	MaxDeviceIDLen       = 80
	MaxRequestBodyBytes  = 64 * 1024
	DefaultHistoryWindow = 48
	StatsRetentionDays   = 90
)

const (
	DefaultGeminiBaseURL   = "https://generativelanguage.googleapis.com/v1beta/decisions"
	DefaultTypeSafeBaseURL = "https://api.typesafe.ai"
	DefaultVercelBaseURL   = "https://ai-gateway.vercel.sh/typesafe"
	DefaultLiquidBaseURL   = "https://api.liquid.ai/decisions"

	DefaultGeminiModel = "gemini-decision-1"
	DefaultJevModel    = "jev-latest"
	DefaultD1Model     = "d1:free"
)

type Config struct {
	Host             string
	Port             string
	AdminAddr        string
	StatsToken       string
	DataDir          string
	DBPath           string
	MockMode         bool
	DailyFreeLimit   int
	DailyIPLimit     int
	HistoryWindow    int
	UpstreamTimeoutS int
	TrustedProxies   []netip.Prefix

	GeminiAPIKey    string
	GeminiModel     string
	GeminiBaseURL   string
	TypeSafeAPIKey  string
	JevModel        string
	TypeSafeBaseURL string
	LiquidAPIKey    string
	D1Model         string
	LiquidBaseURL   string
	PublicPoolModel string
}

func Load() Config {
	loadDotEnv(".env")
	loadDotEnv("../.env")

	geminiModel := envOr("GEMINI_DECISION_MODEL", DefaultGeminiModel)
	jevModel := envOr("JEV_MODEL", DefaultJevModel)
	d1Model := envOr("D1_MODEL", DefaultD1Model)
	publicModel := envOr("PUBLIC_POOL_MODEL", geminiModel)
	dataDir := envOr("DATA_DIR", "data")

	tsKey := firstNonEmpty(
		os.Getenv("TYPESAFE_API_KEY"),
		os.Getenv("AI_GATEWAY_API_KEY"),
		os.Getenv("VERCEL_API_KEY"),
	)
	tsBase := NormalizeTypeSafeBaseURL(os.Getenv("TYPESAFE_BASE_URL"), false)
	if tsBase == "" {
		if HasVercelKeyPrefix(tsKey) {
			tsBase = DefaultVercelBaseURL
		} else {
			tsBase = DefaultTypeSafeBaseURL
		}
	}

	liquidBase := NormalizeTypeSafeBaseURL(os.Getenv("LIQUID_BASE_URL"), true)
	if liquidBase == "" {
		liquidBase = DefaultLiquidBaseURL
	}

	dbPath := strings.TrimSpace(os.Getenv("DB_PATH"))
	if dbPath == "" {
		dbPath = strings.TrimRight(dataDir, "/") + "/fork-cast.db"
	}

	trustedRaw := envOr(
		"TRUSTED_PROXIES",
		"127.0.0.1/32,::1/128,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16",
	)

	return Config{
		Host:             envOr("HOST", "0.0.0.0"),
		Port:             envOr("PORT", "8000"),
		AdminAddr:        envOrDefaultAllowEmpty("ADMIN_ADDR", "127.0.0.1:8001"),
		StatsToken:       strings.TrimSpace(os.Getenv("STATS_TOKEN")),
		DataDir:          dataDir,
		DBPath:           dbPath,
		MockMode:         envBool("MOCK_MODE", false),
		DailyFreeLimit:   envInt("DAILY_FREE_LIMIT", 10, 1, 10000),
		DailyIPLimit:     envInt("DAILY_IP_LIMIT", 30, 1, 100000),
		HistoryWindow:    envInt("HISTORY_WINDOW_HOURS", DefaultHistoryWindow, 1, 8760),
		UpstreamTimeoutS: envInt("UPSTREAM_TIMEOUT_SECONDS", 20, 3, 60),
		TrustedProxies:   parsePrefixes(trustedRaw),

		GeminiAPIKey:    strings.TrimSpace(os.Getenv("GEMINI_API_KEY")),
		GeminiModel:     geminiModel,
		GeminiBaseURL:   NormalizeGeminiBaseURL(os.Getenv("GEMINI_BASE_URL")),
		TypeSafeAPIKey:  tsKey,
		JevModel:        jevModel,
		TypeSafeBaseURL: tsBase,
		LiquidAPIKey:    strings.TrimSpace(os.Getenv("LIQUID_API_KEY")),
		D1Model:         d1Model,
		LiquidBaseURL:   liquidBase,
		PublicPoolModel: publicModel,
	}
}

func HasVercelKeyPrefix(key string) bool {
	return strings.HasPrefix(key, "vck_") ||
		strings.HasPrefix(key, "vcl_") ||
		strings.HasPrefix(key, "vercel_")
}

func IsD1Model(model string) bool {
	m := strings.ToLower(strings.TrimSpace(model))
	return m == "d1" || strings.HasPrefix(m, "d1:") || strings.HasPrefix(m, "liquid/")
}

func IsGeminiDecisionModel(model string) bool {
	m := strings.ToLower(strings.TrimSpace(model))
	return m == "gemini" ||
		m == "gemini-decision" ||
		m == "gemini-decision-1" ||
		strings.HasPrefix(m, "gemini-decision-")
}

func ResolveModelName(model string, cfg Config) string {
	m := strings.TrimSpace(model)
	if m == "" {
		return cfg.PublicPoolModel
	}
	switch strings.ToLower(m) {
	case "gemini", "gemini-decision", "gemini-decision-1":
		return cfg.GeminiModel
	case "d1":
		return cfg.D1Model
	case "jev":
		return cfg.JevModel
	default:
		return m
	}
}

func NormalizeTypeSafeBaseURL(raw string, isLiquid bool) string {
	cleaned := strings.TrimRight(strings.TrimSpace(raw), "/")
	if cleaned == "" {
		return ""
	}
	for _, suffix := range []string{"/v1/systemone", "/systemone", "/v1"} {
		if strings.HasSuffix(cleaned, suffix) {
			cleaned = strings.TrimRight(strings.TrimSuffix(cleaned, suffix), "/")
			break
		}
	}
	if (isLiquid || strings.Contains(strings.ToLower(cleaned), "liquid.ai")) &&
		strings.EqualFold(cleaned, "https://api.liquid.ai") {
		return DefaultLiquidBaseURL
	}
	return cleaned
}

func NormalizeGeminiBaseURL(raw string) string {
	cleaned := strings.TrimRight(strings.TrimSpace(raw), "/")
	if cleaned == "" {
		return DefaultGeminiBaseURL
	}
	if strings.HasSuffix(cleaned, "/v1beta/decisions") {
		return cleaned
	}
	if strings.HasSuffix(cleaned, "/v1beta") {
		return cleaned + "/decisions"
	}
	return cleaned + "/v1beta/decisions"
}

func envOr(key, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return fallback
}

func envOrDefaultAllowEmpty(key, fallback string) string {
	if v, ok := os.LookupEnv(key); ok {
		return strings.TrimSpace(v)
	}
	return fallback
}

func envInt(key string, fallback, minVal, maxVal int) int {
	raw := strings.TrimSpace(os.Getenv(key))
	if raw == "" {
		return fallback
	}
	v, err := strconv.Atoi(raw)
	if err != nil {
		return fallback
	}
	if v < minVal {
		return minVal
	}
	if v > maxVal {
		return maxVal
	}
	return v
}

func envBool(key string, fallback bool) bool {
	raw := strings.ToLower(strings.TrimSpace(os.Getenv(key)))
	switch raw {
	case "1", "true", "yes", "on":
		return true
	case "0", "false", "no", "off":
		return false
	default:
		return fallback
	}
}

func firstNonEmpty(values ...string) string {
	for _, v := range values {
		if trimmed := strings.TrimSpace(v); trimmed != "" {
			return trimmed
		}
	}
	return ""
}

func parsePrefixes(raw string) []netip.Prefix {
	var out []netip.Prefix
	for _, part := range strings.Split(raw, ",") {
		s := strings.TrimSpace(part)
		if s == "" {
			continue
		}
		if p, err := netip.ParsePrefix(s); err == nil {
			out = append(out, p)
			continue
		}
		if addr, err := netip.ParseAddr(s); err == nil {
			bits := 128
			if addr.Is4() {
				bits = 32
			}
			out = append(out, netip.PrefixFrom(addr, bits))
		}
	}
	return out
}

// loadDotEnv reads simple KEY=VALUE lines if the file exists without overriding real env vars.
func loadDotEnv(path string) {
	data, err := os.ReadFile(path)
	if err != nil {
		return
	}
	for _, line := range strings.Split(string(data), "\n") {
		line = strings.TrimSpace(line)
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		line = strings.TrimPrefix(line, "export ")
		idx := strings.IndexByte(line, '=')
		if idx <= 0 {
			continue
		}
		k := strings.TrimSpace(line[:idx])
		v := strings.TrimSpace(line[idx+1:])
		if len(v) >= 2 && ((v[0] == '"' && v[len(v)-1] == '"') || (v[0] == '\'' && v[len(v)-1] == '\'')) {
			v = v[1 : len(v)-1]
		}
		if _, exists := os.LookupEnv(k); !exists {
			_ = os.Setenv(k, v)
		}
	}
}
