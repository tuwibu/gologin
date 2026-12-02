package resource

import (
	"archive/zip"
	"bytes"
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"sync/atomic"
	"testing"
	"time"

	"gologin/pkg/config"
)

func zipBytes(t *testing.T, files map[string]string) []byte {
	t.Helper()
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	for name, body := range files {
		w, err := zw.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		w.Write([]byte(body))
	}
	if err := zw.Close(); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func testPaths(t *testing.T) config.Paths {
	root := t.TempDir()
	return config.Paths{Browsers: filepath.Join(root, "browsers"), Temp: filepath.Join(root, "temp")}
}

// A signed URL expires after 600s, so every retry must ask for a new one.
func TestInstall_RetryRequestsFreshURLAndInstalls(t *testing.T) {
	archive := zipBytes(t, map[string]string{"chrome.exe": "fake", "locales/en.pak": "x"})
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/expired" {
			http.Error(w, "expired", http.StatusForbidden)
			return
		}
		w.Write(archive)
	}))
	defer srv.Close()

	var calls atomic.Int32
	src := func(ctx context.Context) (string, int64, error) {
		if calls.Add(1) == 1 {
			return srv.URL + "/expired", 0, nil
		}
		return srv.URL + "/fresh", int64(len(archive)), nil
	}

	paths := testPaths(t)
	s := NewSetup(context.Background(), "1.2.3", src, paths)
	s.retryDelay = 0
	if err := s.Install(); err != nil {
		t.Fatalf("install: %v", err)
	}
	if calls.Load() != 2 {
		t.Fatalf("URL requested %d times, want 2 (fresh URL per attempt)", calls.Load())
	}
	if _, err := os.Stat(filepath.Join(paths.BrowserVersionDir("1.2.3"), "chrome.exe")); err != nil {
		t.Fatalf("chrome.exe not at install path: %v", err)
	}
	if _, err := os.Stat(filepath.Join(paths.BrowserVersionDir("1.2.3"), "locales", "en.pak")); err != nil {
		t.Fatalf("nested file missing: %v", err)
	}
}

func TestInstall_FailsAfterThreeAttemptsAndLeavesNoInstall(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Error(w, "boom", http.StatusInternalServerError)
	}))
	defer srv.Close()

	var calls atomic.Int32
	src := func(ctx context.Context) (string, int64, error) {
		calls.Add(1)
		return srv.URL, 0, nil
	}
	paths := testPaths(t)
	s := NewSetup(context.Background(), "9.9.9", src, paths)
	s.retryDelay = 0
	if err := s.Install(); err == nil {
		t.Fatal("expected error")
	}
	if calls.Load() != 3 {
		t.Fatalf("attempts = %d, want 3", calls.Load())
	}
	if _, err := os.Stat(paths.BrowserVersionDir("9.9.9")); err == nil {
		t.Fatal("version dir must not exist after failed install")
	}
}

func TestUnzipToDir_RejectsZipSlip(t *testing.T) {
	dir := t.TempDir()
	zipPath := filepath.Join(dir, "evil.zip")
	if err := os.WriteFile(zipPath, zipBytes(t, map[string]string{"../escape.txt": "x"}), 0644); err != nil {
		t.Fatal(err)
	}
	dest := filepath.Join(dir, "out")
	os.MkdirAll(dest, 0755)
	if err := UnzipToDir(zipPath, dest); err == nil {
		t.Fatal("expected illegal path error")
	}
	if _, err := os.Stat(filepath.Join(dir, "escape.txt")); err == nil {
		t.Fatal("file escaped destination dir")
	}
}

// Regression: a failed attempt must not leave the progress ticker running.
func TestTrackProgress_StopsOnCancel(t *testing.T) {
	dir := t.TempDir()
	filePath := filepath.Join(dir, "fake.zip")
	if err := os.WriteFile(filePath, []byte("x"), 0644); err != nil {
		t.Fatalf("seed file: %v", err)
	}

	s := &Setup{} // emitter nil: Progress is never called on cancel path
	done := make(chan int64, 1)
	stop := make(chan struct{})

	finished := make(chan struct{})
	go func() {
		s.trackProgress(done, stop, filePath, 100)
		close(finished)
	}()

	close(stop)

	select {
	case <-finished:
	case <-time.After(2 * time.Second):
		t.Fatal("trackProgress did not return within 2s after stop closed")
	}
}

// A finished download must be renamable at once: if the progress poller
// still holds the file, Windows rejects the rename ("used by another
// process") and the browser install fails without retry. The window is a
// goroutine race, so the test repeats the download to make it show.
func TestAttemptDownload_ReleasesFileBeforeReturning(t *testing.T) {
	archive := zipBytes(t, map[string]string{"chrome.exe": "fake"})
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Write(archive)
	}))
	defer srv.Close()
	src := func(ctx context.Context) (string, int64, error) { return srv.URL, int64(len(archive)), nil }

	paths := testPaths(t)
	os.MkdirAll(paths.Temp, 0o755)
	s := NewSetup(context.Background(), "9.9.9", src, paths)
	for i := 0; i < 200; i++ {
		part := filepath.Join(paths.Temp, "dl.part")
		if err := s.attemptDownload(part); err != nil {
			t.Fatal(err)
		}
		if err := os.Rename(part, filepath.Join(paths.Temp, "dl.zip")); err != nil {
			t.Fatalf("iteration %d: rename right after download: %v", i, err)
		}
	}
}
