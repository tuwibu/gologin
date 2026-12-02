package main

import (
	"errors"
	"strings"
	"time"

	"gologin/pkg/proxy"
	"gologin/pkg/store"
)

const (
	proxyCheckConcurrency = 10
	maxProxyImportLines   = 10000
	proxyStatusLive       = "live"
	proxyStatusDie        = "die"
)

// ProxyInput is the payload of CreateProxy / UpdateProxy. Scheme "" = http.
type ProxyInput struct {
	Name     string `json:"name"`
	Scheme   string `json:"scheme"` // http | socks5
	Address  string `json:"address"`
	Username string `json:"username"`
	Password string `json:"password"`
}

// ProxyImportResult counts the lines of an import. Duplicates are not errors.
type ProxyImportResult struct {
	Inserted int `json:"inserted"`
	Dup      int `json:"dup"`
	Invalid  int `json:"invalid"`
}

// ProxyCheckResult is the outcome of CheckProxyDirect.
type ProxyCheckResult struct {
	IsAlive   bool   `json:"isAlive"`
	IP        string `json:"ip"`
	Country   string `json:"country"`
	LatencyMs int64  `json:"latencyMs"`
	Error     string `json:"error"`
}

func toStoreProxy(in ProxyInput) (store.Proxy, error) {
	scheme := strings.TrimSpace(in.Scheme)
	if scheme == "" {
		scheme = proxy.SchemeHTTP
	}
	if scheme != proxy.SchemeHTTP && scheme != proxy.SchemeSOCKS5 {
		return store.Proxy{}, errors.New("Proxy type must be http or socks5.")
	}
	addr := strings.TrimSpace(in.Address)
	if err := proxy.ValidateAddress(addr); err != nil {
		return store.Proxy{}, errors.New("Proxy address must be host:port with a port between 1 and 65535.")
	}
	return store.Proxy{
		Name: strings.TrimSpace(in.Name), Scheme: scheme, Address: addr, Username: in.Username, Password: in.Password,
	}, nil
}

func proxyInfoOf(p store.Proxy) proxy.ProxyInfo {
	return proxy.ProxyInfo{Scheme: p.Scheme, Address: p.Address, Username: p.Username, Password: p.Password}
}

// ListProxies returns all saved proxies, newest first.
func (a *App) ListProxies() ([]store.Proxy, error) {
	ps, err := a.store.ListProxies(a.ctx)
	return ps, friendlyError(err)
}

// CreateProxy saves one proxy.
func (a *App) CreateProxy(in ProxyInput) (store.Proxy, error) {
	p, err := toStoreProxy(in)
	if err != nil {
		return store.Proxy{}, err
	}
	created, err := a.store.CreateProxy(a.ctx, p)
	return created, friendlyError(err)
}

// ImportProxies parses one proxy per line and saves the new ones.
func (a *App) ImportProxies(text string) (ProxyImportResult, error) {
	var res ProxyImportResult
	var ps []store.Proxy
	lines := strings.Split(text, "\n")
	if len(lines) > maxProxyImportLines {
		return res, errors.New("Too many lines. Import at most 10000 proxies at a time.")
	}
	for _, line := range lines {
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		info, err := proxy.ParseProxy(line)
		if err != nil {
			res.Invalid++
			continue
		}
		ps = append(ps, store.Proxy{
			Name: info.Address, Scheme: info.Scheme, Address: info.Address, Username: info.Username, Password: info.Password,
		})
	}
	inserted, dup, err := a.store.CreateProxies(a.ctx, ps)
	if err != nil {
		return ProxyImportResult{}, friendlyError(err)
	}
	res.Inserted, res.Dup = inserted, dup
	return res, nil
}

// UpdateProxy overwrites the editable fields of proxy id.
func (a *App) UpdateProxy(id int64, in ProxyInput) (store.Proxy, error) {
	p, err := toStoreProxy(in)
	if err != nil {
		return store.Proxy{}, err
	}
	p.ID = id
	if err := a.store.UpdateProxy(a.ctx, p); err != nil {
		return store.Proxy{}, friendlyError(err)
	}
	updated, err := a.store.GetProxy(a.ctx, id)
	return updated, friendlyError(err)
}

// DeleteProxies removes proxies; profiles using them keep existing without a proxy.
func (a *App) DeleteProxies(ids []int64) error {
	for _, id := range ids {
		if err := a.store.DeleteProxy(a.ctx, id); err != nil && !errors.Is(err, store.ErrNotFound) {
			return friendlyError(err)
		}
	}
	return nil
}

// CheckProxy checks one saved proxy and records status (live/die), country and IP.
func (a *App) CheckProxy(id int64) (store.Proxy, error) {
	out, err := a.CheckProxies([]int64{id})
	if err != nil {
		return store.Proxy{}, err
	}
	return out[0], nil
}

// CheckProxies checks saved proxies at concurrency 10 and returns them updated, in input order.
func (a *App) CheckProxies(ids []int64) ([]store.Proxy, error) {
	ps := make([]store.Proxy, len(ids))
	infos := make([]proxy.ProxyInfo, len(ids))
	for i, id := range ids {
		p, err := a.store.GetProxy(a.ctx, id)
		if err != nil {
			return nil, friendlyError(err)
		}
		ps[i], infos[i] = p, proxyInfoOf(p)
	}
	results := a.checker.CheckBatch(a.ctx, infos, proxyCheckConcurrency)
	for i, r := range results {
		status, country, ip := proxyStatusDie, "", ""
		if r.IsAlive {
			status, country, ip = proxyStatusLive, r.Country, r.IP
		}
		if err := a.store.UpdateProxyCheck(a.ctx, ps[i].ID, status, country, ip); err != nil {
			return nil, friendlyError(err)
		}
		updated, err := a.store.GetProxy(a.ctx, ps[i].ID)
		if err != nil {
			return nil, friendlyError(err)
		}
		ps[i] = updated
	}
	return ps, nil
}

// CheckProxyDirect checks an unsaved proxy string.
func (a *App) CheckProxyDirect(proxyStr string) (ProxyCheckResult, error) {
	info, err := proxy.ParseProxy(proxyStr)
	if err != nil {
		return ProxyCheckResult{}, checkProxyStr(proxyStr)
	}
	r, err := a.checker.Check(a.ctx, info)
	if err != nil {
		return ProxyCheckResult{}, friendlyError(err)
	}
	return ProxyCheckResult{
		IsAlive: r.IsAlive, IP: r.IP, Country: r.Country, LatencyMs: int64(r.Latency / time.Millisecond), Error: r.Error,
	}, nil
}
