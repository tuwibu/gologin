package main

import (
	"time"

	"gologin/pkg/profile"
)

// closeAllTimeout bounds how long CloseAllProfiles waits for browsers to exit.
const closeAllTimeout = 60 * time.Second

// OpenProfile starts the profile and returns immediately; progress arrives as
// "profile:status" events. An already-running profile is focused instead.
func (a *App) OpenProfile(id int64) error {
	return a.profileManager.Open(a.ctx, id, profile.OpenOptions{})
}

// CloseProfile terminates the profile's whole browser process tree.
func (a *App) CloseProfile(id int64) error {
	return a.profileManager.Close(id)
}

// FocusProfile brings the profile's browser window to the foreground.
func (a *App) FocusProfile(id int64) error {
	return a.profileManager.Focus(id)
}

// CloseAllProfiles closes every running profile and waits for them to exit.
func (a *App) CloseAllProfiles() error {
	return a.profileManager.CloseAll(closeAllTimeout)
}

// GetRunningProfiles lets the frontend resync state on page load.
func (a *App) GetRunningProfiles() []profile.RunningInfo {
	return a.profileManager.GetRunning()
}

// ArrangeProfiles tiles every running profile's window into a grid on the chosen monitor.
func (a *App) ArrangeProfiles(opts profile.ArrangeOptions) error {
	return a.profileManager.ArrangeRunning(opts)
}

// OpenProfilesBulk queues the profiles for launch and returns at once; progress arrives as
// "profile:bulk-open-progress" events. Concurrency <= 0 uses the saved setting. A proxy list
// overrides the profiles' proxies for this run only and is never stored.
func (a *App) OpenProfilesBulk(ids []int64, opts profile.BulkOpenOptions) error {
	if opts.Concurrency <= 0 {
		opts.Concurrency = a.loadSettings(a.ctx).MaxBulkConcurrency
	}
	return a.profileManager.OpenBulk(a.ctx, ids, opts)
}

// CancelBulkOpen drops the profiles of the running bulk launch that have not started yet.
func (a *App) CancelBulkOpen() {
	a.profileManager.CancelBulk()
}
