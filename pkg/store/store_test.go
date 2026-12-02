package store

import (
	"context"
	"fmt"
	"path/filepath"
	"regexp"
	"testing"
	"time"
)

func openTemp(t *testing.T) (*Store, string) {
	t.Helper()
	path := filepath.Join(t.TempDir(), "gologin.db")
	s, err := Open(path)
	if err != nil {
		t.Fatalf("open: %v", err)
	}
	t.Cleanup(func() { s.Close() })
	return s, path
}

func newProfile(name string) Profile {
	return Profile{Name: name, FpValue: []byte(`{"a":1}`), FpRaw: []byte(`{}`), EnableWebRTC: true}
}

func TestOpenTwiceIsIdempotentAndKeepsLocalUserID(t *testing.T) {
	ctx := context.Background()
	s, path := openTemp(t)
	id1, err := s.EnsureLocalUserID(ctx)
	if err != nil || !regexp.MustCompile(`^[0-9a-f]{24}$`).MatchString(id1) {
		t.Fatalf("bad local user id %q err=%v", id1, err)
	}
	s.Close()
	s2, err := Open(path)
	if err != nil {
		t.Fatalf("reopen: %v", err)
	}
	defer s2.Close()
	id2, _ := s2.EnsureLocalUserID(ctx)
	if id1 != id2 {
		t.Fatalf("local user id changed: %s -> %s", id1, id2)
	}
}

func TestImportProxiesSkipsDuplicatesAndCountsThem(t *testing.T) {
	ctx := context.Background()
	s, _ := openTemp(t)
	in := []Proxy{
		{Address: "1.1.1.1:80", Username: "u", Password: "p"},
		{Address: "2.2.2.2:80", Scheme: "socks5"},
		{Address: "1.1.1.1:80", Username: "u", Password: "p"},
	}
	ins, dup, err := s.CreateProxies(ctx, in)
	if err != nil || ins != 2 || dup != 1 {
		t.Fatalf("ins=%d dup=%d err=%v", ins, dup, err)
	}
	ins, dup, _ = s.CreateProxies(ctx, in[:1])
	if ins != 0 || dup != 1 {
		t.Fatalf("re-import: ins=%d dup=%d", ins, dup)
	}
}

func TestSoftDeletedProfileHiddenUntilRestored(t *testing.T) {
	ctx := context.Background()
	s, _ := openTemp(t)
	p, _ := s.CreateProfile(ctx, newProfile("a"))
	if err := s.SoftDeleteProfiles(ctx, []int64{p.ID}); err != nil {
		t.Fatal(err)
	}
	if items, total, _ := s.ListProfiles(ctx, ProfileFilter{}); len(items) != 0 || total != 0 {
		t.Fatalf("trashed profile visible in default list")
	}
	if items, _, _ := s.ListProfiles(ctx, ProfileFilter{Trashed: true}); len(items) != 1 {
		t.Fatalf("trash list want 1 got %d", len(items))
	}
	s.RestoreProfiles(ctx, []int64{p.ID})
	if items, _, _ := s.ListProfiles(ctx, ProfileFilter{}); len(items) != 1 {
		t.Fatalf("restored profile missing")
	}
}

func TestDeleteGroupKeepsProfiles(t *testing.T) {
	ctx := context.Background()
	s, _ := openTemp(t)
	g, _ := s.CreateGroup(ctx, Group{Name: "g"})
	pr := newProfile("a")
	pr.GroupID = &g.ID
	p, _ := s.CreateProfile(ctx, pr)
	if gs, _ := s.ListGroups(ctx); gs[0].ProfileCount != 1 {
		t.Fatalf("count want 1 got %d", gs[0].ProfileCount)
	}
	if err := s.DeleteGroup(ctx, g.ID); err != nil {
		t.Fatal(err)
	}
	got, err := s.GetProfile(ctx, p.ID)
	if err != nil || got.GroupID != nil {
		t.Fatalf("profile should survive with nil group: %+v err=%v", got, err)
	}
}

func TestDeleteProxyUnlinksProfiles(t *testing.T) {
	ctx := context.Background()
	s, _ := openTemp(t)
	px, _ := s.CreateProxy(ctx, Proxy{Address: "1.1.1.1:80"})
	pr := newProfile("a")
	pr.ProxyID = &px.ID
	p, _ := s.CreateProfile(ctx, pr)
	if err := s.DeleteProxy(ctx, px.ID); err != nil {
		t.Fatal(err)
	}
	got, err := s.GetProfile(ctx, p.ID)
	if err != nil || got.ProxyID != nil {
		t.Fatalf("profile should survive with nil proxy: %+v err=%v", got, err)
	}
}

func TestListFiltersByTagAndGroup(t *testing.T) {
	ctx := context.Background()
	s, _ := openTemp(t)
	g, _ := s.CreateGroup(ctx, Group{Name: "g"})
	a := newProfile("alpha")
	a.Tags = []string{"x", "y"}
	a.GroupID = &g.ID
	b := newProfile("beta")
	b.Tags = []string{"y"}
	s.CreateProfile(ctx, a)
	s.CreateProfile(ctx, b)
	if _, total, _ := s.ListProfiles(ctx, ProfileFilter{Tag: "y"}); total != 2 {
		t.Fatalf("tag y want 2 got %d", total)
	}
	if items, _, _ := s.ListProfiles(ctx, ProfileFilter{Tag: "x", GroupID: g.ID}); len(items) != 1 || items[0].Name != "alpha" {
		t.Fatalf("tag+group filter wrong: %+v", items)
	}
	if items, total, _ := s.ListProfiles(ctx, ProfileFilter{Search: "bet", Limit: 1}); len(items) != 1 || total != 1 {
		t.Fatalf("search wrong")
	}
	if tags, _ := s.ListTags(ctx); len(tags) != 2 || tags[0] != "x" || tags[1] != "y" {
		t.Fatalf("tags %v", tags)
	}
}

func TestBulkCreate500Under1s(t *testing.T) {
	ctx := context.Background()
	s, _ := openTemp(t)
	ps := make([]Profile, 500)
	for i := range ps {
		ps[i] = newProfile(fmt.Sprintf("p%d", i))
	}
	start := time.Now()
	out, err := s.CreateProfiles(ctx, ps)
	if err != nil || len(out) != 500 {
		t.Fatalf("err=%v n=%d", err, len(out))
	}
	if d := time.Since(start); d > time.Second {
		t.Fatalf("bulk create took %v", d)
	}
}
