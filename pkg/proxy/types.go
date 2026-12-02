package proxy

import "time"

// Proxy schemes understood by the parser, checker and geo lookup.
const (
	SchemeHTTP   = "http"
	SchemeSOCKS5 = "socks5"
)

// ProxyInfo holds structured information about a proxy.
type ProxyInfo struct {
	Scheme   string // "http" (default) | "socks5"
	Address  string // host:port
	Username string // optional
	Password string // optional
}

// CheckResult holds the result of a proxy connectivity check.
type CheckResult struct {
	ProxyID string        `json:"proxy_id"`
	IP      string        `json:"ip"`
	Country string        `json:"country"`
	IsAlive bool          `json:"is_alive"`
	Latency time.Duration `json:"latency_ms"`
	Error   string        `json:"error,omitempty"`
}
