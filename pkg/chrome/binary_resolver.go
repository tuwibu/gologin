package chrome

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"time"

	"golang.org/x/sync/singleflight"

	"gologin/pkg/config"
	"gologin/pkg/resource"
)

// downloadTimeout caps one shared browser download + extract.
const downloadTimeout = 30 * time.Minute

// ResolvedBinary is a located chrome.exe and the version it belongs to.
type ResolvedBinary struct {
	Path    string
	Version string
}

// BinaryResolver finds the Orbita binary for a version, downloading it when missing.
type BinaryResolver struct {
	paths  config.Paths
	source resource.BrowserSource
	group  singleflight.Group // keyed by version: concurrent opens download once
}

func NewBinaryResolver(paths config.Paths, source resource.BrowserSource) *BinaryResolver {
	return &BinaryResolver{paths: paths, source: source}
}

// Resolve returns the local chrome.exe for version, installing it first when
// absent. version "" means the newest active version.
func (r *BinaryResolver) Resolve(ctx context.Context, version string) (*ResolvedBinary, error) {
	if version == "" {
		items, err := r.source.BrowserVersions(ctx)
		if err != nil {
			return nil, fmt.Errorf("fetch browser versions: %w", err)
		}
		if len(items) == 0 {
			return nil, errors.New("no active browser version available")
		}
		version = items[0].Version
	}

	if p := r.localPath(version); fileExists(p) {
		return &ResolvedBinary{Path: p, Version: version}, nil
	}

	// The shared download runs detached from any one caller's ctx: a caller
	// that gives up stops waiting, but must not fail the others' download.
	ch := r.group.DoChan(version, func() (any, error) {
		// Another caller may have finished while we were queued.
		if fileExists(r.localPath(version)) {
			return nil, nil
		}
		// Bounded so a stalled download cannot pin the version forever.
		dlCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), downloadTimeout)
		defer cancel()
		return nil, r.install(dlCtx, version)
	})
	select {
	case <-ctx.Done():
		return nil, fmt.Errorf("install browser %s: %w", version, ctx.Err())
	case res := <-ch:
		if res.Err != nil {
			return nil, fmt.Errorf("install browser %s: %w", version, res.Err)
		}
	}

	p := r.localPath(version)
	if !fileExists(p) {
		return nil, fmt.Errorf("binary not found after install: %s", p)
	}
	return &ResolvedBinary{Path: p, Version: version}, nil
}

// ListVersions returns the downloadable versions, newest first.
func (r *BinaryResolver) ListVersions(ctx context.Context) ([]resource.BrowserItem, error) {
	return r.source.BrowserVersions(ctx)
}

// ListInstalled returns versions that have a chrome.exe on disk.
func (r *BinaryResolver) ListInstalled() ([]string, error) {
	entries, err := os.ReadDir(filepath.Join(r.paths.Browsers, config.BrowserFolderName))
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var out []string
	for _, e := range entries {
		if e.IsDir() && fileExists(r.localPath(e.Name())) {
			out = append(out, e.Name())
		}
	}
	return out, nil
}

func (r *BinaryResolver) localPath(version string) string {
	return filepath.Join(r.paths.BrowserVersionDir(version), "chrome.exe")
}

func (r *BinaryResolver) install(ctx context.Context, version string) error {
	items, err := r.source.BrowserVersions(ctx)
	if err != nil {
		return fmt.Errorf("fetch browser versions: %w", err)
	}
	var fileKey string
	for _, it := range items {
		if it.Version == version {
			fileKey = it.FileKey
			break
		}
	}
	if fileKey == "" {
		return fmt.Errorf("version %s is not available", version)
	}
	urlSource := func(ctx context.Context) (string, int64, error) {
		return r.source.BrowserDownloadURL(ctx, fileKey)
	}
	return resource.NewSetup(ctx, version, urlSource, r.paths).Install()
}

func fileExists(path string) bool {
	if path == "" {
		return false
	}
	_, err := os.Stat(path)
	return err == nil
}
