package netguard

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"strings"
	"time"
)

var (
	// PresetHosts are the official upstream decision API gateways.
	PresetHosts = map[string]struct{}{
		"api.typesafe.ai":                     {},
		"ai-gateway.vercel.sh":                {},
		"api.liquid.ai":                       {},
		"generativelanguage.googleapis.com":   {},
	}

	cgnatPrefix      = netip.MustParsePrefix("100.64.0.0/10")
	benchPrefix      = netip.MustParsePrefix("198.18.0.0/15")
	docV4Prefixes    = []netip.Prefix{
		netip.MustParsePrefix("192.0.0.0/24"),
		netip.MustParsePrefix("192.0.2.0/24"),
		netip.MustParsePrefix("198.51.100.0/24"),
		netip.MustParsePrefix("203.0.113.0/24"),
		netip.MustParsePrefix("240.0.0.0/4"),
	}
	docV6Prefix      = netip.MustParsePrefix("2001:db8::/32")
	nat64WellKnown   = netip.MustParsePrefix("64:ff9b::/96")
	nat64Local       = netip.MustParsePrefix("64:ff9b:1::/48")
	thisNetV4Prefix  = netip.MustParsePrefix("0.0.0.0/8")

	ErrUnsafeURL = errors.New("unsafe or disallowed upstream base_url")
)

// ValidateUpstreamURL ensures the URL is a valid public HTTPS endpoint (no userinfo,
// no non-443 port, no IP literal pointing to internal/reserved networks, no self-reference).
func ValidateUpstreamURL(raw string) (*url.URL, error) {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil {
		return nil, fmt.Errorf("%w: invalid URL", ErrUnsafeURL)
	}
	if !strings.EqualFold(u.Scheme, "https") {
		return nil, fmt.Errorf("%w: only https:// scheme is allowed", ErrUnsafeURL)
	}
	if u.User != nil {
		return nil, fmt.Errorf("%w: userinfo in URL is not allowed", ErrUnsafeURL)
	}
	host := strings.TrimRight(strings.ToLower(u.Hostname()), ".")
	if host == "" {
		return nil, fmt.Errorf("%w: empty hostname", ErrUnsafeURL)
	}
	if host == "localhost" || strings.HasSuffix(host, ".localhost") ||
		strings.HasSuffix(host, ".local") || strings.HasSuffix(host, ".internal") {
		return nil, fmt.Errorf("%w: internal hostname is blocked", ErrUnsafeURL)
	}
	if host == "eat.march7th.codes" || strings.HasSuffix(host, ".ts.net") {
		return nil, fmt.Errorf("%w: disallowed hostname", ErrUnsafeURL)
	}
	port := u.Port()
	if port != "" && port != "443" {
		return nil, fmt.Errorf("%w: only port 443 is allowed", ErrUnsafeURL)
	}
	if addr, err := netip.ParseAddr(host); err == nil {
		if !IsPublicIP(addr) {
			return nil, fmt.Errorf("%w: non-public IP literal is blocked", ErrUnsafeURL)
		}
	}
	return u, nil
}

// IsPublicIP reports whether addr is a globally routable unicast IP (not loopback,
// private, link-local, metadata, CGNAT/Tailscale, multicast, or reserved).
func IsPublicIP(addr netip.Addr) bool {
	if !addr.IsValid() {
		return false
	}
	addr = addr.Unmap()
	if addr.IsLoopback() ||
		addr.IsPrivate() ||
		addr.IsLinkLocalUnicast() ||
		addr.IsLinkLocalMulticast() ||
		addr.IsMulticast() ||
		addr.IsUnspecified() ||
		addr.IsInterfaceLocalMulticast() {
		return false
	}
	if addr.Is4() {
		if thisNetV4Prefix.Contains(addr) || cgnatPrefix.Contains(addr) || benchPrefix.Contains(addr) {
			return false
		}
		for _, p := range docV4Prefixes {
			if p.Contains(addr) {
				return false
			}
		}
		return true
	}
	if docV6Prefix.Contains(addr) || nat64WellKnown.Contains(addr) || nat64Local.Contains(addr) {
		return false
	}
	return true
}

// NewSafeHTTPClient returns a pooled HTTP client that blocks SSRF via DNS rebinding
// by validating every resolved IP at dial time and refusing HTTP redirects.
func NewSafeHTTPClient(timeout time.Duration) *http.Client {
	dialer := &net.Dialer{
		Timeout:   5 * time.Second,
		KeepAlive: 30 * time.Second,
	}
	resolver := net.DefaultResolver

	transport := &http.Transport{
		Proxy:                 nil, // Ignore HTTP_PROXY env for upstream user URLs to prevent proxy SSRF bypasses.
		ForceAttemptHTTP2:     true,
		MaxIdleConns:          32,
		MaxIdleConnsPerHost:   8,
		IdleConnTimeout:       60 * time.Second,
		TLSHandshakeTimeout:   8 * time.Second,
		ResponseHeaderTimeout: timeout,
		ExpectContinueTimeout: 1 * time.Second,
		DialContext: func(ctx context.Context, network, addr string) (net.Conn, error) {
			host, port, err := net.SplitHostPort(addr)
			if err != nil {
				return nil, fmt.Errorf("%w: invalid address", ErrUnsafeURL)
			}
			if port != "443" {
				return nil, fmt.Errorf("%w: disallowed port %s", ErrUnsafeURL, port)
			}
			if ip, err := netip.ParseAddr(host); err == nil {
				if !IsPublicIP(ip) {
					return nil, fmt.Errorf("%w: blocked IP %s", ErrUnsafeURL, ip)
				}
				return dialer.DialContext(ctx, network, net.JoinHostPort(ip.Unmap().String(), port))
			}

			ips, err := resolver.LookupNetIP(ctx, "ip", host)
			if err != nil || len(ips) == 0 {
				return nil, fmt.Errorf("failed to resolve upstream host %q", host)
			}
			for _, ip := range ips {
				if !IsPublicIP(ip) {
					return nil, fmt.Errorf("%w: host %q resolved to blocked IP %s", ErrUnsafeURL, host, ip)
				}
			}
			// Dial the validated IP directly to eliminate DNS rebinding window.
			var lastErr error
			for _, ip := range ips {
				conn, err := dialer.DialContext(ctx, network, net.JoinHostPort(ip.Unmap().String(), port))
				if err == nil {
					return conn, nil
				}
				lastErr = err
			}
			return nil, lastErr
		},
	}

	return &http.Client{
		Timeout:   timeout,
		Transport: transport,
		CheckRedirect: func(_ *http.Request, _ []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}
}

// ClientIP extracts the real client IP safely: proxy headers (CF-Connecting-IP,
// then rightmost untrusted X-Forwarded-For hop) are honored ONLY if r.RemoteAddr
// belongs to trustedProxies.
func ClientIP(r *http.Request, trustedProxies []netip.Prefix) string {
	remoteIP := parseRemoteIP(r.RemoteAddr)
	if remoteIP.IsValid() && isTrusted(remoteIP, trustedProxies) {
		if cf := strings.TrimSpace(r.Header.Get("CF-Connecting-IP")); cf != "" {
			if addr, err := netip.ParseAddr(cf); err == nil {
				return addr.Unmap().String()
			}
		}
		if xff := r.Header.Get("X-Forwarded-For"); xff != "" {
			parts := strings.Split(xff, ",")
			for i := len(parts) - 1; i >= 0; i-- {
				p := strings.TrimSpace(parts[i])
				if addr, err := netip.ParseAddr(p); err == nil {
					unmapped := addr.Unmap()
					if !isTrusted(unmapped, trustedProxies) {
						return unmapped.String()
					}
				}
			}
			if first := strings.TrimSpace(parts[0]); first != "" {
				if addr, err := netip.ParseAddr(first); err == nil {
					return addr.Unmap().String()
				}
			}
		}
	}
	if remoteIP.IsValid() {
		return remoteIP.Unmap().String()
	}
	return "127.0.0.1"
}

func parseRemoteIP(remoteAddr string) netip.Addr {
	host := remoteAddr
	if h, _, err := net.SplitHostPort(remoteAddr); err == nil {
		host = h
	}
	if addr, err := netip.ParseAddr(strings.TrimSpace(host)); err == nil {
		return addr.Unmap()
	}
	return netip.Addr{}
}

func isTrusted(ip netip.Addr, prefixes []netip.Prefix) bool {
	ip = ip.Unmap()
	for _, p := range prefixes {
		if p.Contains(ip) {
			return true
		}
	}
	return false
}
