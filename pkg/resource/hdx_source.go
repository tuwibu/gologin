package resource

import (
	"context"

	"gologin/pkg/hdx"
)

// HDXSource adapts the HDX client to BrowserSource.
type HDXSource struct {
	Client *hdx.Client
}

// BrowserVersions lists active builds, newest first (server order).
func (s HDXSource) BrowserVersions(ctx context.Context) ([]BrowserItem, error) {
	items, err := s.Client.BrowserVersions(ctx)
	if err != nil {
		return nil, err
	}
	out := make([]BrowserItem, 0, len(items))
	for _, it := range items {
		out = append(out, BrowserItem{Version: it.Version, FileKey: it.FileKey})
	}
	return out, nil
}

// BrowserDownloadURL returns a fresh signed URL and the expected size.
func (s HDXSource) BrowserDownloadURL(ctx context.Context, fileKey string) (string, int64, error) {
	u, err := s.Client.BrowserDownloadURL(ctx, fileKey)
	if err != nil {
		return "", 0, err
	}
	return u.SignedURL, u.ContentLength, nil
}
