package system

import (
	"context"
	"sync"
	"time"

	"github.com/shirou/gopsutil/v3/cpu"
	"github.com/shirou/gopsutil/v3/mem"
	"github.com/shirou/gopsutil/v3/net"
)

// Stats is a snapshot of host resource usage emitted to the frontend.
// JSON tags use camelCase to match TS conventions.
type Stats struct {
	RAMPct     float64 `json:"ramPct"`
	RAMUsedMB  uint64  `json:"ramUsedMb"`
	RAMTotalMB uint64  `json:"ramTotalMb"`
	CPUPct     float64 `json:"cpuPct"`
	NetUpKBs   float64 `json:"netUpKBs"`
	NetDownKBs float64 `json:"netDownKBs"`
}

// StatsMonitor periodically samples host RAM/CPU/Network and forwards each
// snapshot to the supplied emit callback. Lifetime is bound by the context
// passed to Start; Stop cancels early.
type StatsMonitor struct {
	interval time.Duration
	mu       sync.Mutex
	cancel   context.CancelFunc
}

func NewStatsMonitor(interval time.Duration) *StatsMonitor {
	if interval <= 0 {
		interval = 5 * time.Second
	}
	return &StatsMonitor{interval: interval}
}

// Start launches the sampling goroutine. It returns immediately; the goroutine
// runs until Stop is called or the parent context is cancelled.
func (m *StatsMonitor) Start(parent context.Context, emit func(Stats)) {
	if emit == nil {
		return
	}

	m.mu.Lock()
	if m.cancel != nil {
		m.mu.Unlock()
		return
	}
	ctx, cancel := context.WithCancel(parent)
	m.cancel = cancel
	m.mu.Unlock()

	go m.run(ctx, emit)
}

// Stop cancels the sampling goroutine. Safe to call multiple times.
func (m *StatsMonitor) Stop() {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.cancel != nil {
		m.cancel()
		m.cancel = nil
	}
}

func (m *StatsMonitor) run(ctx context.Context, emit func(Stats)) {
	// Warm-up CPU sampler so the first real reading isn't 0.
	_, _ = cpu.Percent(0, false)

	prevNet, prevTime := readNetTotals(), time.Now()

	ticker := time.NewTicker(m.interval)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case now := <-ticker.C:
			currNet := readNetTotals()
			stats := collect(prevNet, currNet, now.Sub(prevTime))
			prevNet, prevTime = currNet, now
			emit(stats)
		}
	}
}

type netTotals struct {
	bytesSent uint64
	bytesRecv uint64
	ok        bool
}

func readNetTotals() netTotals {
	counters, err := net.IOCounters(false)
	if err != nil || len(counters) == 0 {
		return netTotals{}
	}
	return netTotals{
		bytesSent: counters[0].BytesSent,
		bytesRecv: counters[0].BytesRecv,
		ok:        true,
	}
}

// collect builds a Stats snapshot. Each metric fails open to zero so a single
// flaky reader never poisons the whole tick.
func collect(prevNet, currNet netTotals, elapsed time.Duration) Stats {
	s := Stats{}

	if v, err := mem.VirtualMemory(); err == nil {
		s.RAMPct = round1(v.UsedPercent)
		s.RAMUsedMB = v.Used / (1024 * 1024)
		s.RAMTotalMB = v.Total / (1024 * 1024)
	}

	if pcts, err := cpu.Percent(0, false); err == nil && len(pcts) > 0 {
		s.CPUPct = round1(pcts[0])
	}

	if prevNet.ok && currNet.ok && elapsed.Seconds() > 0 {
		secs := elapsed.Seconds()
		// uint64 subtraction is wrap-safe for delta; if currNet < prevNet (counter
		// reset / interface change), clamp to 0 instead of emitting a huge spike.
		var up, down float64
		if currNet.bytesSent >= prevNet.bytesSent {
			up = float64(currNet.bytesSent-prevNet.bytesSent) / 1024.0 / secs
		}
		if currNet.bytesRecv >= prevNet.bytesRecv {
			down = float64(currNet.bytesRecv-prevNet.bytesRecv) / 1024.0 / secs
		}
		s.NetUpKBs = round1(up)
		s.NetDownKBs = round1(down)
	}

	return s
}

func round1(v float64) float64 {
	return float64(int64(v*10+0.5)) / 10
}
