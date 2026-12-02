//go:build windows

package chrome

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"golang.org/x/sys/windows"
)

// TestMain doubles as a fake browser: with FAKE_BROWSER=parent the test binary
// spawns a child copy of itself (like Orbita spawns renderers), records the
// child's PID and sleeps.
func TestMain(m *testing.M) {
	switch os.Getenv("FAKE_BROWSER") {
	case "parent":
		child := exec.Command(os.Args[0])
		child.Env = append(os.Environ(), "FAKE_BROWSER=child")
		if err := child.Start(); err != nil {
			os.Exit(3)
		}
		_ = os.WriteFile(os.Getenv("FAKE_BROWSER_PIDFILE"), []byte(strconv.Itoa(child.Process.Pid)), 0o644)
		time.Sleep(time.Minute)
		os.Exit(0)
	case "child":
		time.Sleep(time.Minute)
		os.Exit(0)
	}
	os.Exit(m.Run())
}

func launchFakeBrowser(t *testing.T) (*LaunchResult, int) {
	t.Helper()
	pidFile := filepath.Join(t.TempDir(), "child.pid")
	t.Setenv("FAKE_BROWSER", "parent")
	t.Setenv("FAKE_BROWSER_PIDFILE", pidFile)
	res, err := NewLauncher(os.Args[0]).Launch(context.Background(), ChromeArgs{})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { res.Job.Terminate(); res.Job.Close() })
	deadline := time.Now().Add(10 * time.Second)
	for time.Now().Before(deadline) {
		if b, err := os.ReadFile(pidFile); err == nil && len(strings.TrimSpace(string(b))) > 0 {
			pid, _ := strconv.Atoi(strings.TrimSpace(string(b)))
			return res, pid
		}
		time.Sleep(50 * time.Millisecond)
	}
	t.Fatal("fake browser never spawned its child")
	return nil, 0
}

func alive(pid int) bool {
	h, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, uint32(pid))
	if err != nil {
		return false
	}
	defer windows.CloseHandle(h)
	var code uint32
	if err := windows.GetExitCodeProcess(h, &code); err != nil {
		return false
	}
	return code == 259 // STILL_ACTIVE
}

func waitDead(t *testing.T, pid int) {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for alive(pid) {
		if time.Now().After(deadline) {
			t.Fatalf("pid %d still alive", pid)
		}
		time.Sleep(50 * time.Millisecond)
	}
}

// Closing a profile must take down the browser's children, not just the
// process we started.
func TestJobTerminate_KillsWholeTree(t *testing.T) {
	res, child := launchFakeBrowser(t)
	if !alive(child) {
		t.Fatal("child not running before terminate")
	}
	if err := res.Job.Terminate(); err != nil {
		t.Fatal(err)
	}
	_ = res.Cmd.Wait()
	waitDead(t, res.PID)
	waitDead(t, child)
}

// When the app dies its job handle closes; kill-on-close must then end the
// whole browser tree so no orphaned orbita.exe survives.
func TestJobClose_KillsWholeTree(t *testing.T) {
	res, child := launchFakeBrowser(t)
	if err := res.Job.Close(); err != nil {
		t.Fatal(err)
	}
	_ = res.Cmd.Wait()
	waitDead(t, res.PID)
	waitDead(t, child)
}
