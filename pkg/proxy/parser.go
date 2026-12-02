package proxy

import (
	"fmt"
	"net"
	"strconv"
	"strings"
)

// ParseProxy parses proxy strings in formats:
//   - host:port
//   - host:port:user:pass
//   - user:pass@host:port
//
// optionally prefixed with http://, https:// (treated as http) or socks5://.
// No prefix means http.
func ParseProxy(raw string) (ProxyInfo, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return ProxyInfo{}, fmt.Errorf("empty proxy string")
	}

	scheme := SchemeHTTP
	for _, prefix := range []string{"http://", "https://", "socks5://"} {
		if strings.HasPrefix(raw, prefix) {
			if prefix == "socks5://" {
				scheme = SchemeSOCKS5
			}
			raw = strings.TrimPrefix(raw, prefix)
			break
		}
	}

	var info ProxyInfo
	// Strip user:pass@ prefix if present
	if idx := strings.LastIndex(raw, "@"); idx != -1 {
		userPass := raw[:idx]
		hostPort := raw[idx+1:]
		parts := strings.SplitN(userPass, ":", 2)
		if len(parts) != 2 {
			return ProxyInfo{}, fmt.Errorf("invalid proxy format: credentials must be user:pass")
		}
		info = ProxyInfo{Scheme: scheme, Address: hostPort, Username: parts[0], Password: parts[1]}
	} else {
		// host:port or host:port:user:pass
		parts := strings.SplitN(raw, ":", 4)
		switch len(parts) {
		case 2: // host:port
			info = ProxyInfo{Scheme: scheme, Address: raw}
		case 4: // host:port:user:pass
			info = ProxyInfo{
				Scheme:   scheme,
				Address:  parts[0] + ":" + parts[1],
				Username: parts[2],
				Password: parts[3],
			}
		default:
			// The raw string is not echoed: it may carry credentials.
			return ProxyInfo{}, fmt.Errorf("invalid proxy format: expected host:port or host:port:user:pass")
		}
	}
	if err := ValidateAddress(info.Address); err != nil {
		return ProxyInfo{}, err
	}
	return info, nil
}

// ValidateAddress requires host:port with a non-empty host and a port in
// 1-65535. A proxy without a usable address must never be treated as "no
// proxy": that would send traffic direct from the real IP.
func ValidateAddress(addr string) error {
	host, port, err := net.SplitHostPort(addr)
	if err != nil || host == "" || strings.ContainsAny(host, "@/") {
		return fmt.Errorf("invalid proxy address: expected host:port")
	}
	if n, err := strconv.Atoi(port); err != nil || n < 1 || n > 65535 {
		return fmt.Errorf("invalid proxy port")
	}
	return nil
}
