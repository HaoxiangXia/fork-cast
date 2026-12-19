package netguard

import (
	"net/http"
	"net/netip"
	"testing"
)

func TestValidateUpstreamURLBlocksSSRF(t *testing.T) {
	blocked := []string{
		"http://api.typesafe.ai",
		"https://127.0.0.1/v1beta/decisions",
		"https://localhost/v1beta/decisions",
		"https://169.254.169.254/metadata/instance",
		"https://10.0.0.1/test",
		"https://172.16.5.4/test",
		"https://192.168.1.1/test",
		"https://100.64.0.35/api/stats",
		"https://[::1]/test",
		"https://[::ffff:127.0.0.1]/test",
		"https://[::ffff:169.254.169.254]/test",
		"https://user:pass@api.typesafe.ai",
		"https://api.typesafe.ai:8080",
		"https://eat.march7th.codes",
		"https://eat.march7th.codes.",
		"https://eat.march7th.codes./v1/systemone",
		"https://localhost./test",
		"https://mybox.tail1234.ts.net",
		"https://mybox.tail1234.ts.net.",
		"file:///etc/passwd",
		"gopher://127.0.0.1:6379",
	}
	for _, raw := range blocked {
		if _, err := ValidateUpstreamURL(raw); err == nil {
			t.Errorf("expected URL %q to be blocked, but it passed", raw)
		}
	}

	allowed := []string{
		"https://api.typesafe.ai",
		"https://api.liquid.ai/decisions",
		"https://generativelanguage.googleapis.com/v1beta/decisions",
		"https://ai-gateway.vercel.sh/typesafe",
		"https://gateway.example.com:443/v1",
	}
	for _, raw := range allowed {
		if _, err := ValidateUpstreamURL(raw); err != nil {
			t.Errorf("expected URL %q to be allowed, got error: %v", raw, err)
		}
	}
}

func TestClientIPTrustsOnlyConfiguredProxies(t *testing.T) {
	trusted := []netip.Prefix{netip.MustParsePrefix("127.0.0.1/32")}

	// Untrusted peer spoofing CF-Connecting-IP and X-Forwarded-For must be ignored.
	r1, _ := http.NewRequest("GET", "/api/quota", nil)
	r1.RemoteAddr = "198.51.100.7:54321"
	r1.Header.Set("CF-Connecting-IP", "203.0.113.99")
	r1.Header.Set("X-Forwarded-For", "203.0.113.88")
	if got := ClientIP(r1, trusted); got != "198.51.100.7" {
		t.Fatalf("expected direct peer IP 198.51.100.7, got %s", got)
	}

	// Trusted proxy with CF-Connecting-IP should use CF-Connecting-IP.
	r2, _ := http.NewRequest("GET", "/api/quota", nil)
	r2.RemoteAddr = "127.0.0.1:12345"
	r2.Header.Set("CF-Connecting-IP", "203.0.113.42")
	r2.Header.Set("X-Forwarded-For", "198.51.100.1, 203.0.113.42")
	if got := ClientIP(r2, trusted); got != "203.0.113.42" {
		t.Fatalf("expected CF-Connecting-IP 203.0.113.42, got %s", got)
	}

	// Trusted proxy with spoofed first hop in XFF picks rightmost untrusted hop.
	r3, _ := http.NewRequest("GET", "/api/quota", nil)
	r3.RemoteAddr = "127.0.0.1:12345"
	r3.Header.Set("X-Forwarded-For", "1.1.1.1, 203.0.113.55, 127.0.0.1")
	if got := ClientIP(r3, trusted); got != "203.0.113.55" {
		t.Fatalf("expected rightmost untrusted hop 203.0.113.55, got %s", got)
	}
}
