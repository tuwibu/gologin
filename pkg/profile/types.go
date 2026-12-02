package profile

import (
	"context"
	"sync"
	"time"
)

// Status is a profile's lifecycle state as seen by the frontend.
type Status string

const (
	StatusIdle        Status = "idle"
	StatusLoading     Status = "loading"
	StatusDownloading Status = "downloading"
	StatusRunning     Status = "running"
	StatusClosing     Status = "closing"
	StatusError       Status = "error"
)

// EventStatus is the Wails event carrying StatusEvent payloads.
const EventStatus = "profile:status"

// StatusEvent is the payload of EventStatus.
type StatusEvent struct {
	ID     int64  `json:"id"`
	Status Status `json:"status"`
	Error  string `json:"error,omitempty"`
}

// EventBulkOpenProgress is the Wails event carrying BulkProgress payloads.
const EventBulkOpenProgress = "profile:bulk-open-progress"

// BulkProgress is the payload of EventBulkOpenProgress: done counts finished
// items (launched, failed or skipped as already running), failed is the
// subset that did not start.
type BulkProgress struct {
	Done   int `json:"done"`
	Total  int `json:"total"`
	Failed int `json:"failed"`
}

// BulkOpenOptions tunes OpenBulk.
type BulkOpenOptions struct {
	// Concurrency is how many profiles may be starting (loading/downloading)
	// at once; clamped to 1-10.
	Concurrency int `json:"concurrency"`
	// DelayMs is the minimum pause between two launches.
	DelayMs int `json:"delayMs"`
	// ProxyList overrides the saved proxy of the launched profiles round-robin
	// for this run only (never persisted). Empty = keep each profile's proxy.
	ProxyList []string `json:"proxyList"`
}

// OpenOptions tunes a single launch.
type OpenOptions struct {
	// ProxyOverride, when non-empty, replaces the profile's saved proxy for
	// this launch only (not persisted). Format: same as proxy_str.
	ProxyOverride string
}

// RunningInfo is the read-only view of a tracked profile returned to callers.
type RunningInfo struct {
	ID        int64  `json:"id"`
	Status    Status `json:"status"`
	PID       int    `json:"pid"`
	Version   string `json:"version"`
	StartedAt int64  `json:"startedAt"` // unix ms
}

// processTree is the browser's process tree (a job object on Windows).
type processTree interface {
	Terminate() error
	Close() error
}

// launched is what a successful Opener.Open hands to the manager.
type launched struct {
	PID     int
	Version string
	Wait    func() error // blocks until the browser main process exits
	Job     processTree
	Cleanup func() // never nil; releases gologin kit state once the browser exits
}

// runningProfile is the manager's entry for one profile, from Open until the
// browser has exited.
type runningProfile struct {
	id        int64
	status    Status
	pid       int
	version   string
	startedAt time.Time
	cancel    context.CancelFunc
	job       processTree // nil until the browser has started

	// settled closes once the launch is decided: the browser is up, the
	// launch failed, or it was cancelled. failed is set before it closes.
	settled    chan struct{}
	settleOnce sync.Once
	failed     bool
}

func (rp *runningProfile) settle() { rp.settleOnce.Do(func() { close(rp.settled) }) }
