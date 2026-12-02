package resource

import (
	"context"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"time"

	"gologin/pkg/config"
)

// BrowserItem is one downloadable browser build.
type BrowserItem struct {
	Version string
	FileKey string
}

// BrowserSource is where versions and download URLs come from.
type BrowserSource interface {
	// BrowserVersions lists active builds, newest first.
	BrowserVersions(ctx context.Context) ([]BrowserItem, error)
	// BrowserDownloadURL returns a fresh signed URL (short TTL) and the expected size.
	BrowserDownloadURL(ctx context.Context, fileKey string) (url string, size int64, err error)
}

// URLSource returns a fresh download URL; called once per attempt because
// signed URLs expire.
type URLSource func(ctx context.Context) (url string, size int64, err error)

// Setup downloads + extracts a single browser version.
// Retry 3x, atomic rename, progress events.
type Setup struct {
	ctx        context.Context
	version    string
	urlSource  URLSource
	paths      config.Paths
	emitter    *ResourceEmitter
	retryDelay time.Duration
	tempDir    string
}

// NewSetup creates a Setup for a single browser version.
func NewSetup(ctx context.Context, version string, urlSource URLSource, paths config.Paths) *Setup {
	key := fmt.Sprintf("%s-%s", config.BrowserFolderName, version)
	title := fmt.Sprintf("%s v%s", config.BrowserFolderName, version)
	return &Setup{
		ctx:        ctx,
		version:    version,
		urlSource:  urlSource,
		paths:      paths,
		emitter:    NewResourceEmitter(ctx, key, title),
		retryDelay: 2 * time.Second,
	}
}

// Install checks whether the version already exists locally; downloads if not.
func (s *Setup) Install() (err error) {
	if err := s.initFolders(); err != nil {
		return fmt.Errorf("init folders: %w", err)
	}

	if s.versionExists() {
		return nil // already installed
	}

	s.emitter.Start()
	defer func() {
		if err != nil {
			s.emitter.Error(err.Error())
			if s.tempDir != "" {
				os.RemoveAll(s.tempDir) // best-effort; leftovers from a failed extract
			}
			os.Remove(s.zipPath())
		} else {
			s.emitter.Finish()
		}
	}()

	if err = s.downloadBrowser(); err != nil {
		return fmt.Errorf("download %s: %w", s.version, err)
	}
	if err = s.extractBrowser(); err != nil {
		return fmt.Errorf("extract %s: %w", s.version, err)
	}
	if err = s.replaceBrowser(); err != nil {
		return fmt.Errorf("replace %s: %w", s.version, err)
	}
	s.cleanup() // best-effort, non-fatal
	return nil
}

// versionExists returns true when the target binary folder already exists.
func (s *Setup) versionExists() bool {
	info, err := os.Stat(s.browserDir())
	return err == nil && info.IsDir()
}

func (s *Setup) browserDir() string {
	return s.paths.BrowserVersionDir(s.version)
}

func (s *Setup) zipPath() string {
	return filepath.Join(s.paths.Temp, fmt.Sprintf("%s-%s.zip", config.BrowserFolderName, s.version))
}

func (s *Setup) initFolders() error {
	for _, dir := range []string{
		s.paths.Temp,
		filepath.Dir(s.browserDir()),
	} {
		if err := os.MkdirAll(dir, 0755); err != nil {
			return err
		}
	}
	return nil
}

// downloadBrowser retries up to 3 times, using attempt-suffixed filenames so
// failed partial files don't collide with subsequent attempts. Each attempt
// asks for a fresh signed URL.
func (s *Setup) downloadBrowser() error {
	const maxRetries = 3
	var lastErr error

	for attempt := 1; attempt <= maxRetries; attempt++ {
		filePath := fmt.Sprintf("%s.attempt%d", s.zipPath(), attempt)

		if attempt > 1 {
			os.Remove(fmt.Sprintf("%s.attempt%d", s.zipPath(), attempt-1)) // clean previous partial
			select {
			case <-s.ctx.Done():
				return s.ctx.Err()
			case <-time.After(s.retryDelay):
			}
		}

		if err := s.attemptDownload(filePath); err != nil {
			lastErr = err
			os.Remove(filePath)
			if s.ctx.Err() != nil {
				return s.ctx.Err()
			}
			continue
		}

		final := s.zipPath()
		os.Remove(final) // remove stale file if present
		if err := os.Rename(filePath, final); err != nil {
			return fmt.Errorf("rename download file: %w", err)
		}
		return nil
	}

	return fmt.Errorf("download failed after %d attempts: %w", maxRetries, lastErr)
}

// attemptDownload fetches a fresh signed URL then streams to filePath.
// Stall detection: 60 s with no bytes aborts the read.
func (s *Setup) attemptDownload(filePath string) error {
	url, size, err := s.urlSource(s.ctx)
	if err != nil {
		return fmt.Errorf("generate download URL: %w", err)
	}

	file, err := os.Create(filePath)
	if err != nil {
		return fmt.Errorf("create file %s: %w", filePath, err)
	}
	defer file.Close()

	// Progress goroutine polls file size; stop channel guarantees it exits on
	// every return path so a failed attempt cannot keep emitting stale progress.
	done := make(chan int64, 1)
	stopProgress := make(chan struct{})
	progressExited := make(chan struct{})
	go func() {
		defer close(progressExited)
		s.trackProgress(done, stopProgress, filePath, size)
	}()
	// Wait for the poller to close its handle: on Windows an open handle
	// makes the caller's rename of filePath fail.
	defer func() {
		close(stopProgress)
		<-progressExited
	}()

	client := &http.Client{
		Timeout: 10 * time.Minute,
		Transport: &http.Transport{
			ResponseHeaderTimeout: 30 * time.Second,
			IdleConnTimeout:       90 * time.Second,
		},
	}

	req, err := http.NewRequestWithContext(s.ctx, http.MethodGet, url, nil)
	if err != nil {
		return fmt.Errorf("build request: %w", err)
	}

	resp, err := client.Do(req)
	if err != nil {
		return fmt.Errorf("GET browser archive: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 2048))
		log.Printf("[resource] download non-2xx status=%d body=%s", resp.StatusCode, string(body))
		return fmt.Errorf("unexpected status %d", resp.StatusCode)
	}

	copyCtx, cancel := context.WithTimeout(s.ctx, 10*time.Minute)
	defer cancel()

	reader := &stallReader{reader: resp.Body, ctx: copyCtx, stallTimeout: 60 * time.Second}
	n, err := io.Copy(file, reader)
	if err != nil {
		return fmt.Errorf("download stream: %w", err)
	}
	done <- n
	return nil
}

// trackProgress polls the growing file on disk and emits progress events.
// Exits on `done` (success: emit final 100%) or `stop` (any return path
// from attemptDownload: no extra emit).
func (s *Setup) trackProgress(done <-chan int64, stop <-chan struct{}, filePath string, total int64) {
	f, err := os.Open(filePath)
	if err != nil {
		return
	}
	defer f.Close()

	if total <= 0 {
		total = 1 // avoid divide-by-zero
	}

	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-done:
			s.emitter.Progress("Downloading", 100)
			return
		case <-stop:
			return
		case <-ticker.C:
			info, err := f.Stat()
			if err != nil {
				return
			}
			pct := float64(info.Size()) / float64(total) * 100
			if pct > 100 {
				pct = 100
			}
			s.emitter.Progress("Downloading", pct)
		}
	}
}

// stallReader wraps io.Reader with per-read stall detection.
type stallReader struct {
	reader       io.Reader
	ctx          context.Context
	stallTimeout time.Duration
}

func (r *stallReader) Read(p []byte) (int, error) {
	type result struct {
		n   int
		err error
	}
	ch := make(chan result, 1)
	go func() {
		n, err := r.reader.Read(p)
		ch <- result{n, err}
	}()
	select {
	case <-r.ctx.Done():
		return 0, r.ctx.Err()
	case <-time.After(r.stallTimeout):
		return 0, fmt.Errorf("stall: no data for %v", r.stallTimeout)
	case res := <-ch:
		return res.n, res.err
	}
}

// extractBrowser unzips the downloaded archive into a temp directory.
func (s *Setup) extractBrowser() error {
	s.emitter.Progress("Extracting", 0)

	s.tempDir = filepath.Join(s.paths.Temp, fmt.Sprintf("%s-%s", config.BrowserFolderName, s.version))
	os.RemoveAll(s.tempDir)
	if err := os.MkdirAll(s.tempDir, 0755); err != nil {
		return fmt.Errorf("create temp dir: %w", err)
	}

	if err := UnzipToDir(s.zipPath(), s.tempDir); err != nil {
		return fmt.Errorf("unzip: %w", err)
	}
	return nil
}

// replaceBrowser atomically renames the temp dir to the final browser dir.
func (s *Setup) replaceBrowser() error {
	s.emitter.Progress("Installing", 0)
	target := s.browserDir()
	os.RemoveAll(target) // remove previous partial install if present
	if err := os.Rename(s.tempDir, target); err != nil {
		return fmt.Errorf("rename %s to %s: %w", s.tempDir, target, err)
	}
	return nil
}

// cleanup removes the downloaded zip; non-fatal.
func (s *Setup) cleanup() {
	zipPath := s.zipPath()
	const tries = 5
	for i := 1; i <= tries; i++ {
		if err := os.Remove(zipPath); err == nil || os.IsNotExist(err) {
			return
		}
		time.Sleep(time.Duration(i) * 200 * time.Millisecond)
	}
}
