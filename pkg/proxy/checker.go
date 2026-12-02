package proxy

import (
	"context"
	"sync"
	"time"
)

// Checker checks proxy connectivity and retrieves IP information.
type Checker interface {
	Check(ctx context.Context, info ProxyInfo) (*CheckResult, error)
	CheckBatch(ctx context.Context, proxies []ProxyInfo, concurrency int) []CheckResult
}

// CheckerOption is a functional option for configuring the checker.
type CheckerOption func(*checker)

// WithTimeout sets the timeout for proxy checks.
func WithTimeout(d time.Duration) CheckerOption {
	return func(c *checker) {
		c.timeout = d
	}
}

type checker struct {
	timeout time.Duration
}

// NewChecker creates a new proxy Checker with the given options.
func NewChecker(opts ...CheckerOption) Checker {
	c := &checker{
		timeout: 30 * time.Second,
	}
	for _, opt := range opts {
		opt(c)
	}
	return c
}

// Check tests a single proxy's connectivity and returns its IP information.
// Routes through the worker.goprofilev2.net/ip endpoint via the proxy so the
// returned IP/country match what Chrome will see.
func (c *checker) Check(ctx context.Context, info ProxyInfo) (*CheckResult, error) {
	start := time.Now()

	geo, err := FetchGeoInfo(ctx, &info, c.timeout)
	if err != nil {
		return &CheckResult{IsAlive: false, Error: err.Error()}, nil
	}

	return &CheckResult{
		IP:      geo.Query,
		Country: geo.Country,
		IsAlive: true,
		Latency: time.Since(start),
	}, nil
}

// CheckBatch tests multiple proxies concurrently with bounded concurrency.
func (c *checker) CheckBatch(ctx context.Context, proxies []ProxyInfo, concurrency int) []CheckResult {
	results := make([]CheckResult, len(proxies))
	sem := make(chan struct{}, concurrency)
	var wg sync.WaitGroup

	for i, p := range proxies {
		wg.Add(1)
		go func(idx int, info ProxyInfo) {
			defer wg.Done()
			sem <- struct{}{}        // acquire
			defer func() { <-sem }() // release

			result, err := c.Check(ctx, info)
			if err != nil {
				results[idx] = CheckResult{Error: err.Error()}
				return
			}
			results[idx] = *result
		}(i, p)
	}

	wg.Wait()
	return results
}

