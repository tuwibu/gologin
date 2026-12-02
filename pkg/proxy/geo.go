package proxy

import (
	"context"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"net/url"
	"time"

	xproxy "golang.org/x/net/proxy"
)

// GeoInfo holds the location/network metadata returned by the IP-lookup worker.
// Mirrors v1 CheckProxyResponse — see https://ip.goprofile.workers.dev/ip.
type GeoInfo struct {
	Query    string `json:"query"`    // public IP
	Country  string `json:"country"`  // "VN"
	Timezone string `json:"timezone"` // "Asia/Ho_Chi_Minh"
	Lat      string `json:"lat"`
	Lon      string `json:"lon"`
}

const geoLookupURL = "https://ip.goprofile.workers.dev/ip"

// FetchGeoInfo calls the IP-lookup worker. If proxyInfo is non-nil the call
// is routed through the proxy so the returned IP/timezone matches what Chrome
// will see when launched with that proxy. Direct call otherwise.
func FetchGeoInfo(ctx context.Context, proxyInfo *ProxyInfo, timeout time.Duration) (*GeoInfo, error) {
	if timeout <= 0 {
		timeout = 30 * time.Second
	}
	transport := &http.Transport{}
	if proxyInfo != nil && proxyInfo.Address != "" {
		if proxyInfo.Scheme == SchemeSOCKS5 {
			var auth *xproxy.Auth
			if proxyInfo.Username != "" {
				auth = &xproxy.Auth{User: proxyInfo.Username, Password: proxyInfo.Password}
			}
			dialer, err := xproxy.SOCKS5("tcp", proxyInfo.Address, auth, &net.Dialer{Timeout: timeout})
			if err != nil {
				return nil, fmt.Errorf("geo lookup socks5 dialer: %w", err)
			}
			if cd, ok := dialer.(xproxy.ContextDialer); ok {
				transport.DialContext = cd.DialContext
			} else {
				transport.DialContext = func(_ context.Context, network, addr string) (net.Conn, error) {
					return dialer.Dial(network, addr)
				}
			}
		} else {
			proxyURL := &url.URL{Scheme: "http", Host: proxyInfo.Address}
			if proxyInfo.Username != "" {
				proxyURL.User = url.UserPassword(proxyInfo.Username, proxyInfo.Password)
			}
			transport.Proxy = http.ProxyURL(proxyURL)
		}
	}
	client := &http.Client{Timeout: timeout, Transport: transport}

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, geoLookupURL, nil)
	if err != nil {
		return nil, fmt.Errorf("geo lookup new request: %w", err)
	}
	resp, err := client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("geo lookup http: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("geo lookup status %d", resp.StatusCode)
	}
	var info GeoInfo
	if err := json.NewDecoder(resp.Body).Decode(&info); err != nil {
		return nil, fmt.Errorf("geo lookup decode: %w", err)
	}
	return &info, nil
}
