package main

import (
	"context"
	"fmt"
	"log"
	"os"
	"sync"
	"time"

	"gologin/pkg/applog"
	"gologin/pkg/chrome"
	"gologin/pkg/config"
	"gologin/pkg/emit"
	"gologin/pkg/hdx"
	"gologin/pkg/profile"
	"gologin/pkg/proxy"
	"gologin/pkg/resource"
	"gologin/pkg/store"
	"gologin/pkg/system"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// closeAllOnExitTimeout bounds how long shutdown waits for browsers to exit.
const closeAllOnExitTimeout = 15 * time.Second

// App is the Wails service bound to the frontend.
type App struct {
	ctx            context.Context
	version        string
	paths          config.Paths
	store          *store.Store
	profileManager *profile.Manager
	statsMonitor   *system.StatsMonitor
	hdx            *hdx.Client
	resolver       *chrome.BinaryResolver
	checker        proxy.Checker
	// running reports tracked profiles; injectable so data bindings are testable without a browser.
	running func() []profile.RunningInfo
	// retryBackoff / fpConcurrency are zero in production (defaults apply); tests shrink them.
	retryBackoff  time.Duration
	fpConcurrency int
	versions      browserVersionCache
	// shutdownOnce: the window-close hook and ServiceShutdown both fire on exit.
	shutdownOnce sync.Once
}

// NewApp creates the App.
func NewApp(version string) *App {
	return &App{version: version}
}

// stderrIsTerminal is true only in dev (console attached); a windowsgui exe has no stderr.
func stderrIsTerminal() bool {
	st, err := os.Stderr.Stat()
	return err == nil && st.Mode()&os.ModeCharDevice != 0
}

// GetAppVersion returns the build-stamped application version.
func (a *App) GetAppVersion() string {
	return a.version
}

// GetDataDir returns the resolved data root.
func (a *App) GetDataDir() string {
	return a.paths.Root
}

// ServiceStartup resolves the portable data layout, opens the store and wires
// the launch pipeline before any window exists, so bindings never see nil.
func (a *App) ServiceStartup(ctx context.Context, _ application.ServiceOptions) error {
	a.ctx = ctx
	p, err := config.Resolve()
	if err != nil {
		return err
	}
	a.paths = p

	if err := applog.Setup(p.Logs, stderrIsTerminal()); err != nil {
		log.Printf("[app] log file: %v", err)
	}

	// Opt out of EcoQoS before spawning anything — children inherit priority.
	system.ApplySelf()

	st, err := store.Open(p.DB)
	if err != nil {
		return fmt.Errorf("open store: %w", err)
	}
	a.store = st

	a.hdx = hdx.New(hdx.DefaultBaseURL, nil)
	resolver := chrome.NewBinaryResolver(p, resource.HDXSource{Client: a.hdx})
	a.resolver = resolver
	a.checker = proxy.NewChecker()
	opener := profile.NewOpener(profile.OpenerDeps{
		Store:    st,
		Resolver: resolver,
		Paths:    p,
		RAMGate:  system.NewRAMGate(float64(a.loadSettings(ctx).RAMGatePercent)),
	})
	a.profileManager = profile.NewManager(opener, func(ev profile.StatusEvent) {
		emit.Event(profile.EventStatus, ev)
	})

	a.profileManager.OnBulkProgress(func(p profile.BulkProgress) {
		emit.Event(profile.EventBulkOpenProgress, p)
	})

	a.running = a.profileManager.GetRunning

	a.statsMonitor = system.NewStatsMonitor(3 * time.Second)
	a.statsMonitor.Start(ctx, func(s system.Stats) {
		emit.Event("system:stats", s)
	})
	return nil
}

// ServiceShutdown runs on every exit path; also called from the WindowClosing hook.
func (a *App) ServiceShutdown() error {
	a.shutdownOnce.Do(a.shutdown)
	return nil
}

func (a *App) shutdown() {
	if a.statsMonitor != nil {
		a.statsMonitor.Stop()
	}
	if a.profileManager != nil {
		if err := a.profileManager.Shutdown(closeAllOnExitTimeout); err != nil {
			log.Printf("[app] %v", err)
		}
	}
	if a.store != nil {
		if err := a.store.Close(); err != nil {
			log.Printf("[app] close store: %v", err)
		}
	}
}
