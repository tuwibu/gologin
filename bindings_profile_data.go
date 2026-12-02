package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"net/url"
	"os"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"gologin/pkg/emit"
	"gologin/pkg/hdx"
	"gologin/pkg/profile"
	"gologin/pkg/proxy"
	"gologin/pkg/store"
)

// EventBulkProgress carries BulkProgress while a bulk create/import runs.
const EventBulkProgress = "profile:bulk-progress"

const (
	maxNameLen           = 100
	maxNoteLen           = 2000
	maxTags              = 50
	maxTagLen            = 50
	maxBulkCount         = 1000
	defaultFPConcurrency = 4
	defaultRetryBackoff  = time.Second
)

// ---- DTOs (camelCase json = the contract the frontend consumes) ----

// CreateProfileInput is the payload of CreateProfile. GroupID/ProxyID 0 = none.
// ProxyID wins over ProxyStr when both are set. Empty BrowserVersion = newest at launch.
type CreateProfileInput struct {
	Name           string   `json:"name"`
	GroupID        int64    `json:"groupId"`
	Tags           []string `json:"tags"`
	Note           string   `json:"note"`
	ProxyID        int64    `json:"proxyId"`
	ProxyStr       string   `json:"proxyStr"`
	BrowserVersion string   `json:"browserVersion"`
	EnableWebRTC   bool     `json:"enableWebrtc"`
}

// BulkCreateInput creates Count profiles named NamePrefix+(StartIndex+i).
// Proxies (proxy strings) are assigned round-robin: profile i gets Proxies[i % len].
type BulkCreateInput struct {
	Count          int      `json:"count"`
	NamePrefix     string   `json:"namePrefix"`
	StartIndex     int      `json:"startIndex"`
	GroupID        int64    `json:"groupId"`
	Tags           []string `json:"tags"`
	Proxies        []string `json:"proxies"`
	BrowserVersion string   `json:"browserVersion"`
}

// BulkFailure is one item that was not created; Index is the 0-based position in the request.
type BulkFailure struct {
	Index int    `json:"index"`
	Error string `json:"error"`
}

// BulkResult is the outcome of CreateProfilesBulk / ImportProfiles.
type BulkResult struct {
	Created int           `json:"created"`
	IDs     []int64       `json:"ids"`
	Failed  []BulkFailure `json:"failed"`
}

// BulkProgress is the payload of EventBulkProgress.
type BulkProgress struct {
	Done  int `json:"done"`
	Total int `json:"total"`
}

// ProfileListFilter narrows ListProfiles. GroupID 0 = any group.
type ProfileListFilter struct {
	GroupID int64  `json:"groupId"`
	Tag     string `json:"tag"`
	Search  string `json:"search"`
	Trashed bool   `json:"trashed"`
	Limit   int    `json:"limit"`
	Offset  int    `json:"offset"`
}

// ProfileList is one page of profiles plus the total matching rows.
type ProfileList struct {
	Items []store.Profile `json:"items"`
	Total int             `json:"total"`
}

// UpdateProfileInput updates only non-nil fields. A pointer to 0 for GroupID/ProxyID clears the link.
// Setting a non-zero ProxyID clears ProxyStr and vice versa.
type UpdateProfileInput struct {
	Name           *string   `json:"name"`
	GroupID        *int64    `json:"groupId"`
	Tags           *[]string `json:"tags"`
	Note           *string   `json:"note"`
	ProxyID        *int64    `json:"proxyId"`
	ProxyStr       *string   `json:"proxyStr"`
	BrowserVersion *string   `json:"browserVersion"`
	EnableWebRTC   *bool     `json:"enableWebrtc"`
}

// BulkPatchInput is the subset of fields UpdateProfilesBulk can change.
type BulkPatchInput struct {
	GroupID  *int64    `json:"groupId"`
	Tags     *[]string `json:"tags"`
	ProxyID  *int64    `json:"proxyId"`
	ProxyStr *string   `json:"proxyStr"`
}

// ---- validation helpers ----

func validName(s string) (string, error) {
	s = strings.TrimSpace(s)
	if n := utf8.RuneCountInString(s); n < 1 || n > maxNameLen {
		return "", fmt.Errorf("Name must be 1-%d characters.", maxNameLen)
	}
	return s, nil
}

func validNote(s string) error {
	if utf8.RuneCountInString(s) > maxNoteLen {
		return fmt.Errorf("Note must be at most %d characters.", maxNoteLen)
	}
	return nil
}

// cleanTags trims, drops empties and duplicates, and enforces the limits.
func cleanTags(in []string) ([]string, error) {
	out := make([]string, 0, len(in))
	seen := map[string]bool{}
	for _, t := range in {
		t = strings.TrimSpace(t)
		if t == "" || seen[t] {
			continue
		}
		if utf8.RuneCountInString(t) > maxTagLen {
			return nil, fmt.Errorf("A tag must be at most %d characters.", maxTagLen)
		}
		seen[t] = true
		out = append(out, t)
	}
	if len(out) > maxTags {
		return nil, fmt.Errorf("At most %d tags per profile.", maxTags)
	}
	return out, nil
}

// validVersion accepts plain version strings only: it names a directory that may be deleted.
func validVersion(v string) error {
	if v == "" || len(v) > 64 || strings.Contains(v, "..") {
		return errors.New("Invalid browser version.")
	}
	for _, r := range v {
		ok := r >= '0' && r <= '9' || r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' || r == '.' || r == '-' || r == '_'
		if !ok {
			return errors.New("Invalid browser version.")
		}
	}
	return nil
}

// checkProxyStr validates a proxy string without echoing it (it may carry credentials).
func checkProxyStr(s string) error {
	if _, err := proxy.ParseProxy(s); err != nil {
		return errors.New("Invalid proxy. Use host:port, host:port:user:pass or user:pass@host:port, optionally prefixed with http:// or socks5://.")
	}
	return nil
}

// ---- error mapping: the single place raw errors become user-facing text ----

func friendlyError(err error) error {
	if err == nil {
		return nil
	}
	var apiErr *hdx.APIError
	var urlErr *url.Error
	var netErr net.Error
	msg := err.Error()
	switch {
	case errors.Is(err, hdx.ErrNoFingerprint):
		msg = "The fingerprint server returned no usable fingerprint. Please try again."
	case errors.As(err, &apiErr):
		switch {
		case apiErr.HTTPStatus == 429:
			msg = "The server is rate-limiting requests. Please wait a moment and try again."
		case apiErr.HTTPStatus >= 500:
			msg = "The server is temporarily unavailable. Please try again later."
		default:
			msg = "The server rejected the request: " + apiErr.Message
		}
	case errors.Is(err, context.DeadlineExceeded), errors.Is(err, io.EOF), errors.Is(err, io.ErrUnexpectedEOF),
		errors.As(err, &urlErr), errors.As(err, &netErr):
		msg = "Cannot reach the server. Check your internet connection and try again."
	case errors.Is(err, store.ErrNotFound):
		msg = "The item no longer exists."
	case strings.Contains(msg, "FOREIGN KEY constraint failed"):
		msg = "The selected group or proxy no longer exists."
	case strings.Contains(msg, "UNIQUE constraint failed: groups."):
		msg = "A group with this name already exists."
	case strings.Contains(msg, "UNIQUE constraint failed: proxies."):
		msg = "A proxy with the same address and credentials already exists."
	}
	return errors.New(msg)
}

// isTransient reports errors worth one retry: network failures, rate limit, 5xx.
func isTransient(err error) bool {
	if errors.Is(err, context.Canceled) {
		return false
	}
	var apiErr *hdx.APIError
	if errors.As(err, &apiErr) {
		return apiErr.HTTPStatus == 429 || apiErr.HTTPStatus >= 500
	}
	var urlErr *url.Error
	var netErr net.Error
	return errors.Is(err, io.EOF) || errors.Is(err, io.ErrUnexpectedEOF) ||
		errors.As(err, &urlErr) || errors.As(err, &netErr)
}

// generateFingerprint asks HDX for a fingerprint, retrying once with backoff on a transient error.
func (a *App) generateFingerprint(ctx context.Context) (hdx.Fingerprint, error) {
	fp, err := a.hdx.GenerateFingerprint(ctx)
	if err == nil || !isTransient(err) {
		return fp, err
	}
	backoff := a.retryBackoff
	if backoff == 0 {
		backoff = defaultRetryBackoff
	}
	select {
	case <-ctx.Done():
		return fp, err
	case <-time.After(backoff):
	}
	return a.hdx.GenerateFingerprint(ctx)
}

// ---- profile drafts ----

// refProxy validates the proxy reference and returns the (id, str) pair to store.
func (a *App) refProxy(ctx context.Context, proxyID int64, proxyStr string) (*int64, string, error) {
	proxyStr = strings.TrimSpace(proxyStr)
	if proxyID != 0 {
		if _, err := a.store.GetProxy(ctx, proxyID); err != nil {
			return nil, "", friendlyError(err)
		}
		return &proxyID, "", nil
	}
	if proxyStr != "" {
		if err := checkProxyStr(proxyStr); err != nil {
			return nil, "", err
		}
	}
	return nil, proxyStr, nil
}

// newDraft validates common fields and builds a profile without fingerprint.
func (a *App) newDraft(ctx context.Context, in CreateProfileInput) (store.Profile, error) {
	name, err := validName(in.Name)
	if err != nil {
		return store.Profile{}, err
	}
	if err := validNote(in.Note); err != nil {
		return store.Profile{}, err
	}
	tags, err := cleanTags(in.Tags)
	if err != nil {
		return store.Profile{}, err
	}
	if in.BrowserVersion != "" {
		if err := validVersion(in.BrowserVersion); err != nil {
			return store.Profile{}, err
		}
	}
	pid, pstr, err := a.refProxy(ctx, in.ProxyID, in.ProxyStr)
	if err != nil {
		return store.Profile{}, err
	}
	p := store.Profile{
		Name: name, Tags: tags, Note: in.Note, ProxyID: pid, ProxyStr: pstr,
		BrowserVersion: in.BrowserVersion, EnableWebRTC: in.EnableWebRTC,
	}
	if in.GroupID != 0 {
		g := in.GroupID
		p.GroupID = &g
	}
	return p, nil
}

func withFingerprint(p store.Profile, fp hdx.Fingerprint) store.Profile {
	p.FpValue, p.FpRaw, p.FpSourceID = fp.Value, fp.Raw, fp.SourceID
	return p
}

// ---- profile bindings ----

// CreateProfile generates a fingerprint and stores the profile. When the
// fingerprint cannot be obtained nothing is inserted.
func (a *App) CreateProfile(in CreateProfileInput) (store.Profile, error) {
	p, err := a.newDraft(a.ctx, in)
	if err != nil {
		return store.Profile{}, err
	}
	fp, err := a.generateFingerprint(a.ctx)
	if err != nil {
		return store.Profile{}, friendlyError(err)
	}
	created, err := a.store.CreateProfile(a.ctx, withFingerprint(p, fp))
	if err != nil {
		return store.Profile{}, friendlyError(err)
	}
	return created, nil
}

type bulkItem struct {
	draft store.Profile
	err   error // pre-validation failure; no fingerprint is requested
}

// CreateProfilesBulk creates Count profiles with fingerprints generated at
// concurrency 4; progress arrives as "profile:bulk-progress".
func (a *App) CreateProfilesBulk(in BulkCreateInput) (BulkResult, error) {
	if in.Count < 1 || in.Count > maxBulkCount {
		return BulkResult{}, fmt.Errorf("Count must be between 1 and %d.", maxBulkCount)
	}
	if in.StartIndex < 0 {
		return BulkResult{}, errors.New("Start index cannot be negative.")
	}
	proxies := make([]string, 0, len(in.Proxies))
	for _, s := range in.Proxies {
		if s = strings.TrimSpace(s); s != "" {
			if err := checkProxyStr(s); err != nil {
				return BulkResult{}, err
			}
			proxies = append(proxies, s)
		}
	}
	items := make([]bulkItem, in.Count)
	for i := range items {
		ci := CreateProfileInput{
			Name:    fmt.Sprintf("%s%d", in.NamePrefix, in.StartIndex+i),
			GroupID: in.GroupID, Tags: in.Tags, BrowserVersion: in.BrowserVersion, EnableWebRTC: true,
		}
		if len(proxies) > 0 {
			ci.ProxyStr = proxies[i%len(proxies)]
		}
		items[i].draft, items[i].err = a.newDraft(a.ctx, ci)
		if i == 0 && items[i].err != nil {
			return BulkResult{}, items[i].err // same cause for every item: reject the request
		}
	}
	return a.runBulk(items), nil
}

// ImportProfiles creates one profile per non-blank "name|proxy" line (proxy optional).
// Failure indexes refer to positions in lines.
func (a *App) ImportProfiles(lines []string) (BulkResult, error) {
	var items []bulkItem
	var origin []int // items[k] came from lines[origin[k]]
	for i, line := range lines {
		if strings.TrimSpace(line) == "" {
			continue
		}
		name, px, _ := strings.Cut(line, "|")
		d, err := a.newDraft(a.ctx, CreateProfileInput{Name: name, ProxyStr: px, EnableWebRTC: true})
		items = append(items, bulkItem{draft: d, err: err})
		origin = append(origin, i)
	}
	if len(items) == 0 {
		return BulkResult{}, errors.New("Nothing to import.")
	}
	if len(items) > maxBulkCount {
		return BulkResult{}, fmt.Errorf("At most %d profiles per import.", maxBulkCount)
	}
	res := a.runBulk(items)
	for i := range res.Failed {
		res.Failed[i].Index = origin[res.Failed[i].Index]
	}
	return res, nil
}

func (a *App) runBulk(items []bulkItem) BulkResult {
	conc := a.fpConcurrency
	if conc <= 0 {
		conc = defaultFPConcurrency
	}
	total := len(items)
	fps := make([]hdx.Fingerprint, total)
	errs := make([]error, total)

	var mu sync.Mutex
	done := 0
	finish := func(i int, err error) {
		mu.Lock()
		defer mu.Unlock()
		errs[i] = err
		done++
		emit.Event(EventBulkProgress, BulkProgress{Done: done, Total: total})
	}

	jobs := make(chan int)
	var wg sync.WaitGroup
	for w := 0; w < conc; w++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for i := range jobs {
				if items[i].err != nil {
					finish(i, items[i].err)
					continue
				}
				fp, err := a.generateFingerprint(a.ctx)
				if err != nil {
					finish(i, friendlyError(err))
					continue
				}
				fps[i] = fp
				finish(i, nil)
			}
		}()
	}
	for i := range items {
		jobs <- i
	}
	close(jobs)
	wg.Wait()

	res := BulkResult{IDs: []int64{}, Failed: []BulkFailure{}}
	var batch []store.Profile
	var batchIdx []int
	for i := range items {
		if errs[i] != nil {
			res.Failed = append(res.Failed, BulkFailure{Index: i, Error: errs[i].Error()})
			continue
		}
		batch = append(batch, withFingerprint(items[i].draft, fps[i]))
		batchIdx = append(batchIdx, i)
	}
	if len(batch) == 0 {
		return res
	}
	created, err := a.store.CreateProfiles(a.ctx, batch)
	if err != nil { // one transaction: nothing was inserted
		msg := friendlyError(err).Error()
		for _, i := range batchIdx {
			res.Failed = append(res.Failed, BulkFailure{Index: i, Error: msg})
		}
		sort.Slice(res.Failed, func(x, y int) bool { return res.Failed[x].Index < res.Failed[y].Index })
		return res
	}
	for _, c := range created {
		res.IDs = append(res.IDs, c.ID)
	}
	res.Created = len(created)
	return res
}

// ListProfiles returns a page of profiles (newest first) and the total match count.
func (a *App) ListProfiles(f ProfileListFilter) (ProfileList, error) {
	items, total, err := a.store.ListProfiles(a.ctx, store.ProfileFilter{
		GroupID: f.GroupID, Tag: f.Tag, Search: f.Search, Trashed: f.Trashed, Limit: f.Limit, Offset: f.Offset,
	})
	if err != nil {
		return ProfileList{}, friendlyError(err)
	}
	return ProfileList{Items: items, Total: total}, nil
}

// GetProfile returns one profile (trashed or not).
func (a *App) GetProfile(id int64) (store.Profile, error) {
	p, err := a.store.GetProfile(a.ctx, id)
	return p, friendlyError(err)
}

// toPatch validates in and builds the store patch, keeping ProxyID/ProxyStr mutually exclusive.
func (a *App) toPatch(ctx context.Context, in UpdateProfileInput) (store.ProfilePatch, error) {
	var patch store.ProfilePatch
	if in.Name != nil {
		n, err := validName(*in.Name)
		if err != nil {
			return patch, err
		}
		patch.Name = &n
	}
	if in.Note != nil {
		if err := validNote(*in.Note); err != nil {
			return patch, err
		}
		patch.Note = in.Note
	}
	if in.Tags != nil {
		t, err := cleanTags(*in.Tags)
		if err != nil {
			return patch, err
		}
		patch.Tags = &t
	}
	if in.BrowserVersion != nil {
		if *in.BrowserVersion != "" {
			if err := validVersion(*in.BrowserVersion); err != nil {
				return patch, err
			}
		}
		patch.BrowserVersion = in.BrowserVersion
	}
	patch.GroupID, patch.EnableWebRTC = in.GroupID, in.EnableWebRTC

	switch {
	case in.ProxyID != nil && *in.ProxyID != 0:
		if _, err := a.store.GetProxy(ctx, *in.ProxyID); err != nil {
			return patch, friendlyError(err)
		}
		empty := ""
		patch.ProxyID, patch.ProxyStr = in.ProxyID, &empty
	case in.ProxyStr != nil:
		s := strings.TrimSpace(*in.ProxyStr)
		if s != "" {
			if err := checkProxyStr(s); err != nil {
				return patch, err
			}
			zero := int64(0)
			patch.ProxyID = &zero
		} else if in.ProxyID != nil {
			patch.ProxyID = in.ProxyID
		}
		patch.ProxyStr = &s
	case in.ProxyID != nil: // pointer to 0: clear the saved-proxy link
		patch.ProxyID = in.ProxyID
	}
	return patch, nil
}

// UpdateProfile applies the non-nil fields of in and returns the stored profile.
func (a *App) UpdateProfile(id int64, in UpdateProfileInput) (store.Profile, error) {
	patch, err := a.toPatch(a.ctx, in)
	if err != nil {
		return store.Profile{}, err
	}
	if err := a.store.UpdateProfile(a.ctx, id, patch); err != nil {
		return store.Profile{}, friendlyError(err)
	}
	return a.GetProfile(id)
}

// UpdateProfilesBulk applies the same patch to every id; it stops at the first failure.
func (a *App) UpdateProfilesBulk(ids []int64, in BulkPatchInput) error {
	patch, err := a.toPatch(a.ctx, UpdateProfileInput{
		GroupID: in.GroupID, Tags: in.Tags, ProxyID: in.ProxyID, ProxyStr: in.ProxyStr,
	})
	if err != nil {
		return err
	}
	for n, id := range ids {
		if err := a.store.UpdateProfile(a.ctx, id, patch); err != nil {
			return fmt.Errorf("Updated %d of %d profiles: %w", n, len(ids), friendlyError(err))
		}
	}
	return nil
}

// TrashProfiles moves profiles to the trash.
func (a *App) TrashProfiles(ids []int64) error {
	return friendlyError(a.store.SoftDeleteProfiles(a.ctx, ids))
}

// RestoreProfiles brings trashed profiles back.
func (a *App) RestoreProfiles(ids []int64) error {
	return friendlyError(a.store.RestoreProfiles(a.ctx, ids))
}

// trackedIDs returns the ids of profiles that are starting, running or closing.
func (a *App) trackedIDs() map[int64]bool {
	out := map[int64]bool{}
	for _, r := range a.running() {
		out[r.ID] = true
	}
	return out
}

// DeleteProfilesPermanently removes rows and profile folders. Refused while any
// of the profiles is running; a folder is only removed after its gl_id is
// validated as a direct child of the profiles root.
func (a *App) DeleteProfilesPermanently(ids []int64) error {
	tracked := a.trackedIDs()
	dirs := map[int64]string{}
	for _, id := range ids {
		if tracked[id] {
			return errors.New("Close the running profile before deleting it permanently.")
		}
		p, err := a.store.GetProfile(a.ctx, id)
		if errors.Is(err, store.ErrNotFound) {
			continue
		}
		if err != nil {
			return friendlyError(err)
		}
		dir, err := profile.ProfileDirFor(a.paths, p.GLID)
		if err != nil {
			return errors.New("Profile has an invalid id; refusing to delete its folder.")
		}
		dirs[id] = dir
	}
	var deletable []int64
	failed := 0
	for _, id := range ids {
		dir, ok := dirs[id]
		if !ok {
			continue
		}
		if err := os.RemoveAll(dir); err != nil {
			failed++
			continue
		}
		deletable = append(deletable, id)
	}
	if err := a.store.HardDeleteProfiles(a.ctx, deletable); err != nil {
		return friendlyError(err)
	}
	if failed > 0 {
		return fmt.Errorf("Could not delete the folder of %d profile(s). Close any program using it and try again.", failed)
	}
	return nil
}

// RegenerateFingerprint replaces the profile's fingerprint. Refused while it runs.
func (a *App) RegenerateFingerprint(id int64) (store.Profile, error) {
	if a.trackedIDs()[id] {
		return store.Profile{}, errors.New("Close the running profile before regenerating its fingerprint.")
	}
	if _, err := a.store.GetProfile(a.ctx, id); err != nil {
		return store.Profile{}, friendlyError(err)
	}
	fp, err := a.generateFingerprint(a.ctx)
	if err != nil {
		return store.Profile{}, friendlyError(err)
	}
	if err := a.store.UpdateProfile(a.ctx, id, store.ProfilePatch{FpValue: &fp.Value, FpRaw: &fp.Raw}); err != nil {
		return store.Profile{}, friendlyError(err)
	}
	return a.GetProfile(id)
}

// ListTags returns the distinct tags across non-trashed profiles.
func (a *App) ListTags() ([]string, error) {
	t, err := a.store.ListTags(a.ctx)
	return t, friendlyError(err)
}
