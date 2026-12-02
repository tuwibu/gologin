package proxy

import (
	"strings"
	"testing"
)

func TestParseProxy(t *testing.T) {
	tests := []struct {
		in   string
		want ProxyInfo
		err  bool
	}{
		{"1.2.3.4:8080", ProxyInfo{Scheme: "http", Address: "1.2.3.4:8080"}, false},
		{"1.2.3.4:8080:u:p", ProxyInfo{Scheme: "http", Address: "1.2.3.4:8080", Username: "u", Password: "p"}, false},
		{"u:p@1.2.3.4:8080", ProxyInfo{Scheme: "http", Address: "1.2.3.4:8080", Username: "u", Password: "p"}, false},
		{"http://u:p@h:1", ProxyInfo{Scheme: "http", Address: "h:1", Username: "u", Password: "p"}, false},
		{"https://h:1", ProxyInfo{Scheme: "http", Address: "h:1"}, false},
		{"socks5://h:1080", ProxyInfo{Scheme: "socks5", Address: "h:1080"}, false},
		{"socks5://u:p@h:1080", ProxyInfo{Scheme: "socks5", Address: "h:1080", Username: "u", Password: "p"}, false},
		{"socks5://h:1080:u:p", ProxyInfo{Scheme: "socks5", Address: "h:1080", Username: "u", Password: "p"}, false},
		{"", ProxyInfo{}, true},
		{"justhost", ProxyInfo{}, true},
		// No usable address must be rejected, never read as "no proxy" (direct = real IP).
		{"socks5://u:p@", ProxyInfo{}, true},
		{"u:p8080", ProxyInfo{}, true},
		{"h:", ProxyInfo{}, true},
		{":8080", ProxyInfo{}, true},
		{"h:notaport", ProxyInfo{}, true},
		{"h:0:u:p", ProxyInfo{}, true},
		{"h:70000", ProxyInfo{}, true},
	}
	for _, tc := range tests {
		got, err := ParseProxy(tc.in)
		if (err != nil) != tc.err {
			t.Errorf("%q: err = %v, wantErr %v", tc.in, err, tc.err)
			continue
		}
		if got != tc.want {
			t.Errorf("%q: got %+v, want %+v", tc.in, got, tc.want)
		}
	}
}

// Parse errors end up in logs and UI; they must not echo the proxy password.
func TestParseProxy_ErrorDoesNotLeakCredentials(t *testing.T) {
	for _, in := range []string{"socks5://user:s3cretpw@", "h:1:user:s3cretpw:extra:x", "a:b:c"} {
		_, err := ParseProxy(in + "s3cretpw")
		if err == nil {
			continue
		}
		if strings.Contains(err.Error(), "s3cretpw") {
			t.Errorf("%q: error leaks credentials: %v", in, err)
		}
	}
}
