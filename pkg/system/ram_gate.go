package system

import (
	"errors"
	"fmt"
	"os"
	"strconv"

	"github.com/shirou/gopsutil/v3/mem"
)

// ErrRAMFull is returned when physical memory usage exceeds the configured threshold.
var ErrRAMFull = errors.New("RAM full")

// RAMGate blocks operations when system RAM usage is too high.
type RAMGate struct {
	thresholdPct float64
}

// NewRAMGate creates a RAMGate. threshold is the used-percent ceiling (e.g. 90.0).
// If threshold <= 0, the default of 90% is used.
// The env var RAM_GATE_PERCENT overrides the value passed here.
func NewRAMGate(threshold float64) *RAMGate {
	if envVal := os.Getenv("RAM_GATE_PERCENT"); envVal != "" {
		if v, err := strconv.ParseFloat(envVal, 64); err == nil && v > 0 {
			threshold = v
		}
	}
	if threshold <= 0 {
		threshold = 90.0
	}
	return &RAMGate{thresholdPct: threshold}
}

// Check returns ErrRAMFull (with detail) if used RAM exceeds the threshold.
// Returns nil if RAM is within acceptable range or the stat call fails
// (fail-open so a stat error never blocks the user).
func (g *RAMGate) Check() error {
	v, err := mem.VirtualMemory()
	if err != nil {
		// Fail-open: if we can't read RAM stats, don't block the user.
		return nil
	}
	if v.UsedPercent > g.thresholdPct {
		return fmt.Errorf("%w: used %.1f%% > threshold %.1f%%", ErrRAMFull, v.UsedPercent, g.thresholdPct)
	}
	return nil
}
