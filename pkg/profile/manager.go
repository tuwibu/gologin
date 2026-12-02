package profile

import (
	"context"
	"errors"
	"fmt"
	"log"
	"sort"
	"sync"
	"time"

	"gologin/pkg/hwnd"
	"gologin/pkg/proxy"
)

// ErrNotRunning is returned when a profile is not tracked by the manager.
var ErrNotRunning = errors.New("profile is not running")

// ErrShuttingDown is returned by Open once Shutdown has started.
var ErrShuttingDown = errors.New("app is shutting down")

const closeAllPollInterval = 100 * time.Millisecond

// launcherFunc is the opener's Open, injectable for tests.
type launcherFunc func(ctx context.Context, id int64, opts OpenOptions, setStatus func(Status)) (*launched, error)

// Manager tracks every profile from Open until its browser has exited.
type Manager struct {
	// emitMu serialises "change status + publish" so the UI receives events
	// in the order the states were entered (never closing before loading).
	emitMu  sync.Mutex
	mu      sync.Mutex
	running map[int64]*runningProfile
	closed  bool // set by Shutdown; no new launches after it
	open    launcherFunc
	emit    func(StatusEvent)

	// ramCheck, when set, is awaited by bulk launches before each start.
	ramCheck func() error
	bulk     *bulkRun // the active bulk launch, nil when idle
	emitBulk func(BulkProgress)
}

// NewManager wires the opener; emit receives every status change (may be nil).
func NewManager(opener *Opener, emit func(StatusEvent)) *Manager {
	m := newManager(opener.Open, emit)
	if opener.ramGate != nil {
		m.ramCheck = opener.ramGate.Check
	}
	return m
}

// OnBulkProgress sets the receiver of bulk-launch progress (call before use).
func (m *Manager) OnBulkProgress(fn func(BulkProgress)) { m.emitBulk = fn }

func newManager(open launcherFunc, emit func(StatusEvent)) *Manager {
	return &Manager{running: make(map[int64]*runningProfile), open: open, emit: emit}
}

// transition runs fn under the state lock and publishes the event it returns
// (when ok) before any other transition can publish.
func (m *Manager) transition(fn func() (ev StatusEvent, ok bool)) {
	m.emitMu.Lock()
	defer m.emitMu.Unlock()
	m.mu.Lock()
	ev, ok := fn()
	m.mu.Unlock()
	if ok && m.emit != nil {
		m.emit(ev)
	}
}

// Open starts the profile and returns immediately; progress arrives as
// status events. A profile that is already running is focused instead of
// launched twice; one that is still starting or closing is left alone.
func (m *Manager) Open(ctx context.Context, id int64, opts OpenOptions) error {
	_, err := m.openTracked(ctx, id, opts)
	return err
}

// openTracked is Open that also returns the entry it started (nil when the
// profile was already tracked, or on error).
func (m *Manager) openTracked(ctx context.Context, id int64, opts OpenOptions) (*runningProfile, error) {
	var (
		rp       *runningProfile
		existing Status
		closed   bool
	)
	// The entry is registered under the lock before the goroutine starts so
	// two rapid Opens can never both launch.
	m.transition(func() (StatusEvent, bool) {
		if m.closed {
			closed = true
			return StatusEvent{}, false
		}
		if cur, ok := m.running[id]; ok {
			existing = cur.status
			return StatusEvent{}, false
		}
		runCtx, cancel := context.WithCancel(ctx)
		rp = &runningProfile{id: id, status: StatusLoading, startedAt: time.Now(), cancel: cancel, settled: make(chan struct{})}
		m.running[id] = rp
		go m.run(runCtx, rp, opts)
		return StatusEvent{ID: id, Status: StatusLoading}, true
	})
	switch {
	case closed:
		return nil, ErrShuttingDown
	case rp != nil:
		return rp, nil
	case existing == StatusRunning:
		return nil, m.Focus(id)
	default:
		return nil, nil
	}
}

func (m *Manager) run(ctx context.Context, rp *runningProfile, opts OpenOptions) {
	defer rp.cancel()

	l, err := m.open(ctx, rp.id, opts, func(s Status) { m.setStatus(rp, s) })
	if err != nil {
		cancelled := ctx.Err() != nil // closed by the user while starting
		if !cancelled {
			log.Printf("[profile] %d open failed: %v", rp.id, err)
		}
		m.transition(func() (StatusEvent, bool) {
			rp.failed = !cancelled
			delete(m.running, rp.id)
			if cancelled {
				return StatusEvent{ID: rp.id, Status: StatusIdle}, true
			}
			return StatusEvent{ID: rp.id, Status: StatusError, Error: err.Error()}, true
		})
		rp.settle()
		return
	}

	closing := false
	m.transition(func() (StatusEvent, bool) {
		rp.pid, rp.version, rp.job = l.PID, l.Version, l.Job
		closing = rp.status == StatusClosing || ctx.Err() != nil
		if closing {
			return StatusEvent{}, false
		}
		rp.status = StatusRunning
		return StatusEvent{ID: rp.id, Status: StatusRunning}, true
	})
	rp.settle()
	if closing {
		// Close arrived while the browser was starting and found no job yet.
		_ = l.Job.Terminate()
	}

	_ = l.Wait()
	// The main process is gone; closing the job kills any straggling child.
	_ = l.Job.Close()
	l.Cleanup()

	m.transition(func() (StatusEvent, bool) {
		delete(m.running, rp.id)
		return StatusEvent{ID: rp.id, Status: StatusIdle}, true
	})
}

// setStatus records a progress transition unless a close is under way.
func (m *Manager) setStatus(rp *runningProfile, s Status) {
	m.transition(func() (StatusEvent, bool) {
		if rp.status == StatusClosing {
			return StatusEvent{}, false
		}
		rp.status = s
		return StatusEvent{ID: rp.id, Status: s}, true
	})
}

// Close stops a profile: a starting one is cancelled, a running one has its
// whole process tree terminated through its job object. If termination
// fails the profile goes back to running so Close can be retried.
func (m *Manager) Close(id int64) error {
	var (
		rp    *runningProfile
		found bool
		prev  Status
	)
	m.transition(func() (StatusEvent, bool) {
		cur, ok := m.running[id]
		if !ok {
			return StatusEvent{}, false
		}
		found = true
		if cur.status == StatusClosing {
			return StatusEvent{}, false
		}
		rp, prev = cur, cur.status
		cur.status = StatusClosing
		return StatusEvent{ID: id, Status: StatusClosing}, true
	})
	if !found {
		return fmt.Errorf("profile %d: %w", id, ErrNotRunning)
	}
	if rp == nil { // already closing
		return nil
	}

	m.mu.Lock()
	job, cancel := rp.job, rp.cancel
	m.mu.Unlock()
	cancel()
	if job == nil {
		return nil
	}
	if err := job.Terminate(); err != nil {
		m.transition(func() (StatusEvent, bool) {
			if m.running[id] != rp || rp.status != StatusClosing {
				return StatusEvent{}, false
			}
			rp.status = prev
			return StatusEvent{ID: id, Status: prev}, true
		})
		return fmt.Errorf("close profile %d: %w", id, err)
	}
	return nil
}

// CloseAll closes every tracked profile and waits up to timeout for them to
// finish exiting.
func (m *Manager) CloseAll(timeout time.Duration) error {
	for _, info := range m.GetRunning() {
		if err := m.Close(info.ID); err != nil && !errors.Is(err, ErrNotRunning) {
			log.Printf("[profile] close-all %d: %v", info.ID, err)
		}
	}
	deadline := time.Now().Add(timeout)
	for {
		m.mu.Lock()
		n := len(m.running)
		m.mu.Unlock()
		if n == 0 {
			return nil
		}
		if time.Now().After(deadline) {
			return fmt.Errorf("close-all timeout: %d profiles still running", n)
		}
		time.Sleep(closeAllPollInterval)
	}
}

// Shutdown refuses any further Open, then closes everything. After it
// returns nil no launch is using the opener's dependencies (the store).
func (m *Manager) Shutdown(timeout time.Duration) error {
	m.mu.Lock()
	m.closed = true
	m.mu.Unlock()
	m.CancelBulk()
	return m.CloseAll(timeout)
}

// GetRunning returns every tracked profile, ordered by id.
func (m *Manager) GetRunning() []RunningInfo {
	m.mu.Lock()
	out := make([]RunningInfo, 0, len(m.running))
	for _, rp := range m.running {
		out = append(out, RunningInfo{
			ID: rp.id, Status: rp.status, PID: rp.pid, Version: rp.version, StartedAt: rp.startedAt.UnixMilli(),
		})
	}
	m.mu.Unlock()
	sort.Slice(out, func(i, j int) bool { return out[i].ID < out[j].ID })
	return out
}

// Focus brings the profile's browser window to the foreground.
func (m *Manager) Focus(id int64) error {
	m.mu.Lock()
	rp, ok := m.running[id]
	pid := 0
	if ok && rp.status == StatusRunning {
		pid = rp.pid
	}
	m.mu.Unlock()
	if pid == 0 {
		return fmt.Errorf("profile %d: %w", id, ErrNotRunning)
	}
	h, ok := hwnd.GetHWndByPIDs([]int{pid}, 3)[pid]
	if !ok {
		return fmt.Errorf("window not found for profile %d (pid %d)", id, pid)
	}
	return hwnd.FocusWindow(h)
}

// ErrBulkBusy is returned by OpenBulk while another bulk launch is running.
var ErrBulkBusy = errors.New("a bulk launch is already running")

const (
	maxBulkConcurrency = 10
	maxBulkDelay       = time.Minute
)

// Variables so tests can shorten them.
var (
	bulkRAMPollInterval = 2 * time.Second
	// bulkRAMWaitMax bounds how long one item waits for RAM to free up before
	// it is counted as failed.
	bulkRAMWaitMax = 2 * time.Minute
)

// bulkRun is the one active bulk launch.
type bulkRun struct {
	cancel context.CancelFunc
	done   chan struct{}
}

// OpenBulk queues the profiles and returns at once; progress arrives through
// OnBulkProgress. At most opts.Concurrency profiles are in their starting
// phase (loading/downloading) at any moment, a launch waits while RAM is over
// the gate instead of failing, and profiles already tracked are skipped.
// launchCtx is the lifetime of the launched browsers; the queue itself stops
// through CancelBulk or Shutdown, never taking started browsers with it.
func (m *Manager) OpenBulk(launchCtx context.Context, ids []int64, opts BulkOpenOptions) error {
	seen := make(map[int64]struct{}, len(ids))
	uniq := make([]int64, 0, len(ids))
	for _, id := range ids {
		if _, dup := seen[id]; !dup {
			seen[id] = struct{}{}
			uniq = append(uniq, id)
		}
	}
	if len(uniq) == 0 {
		return errors.New("no profiles to open")
	}
	// A bad entry fails the whole request: silently launching a profile direct
	// would expose the real IP.
	for i, raw := range opts.ProxyList {
		info, err := proxy.ParseProxy(raw)
		if err == nil {
			err = proxy.ValidateAddress(info.Address)
		}
		if err != nil {
			return fmt.Errorf("proxy list entry %d: %w", i+1, err)
		}
	}
	conc := min(max(opts.Concurrency, 1), maxBulkConcurrency)
	delay := min(max(time.Duration(opts.DelayMs)*time.Millisecond, 0), maxBulkDelay)

	m.mu.Lock()
	switch {
	case m.closed:
		m.mu.Unlock()
		return ErrShuttingDown
	case m.bulk != nil:
		m.mu.Unlock()
		return ErrBulkBusy
	}
	ctx, cancel := context.WithCancel(context.Background())
	run := &bulkRun{cancel: cancel, done: make(chan struct{})}
	m.bulk = run
	m.mu.Unlock()

	go m.runBulk(ctx, launchCtx, run, uniq, opts.ProxyList, conc, delay)
	return nil
}

// CancelBulk drops the items not yet started; browsers already starting or
// running are left alone.
func (m *Manager) CancelBulk() {
	m.mu.Lock()
	run := m.bulk
	m.mu.Unlock()
	if run != nil {
		run.cancel()
	}
}

func (m *Manager) runBulk(ctx, launchCtx context.Context, run *bulkRun, ids []int64, proxies []string, conc int, delay time.Duration) {
	defer func() {
		m.mu.Lock()
		m.bulk = nil
		m.mu.Unlock()
		run.cancel()
		close(run.done)
	}()

	var pmu sync.Mutex
	prog := BulkProgress{Total: len(ids)}
	report := func(failed bool) {
		pmu.Lock()
		defer pmu.Unlock()
		prog.Done++
		if failed {
			prog.Failed++
		}
		if m.emitBulk != nil {
			m.emitBulk(prog)
		}
	}
	if m.emitBulk != nil {
		m.emitBulk(prog)
	}

	sem := make(chan struct{}, conc)
	var wg sync.WaitGroup
	defer wg.Wait()
	for i, id := range ids {
		if i > 0 && delay > 0 && !sleepCtx(ctx, delay) {
			return
		}
		select {
		case sem <- struct{}{}:
		case <-ctx.Done():
			return
		}
		switch m.waitRAM(ctx) {
		case ramCancelled:
			<-sem
			return
		case ramTimeout:
			<-sem
			report(true)
			continue
		}
		override := ""
		if len(proxies) > 0 {
			override = proxies[i%len(proxies)]
		}
		wg.Add(1)
		go func() {
			defer wg.Done()
			defer func() { <-sem }()
			report(m.launchAndSettle(launchCtx, id, override))
		}()
	}
}

// launchAndSettle starts one profile and waits until its starting phase is
// over. It reports whether the launch failed; an already-tracked profile is
// skipped, not failed.
func (m *Manager) launchAndSettle(ctx context.Context, id int64, proxyOverride string) (failed bool) {
	m.mu.Lock()
	_, tracked := m.running[id]
	m.mu.Unlock()
	if tracked {
		return false
	}
	rp, err := m.openTracked(ctx, id, OpenOptions{ProxyOverride: proxyOverride})
	if err != nil {
		log.Printf("[profile] bulk open %d: %v", id, err)
		return true
	}
	if rp == nil {
		return false
	}
	<-rp.settled
	return rp.failed
}

type ramWait int

const (
	ramOK ramWait = iota
	ramCancelled
	ramTimeout
)

// waitRAM blocks while the RAM gate is closed.
func (m *Manager) waitRAM(ctx context.Context) ramWait {
	if ctx.Err() != nil {
		return ramCancelled
	}
	if m.ramCheck == nil {
		return ramOK
	}
	deadline := time.Now().Add(bulkRAMWaitMax)
	for m.ramCheck() != nil {
		if time.Now().After(deadline) {
			return ramTimeout
		}
		if !sleepCtx(ctx, bulkRAMPollInterval) {
			return ramCancelled
		}
	}
	if ctx.Err() != nil {
		return ramCancelled
	}
	return ramOK
}

// sleepCtx waits d; false means ctx ended first.
func sleepCtx(ctx context.Context, d time.Duration) bool {
	t := time.NewTimer(d)
	defer t.Stop()
	select {
	case <-t.C:
		return true
	case <-ctx.Done():
		return false
	}
}
