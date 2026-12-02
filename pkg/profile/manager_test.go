package profile

import (
	"context"
	"errors"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

type eventLog struct {
	mu  sync.Mutex
	evs []StatusEvent
}

func (l *eventLog) add(ev StatusEvent) {
	l.mu.Lock()
	l.evs = append(l.evs, ev)
	l.mu.Unlock()
}

func (l *eventLog) last() StatusEvent {
	l.mu.Lock()
	defer l.mu.Unlock()
	if len(l.evs) == 0 {
		return StatusEvent{}
	}
	return l.evs[len(l.evs)-1]
}

func waitFor(t *testing.T, cond func() bool) {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for !cond() {
		if time.Now().After(deadline) {
			t.Fatal("condition not met in time")
		}
		time.Sleep(10 * time.Millisecond)
	}
}

// blockingOpen stands in for a slow launch (download, geo) that only ends
// when its context is cancelled.
func blockingOpen(calls *atomic.Int32) launcherFunc {
	return func(ctx context.Context, _ int64, _ OpenOptions, _ func(Status)) (*launched, error) {
		calls.Add(1)
		<-ctx.Done()
		return nil, ctx.Err()
	}
}

// Clicking Open twice while a profile is starting must not start two browsers
// on the same user-data dir.
func TestManagerOpen_SecondOpenWhileStartingDoesNotLaunchAgain(t *testing.T) {
	var calls atomic.Int32
	m := newManager(blockingOpen(&calls), nil)
	if err := m.Open(context.Background(), 1, OpenOptions{}); err != nil {
		t.Fatal(err)
	}
	if err := m.Open(context.Background(), 1, OpenOptions{}); err != nil {
		t.Fatal(err)
	}
	waitFor(t, func() bool { return calls.Load() >= 1 })
	time.Sleep(50 * time.Millisecond)
	if n := calls.Load(); n != 1 {
		t.Fatalf("open ran %d times, want 1", n)
	}
	_ = m.CloseAll(time.Second)
}

// Closing a profile that is still starting cancels it and returns it to idle,
// not to an error state.
func TestManagerClose_WhileStartingEndsIdle(t *testing.T) {
	var calls atomic.Int32
	log := &eventLog{}
	m := newManager(blockingOpen(&calls), log.add)
	m.Open(context.Background(), 7, OpenOptions{})
	waitFor(t, func() bool { return calls.Load() == 1 })

	if err := m.Close(7); err != nil {
		t.Fatal(err)
	}
	waitFor(t, func() bool { return len(m.GetRunning()) == 0 })
	if ev := log.last(); ev.Status != StatusIdle || ev.Error != "" {
		t.Fatalf("last event = %+v, want idle without error", ev)
	}
}

// A failed launch reports the reason to the UI and frees the profile so it
// can be opened again.
func TestManagerOpen_FailureEmitsErrorAndFreesProfile(t *testing.T) {
	log := &eventLog{}
	m := newManager(func(context.Context, int64, OpenOptions, func(Status)) (*launched, error) {
		return nil, ErrProxyDead
	}, log.add)
	m.Open(context.Background(), 3, OpenOptions{})
	waitFor(t, func() bool { return log.last().Status == StatusError })
	if ev := log.last(); ev.ID != 3 || ev.Error == "" {
		t.Fatalf("error event = %+v", ev)
	}
	if len(m.GetRunning()) != 0 {
		t.Fatal("failed profile still tracked")
	}
	if err := m.Close(3); !errors.Is(err, ErrNotRunning) {
		t.Fatalf("Close after failure = %v, want ErrNotRunning", err)
	}
}

// fakeTree is a process tree whose browser "exits" when terminated; failTerm
// makes the next Terminate calls fail.
type fakeTree struct {
	mu       sync.Mutex
	failTerm int
	terms    int
	exited   chan struct{}
	once     sync.Once
}

func newFakeTree(failTerm int) *fakeTree {
	return &fakeTree{failTerm: failTerm, exited: make(chan struct{})}
}

func (f *fakeTree) Terminate() error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.terms++
	if f.failTerm > 0 {
		f.failTerm--
		return errors.New("access denied")
	}
	f.once.Do(func() { close(f.exited) })
	return nil
}

func (f *fakeTree) Close() error { return nil }

func runningWith(tree *fakeTree) launcherFunc {
	return func(context.Context, int64, OpenOptions, func(Status)) (*launched, error) {
		return &launched{PID: 42, Version: "157", Job: tree, Cleanup: func() {},
			Wait: func() error { <-tree.exited; return nil }}, nil
	}
}

// If the OS refuses to kill the browser, the profile must not be stuck in
// "closing" forever: it returns to running and a second Close kills it.
func TestManagerClose_TerminateFailureCanBeRetried(t *testing.T) {
	tree := newFakeTree(1)
	log := &eventLog{}
	m := newManager(runningWith(tree), log.add)
	m.Open(context.Background(), 5, OpenOptions{})
	waitFor(t, func() bool { return log.last().Status == StatusRunning })

	if err := m.Close(5); err == nil {
		t.Fatal("Close hid the terminate failure")
	}
	if got := m.GetRunning(); len(got) != 1 || got[0].Status != StatusRunning {
		t.Fatalf("after failed close: %+v, want running", got)
	}
	if err := m.Close(5); err != nil {
		t.Fatalf("retry Close: %v", err)
	}
	waitFor(t, func() bool { return len(m.GetRunning()) == 0 })
	if ev := log.last(); ev.Status != StatusIdle {
		t.Fatalf("last event = %+v, want idle", ev)
	}
}

// Events must reach the UI in the order states were entered: a Close racing
// a slow "loading" publish must not overtake it, or the UI ends on loading.
func TestManagerEvents_ClosingNeverOvertakesLoading(t *testing.T) {
	var calls atomic.Int32
	gotLoading := make(chan struct{})
	release := make(chan struct{})
	log := &eventLog{}
	m := newManager(blockingOpen(&calls), func(ev StatusEvent) {
		if ev.Status == StatusLoading {
			close(gotLoading)
			<-release // the UI bridge is slow to deliver this one
		}
		log.add(ev)
	})
	go m.Open(context.Background(), 9, OpenOptions{})
	<-gotLoading
	go m.Close(9)
	time.Sleep(50 * time.Millisecond)
	close(release)
	waitFor(t, func() bool { return len(m.GetRunning()) == 0 })

	log.mu.Lock()
	defer log.mu.Unlock()
	var order []Status
	for _, ev := range log.evs {
		order = append(order, ev.Status)
	}
	if len(order) < 2 || order[0] != StatusLoading || order[1] != StatusClosing || order[len(order)-1] != StatusIdle {
		t.Fatalf("event order = %v, want loading, closing, ..., idle", order)
	}
}

// After shutdown has begun no new browser may start: it would outlive the
// store it reads from and escape the close-all.
func TestManagerShutdown_RefusesNewOpens(t *testing.T) {
	var calls atomic.Int32
	m := newManager(blockingOpen(&calls), nil)
	if err := m.Shutdown(time.Second); err != nil {
		t.Fatal(err)
	}
	if err := m.Open(context.Background(), 1, OpenOptions{}); !errors.Is(err, ErrShuttingDown) {
		t.Fatalf("Open after Shutdown = %v, want ErrShuttingDown", err)
	}
	time.Sleep(20 * time.Millisecond)
	if calls.Load() != 0 || len(m.GetRunning()) != 0 {
		t.Fatal("a launch started after shutdown")
	}
}

type bulkProbe struct {
	mu       sync.Mutex
	inflight int
	maxSeen  int
	calls    []int64
	proxies  map[int64]string
	progress []BulkProgress
}

func (p *bulkProbe) onProgress(bp BulkProgress) {
	p.mu.Lock()
	p.progress = append(p.progress, bp)
	p.mu.Unlock()
}

func (p *bulkProbe) lastProgress() BulkProgress {
	p.mu.Lock()
	defer p.mu.Unlock()
	if len(p.progress) == 0 {
		return BulkProgress{}
	}
	return p.progress[len(p.progress)-1]
}

func (p *bulkProbe) callCount() int {
	p.mu.Lock()
	defer p.mu.Unlock()
	return len(p.calls)
}

// launcher models a start that takes `startup` (or until gate closes) and then
// leaves a running browser behind.
func (p *bulkProbe) launcher(startup time.Duration, gate <-chan struct{}, failID int64) launcherFunc {
	return func(ctx context.Context, id int64, opts OpenOptions, _ func(Status)) (*launched, error) {
		p.mu.Lock()
		p.inflight++
		p.maxSeen = max(p.maxSeen, p.inflight)
		p.calls = append(p.calls, id)
		if p.proxies == nil {
			p.proxies = map[int64]string{}
		}
		p.proxies[id] = opts.ProxyOverride
		p.mu.Unlock()
		defer func() {
			p.mu.Lock()
			p.inflight--
			p.mu.Unlock()
		}()

		if gate != nil {
			select {
			case <-gate:
			case <-ctx.Done():
				return nil, ctx.Err()
			}
		} else {
			time.Sleep(startup)
		}
		if id == failID {
			return nil, errors.New("boom")
		}
		tree := newFakeTree(0)
		return &launched{PID: int(id), Version: "157", Job: tree, Cleanup: func() {},
			Wait: func() error { <-tree.exited; return nil }}, nil
	}
}

func newBulkManager(p *bulkProbe, l launcherFunc) *Manager {
	m := newManager(l, nil)
	m.OnBulkProgress(p.onProgress)
	return m
}

func idsUpTo(n int) []int64 {
	out := make([]int64, n)
	for i := range out {
		out[i] = int64(i + 1)
	}
	return out
}

func bulkIdle(m *Manager) bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.bulk == nil
}

// Opening 20 profiles with concurrency 3 never has more than 3 starting at
// once, yet every profile ends up launched and reported.
func TestOpenBulk_NeverExceedsConcurrency(t *testing.T) {
	p := &bulkProbe{}
	m := newBulkManager(p, p.launcher(15*time.Millisecond, nil, 0))
	if err := m.OpenBulk(context.Background(), idsUpTo(20), BulkOpenOptions{Concurrency: 3}); err != nil {
		t.Fatal(err)
	}
	waitFor(t, func() bool { return p.lastProgress().Done == 20 })
	p.mu.Lock()
	maxSeen := p.maxSeen
	p.mu.Unlock()
	if maxSeen > 3 {
		t.Fatalf("%d profiles starting at once, limit is 3", maxSeen)
	}
	if got := p.lastProgress(); got.Total != 20 || got.Failed != 0 {
		t.Fatalf("progress = %+v", got)
	}
	if n := len(m.GetRunning()); n != 20 {
		t.Fatalf("%d profiles running, want 20", n)
	}
	_ = m.CloseAll(5 * time.Second)
}

// A launch that fails is counted but does not stop the rest of the queue.
func TestOpenBulk_FailureIsCountedAndQueueContinues(t *testing.T) {
	p := &bulkProbe{}
	m := newBulkManager(p, p.launcher(time.Millisecond, nil, 2))
	if err := m.OpenBulk(context.Background(), idsUpTo(4), BulkOpenOptions{Concurrency: 2}); err != nil {
		t.Fatal(err)
	}
	waitFor(t, func() bool { return p.lastProgress().Done == 4 })
	if got := p.lastProgress(); got.Failed != 1 {
		t.Fatalf("progress = %+v, want 1 failed", got)
	}
	_ = m.CloseAll(5 * time.Second)
}

// Profiles that are already starting or running are not launched again.
func TestOpenBulk_SkipsAlreadyRunning(t *testing.T) {
	p := &bulkProbe{}
	m := newBulkManager(p, p.launcher(time.Millisecond, nil, 0))
	if err := m.Open(context.Background(), 2, OpenOptions{}); err != nil {
		t.Fatal(err)
	}
	waitFor(t, func() bool { r := m.GetRunning(); return len(r) == 1 && r[0].Status == StatusRunning })
	if err := m.OpenBulk(context.Background(), []int64{1, 2, 3, 2}, BulkOpenOptions{Concurrency: 3}); err != nil {
		t.Fatal(err)
	}
	waitFor(t, func() bool { return p.lastProgress().Done == 3 })
	if got := p.lastProgress(); got.Total != 3 || got.Failed != 0 {
		t.Fatalf("progress = %+v, want 3 items (duplicate dropped), none failed", got)
	}
	p.mu.Lock()
	count2 := 0
	for _, id := range p.calls {
		if id == 2 {
			count2++
		}
	}
	p.mu.Unlock()
	if count2 != 1 {
		t.Fatalf("profile 2 launched %d times, want 1", count2)
	}
	_ = m.CloseAll(5 * time.Second)
}

// Cancelling drops the items that have not started; the one already starting
// is left alone.
func TestOpenBulk_CancelStopsPendingItems(t *testing.T) {
	p := &bulkProbe{}
	gate := make(chan struct{})
	m := newBulkManager(p, p.launcher(0, gate, 0))
	if err := m.OpenBulk(context.Background(), idsUpTo(5), BulkOpenOptions{Concurrency: 1}); err != nil {
		t.Fatal(err)
	}
	waitFor(t, func() bool { return p.callCount() == 1 })
	m.CancelBulk()
	close(gate)
	waitFor(t, func() bool { return bulkIdle(m) })
	time.Sleep(50 * time.Millisecond)
	if n := p.callCount(); n != 1 {
		t.Fatalf("%d launches after cancel, want 1", n)
	}
	// The queue is free again for a new run.
	if err := m.OpenBulk(context.Background(), []int64{9}, BulkOpenOptions{Concurrency: 1}); err != nil {
		t.Fatalf("OpenBulk after cancel: %v", err)
	}
	waitFor(t, func() bool { g := p.lastProgress(); return g.Total == 1 && g.Done == 1 })
	_ = m.CloseAll(5 * time.Second)
}

// Closing the app mid-run stops the queue: nothing further launches and no
// new bulk run is accepted.
func TestOpenBulk_ShutdownStopsQueue(t *testing.T) {
	p := &bulkProbe{}
	gate := make(chan struct{})
	m := newBulkManager(p, p.launcher(0, gate, 0))
	if err := m.OpenBulk(context.Background(), idsUpTo(6), BulkOpenOptions{Concurrency: 1}); err != nil {
		t.Fatal(err)
	}
	waitFor(t, func() bool { return p.callCount() == 1 })
	if err := m.Shutdown(5 * time.Second); err != nil {
		t.Fatal(err)
	}
	waitFor(t, func() bool { return bulkIdle(m) })
	if n := p.callCount(); n != 1 {
		t.Fatalf("%d launches, want only the one in flight", n)
	}
	if err := m.OpenBulk(context.Background(), []int64{1}, BulkOpenOptions{}); !errors.Is(err, ErrShuttingDown) {
		t.Fatalf("OpenBulk after shutdown = %v, want ErrShuttingDown", err)
	}
}

func TestOpenBulk_RejectsSecondRunWhileBusy(t *testing.T) {
	p := &bulkProbe{}
	gate := make(chan struct{})
	m := newBulkManager(p, p.launcher(0, gate, 0))
	if err := m.OpenBulk(context.Background(), idsUpTo(2), BulkOpenOptions{Concurrency: 1}); err != nil {
		t.Fatal(err)
	}
	if err := m.OpenBulk(context.Background(), idsUpTo(2), BulkOpenOptions{Concurrency: 1}); !errors.Is(err, ErrBulkBusy) {
		t.Fatalf("second OpenBulk = %v, want ErrBulkBusy", err)
	}
	m.CancelBulk()
	close(gate)
	_ = m.CloseAll(5 * time.Second)
}

// Proxies are handed out round-robin as per-launch overrides.
func TestOpenBulk_ProxyListRoundRobin(t *testing.T) {
	p := &bulkProbe{}
	m := newBulkManager(p, p.launcher(time.Millisecond, nil, 0))
	list := []string{"1.1.1.1:80", "2.2.2.2:80:u:p"}
	if err := m.OpenBulk(context.Background(), idsUpTo(3), BulkOpenOptions{Concurrency: 1, ProxyList: list}); err != nil {
		t.Fatal(err)
	}
	waitFor(t, func() bool { return p.lastProgress().Done == 3 })
	want := map[int64]string{1: list[0], 2: list[1], 3: list[0]}
	p.mu.Lock()
	defer p.mu.Unlock()
	for id, w := range want {
		if p.proxies[id] != w {
			t.Fatalf("profile %d got proxy %q, want %q", id, p.proxies[id], w)
		}
	}
	_ = m.CloseAll(5 * time.Second)
}

// An unusable proxy entry refuses the whole run instead of launching some
// profiles direct.
func TestOpenBulk_InvalidProxyRefusesWholeRun(t *testing.T) {
	var calls atomic.Int32
	m := newManager(blockingOpen(&calls), nil)
	for _, bad := range []string{"not-a-proxy", ":8080", "host:99999", "user@host:80"} {
		err := m.OpenBulk(context.Background(), idsUpTo(3), BulkOpenOptions{ProxyList: []string{"1.1.1.1:80", bad}})
		if err == nil {
			t.Fatalf("proxy %q accepted", bad)
		}
	}
	time.Sleep(30 * time.Millisecond)
	if calls.Load() != 0 {
		t.Fatal("a profile launched despite an invalid proxy list")
	}
}

// A full RAM gate delays a launch rather than failing it.
func TestOpenBulk_WaitsForRAMInsteadOfFailing(t *testing.T) {
	old := bulkRAMPollInterval
	bulkRAMPollInterval = 5 * time.Millisecond
	defer func() { bulkRAMPollInterval = old }()

	p := &bulkProbe{}
	m := newBulkManager(p, p.launcher(time.Millisecond, nil, 0))
	var checks atomic.Int32
	m.ramCheck = func() error {
		if checks.Add(1) <= 4 {
			return errors.New("RAM full")
		}
		return nil
	}
	if err := m.OpenBulk(context.Background(), idsUpTo(2), BulkOpenOptions{Concurrency: 1}); err != nil {
		t.Fatal(err)
	}
	waitFor(t, func() bool { return p.lastProgress().Done == 2 })
	if got := p.lastProgress(); got.Failed != 0 {
		t.Fatalf("progress = %+v, want none failed", got)
	}
	if checks.Load() < 5 {
		t.Fatalf("RAM gate checked %d times, launch did not wait", checks.Load())
	}
	_ = m.CloseAll(5 * time.Second)
}
