package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strings"
)

// Profile is a browser profile. FpValue/FpRaw are opaque JSON documents.
type Profile struct {
	ID             int64           `json:"id"`
	GLID           string          `json:"glId"`
	Name           string          `json:"name"`
	GroupID        *int64          `json:"groupId"`
	Tags           []string        `json:"tags"`
	Note           string          `json:"note"`
	ProxyID        *int64          `json:"proxyId"`
	ProxyStr       string          `json:"proxyStr"`
	BrowserVersion string          `json:"browserVersion"`
	FpValue        json.RawMessage `json:"fpValue"`
	FpRaw          json.RawMessage `json:"fpRaw"`
	FpSourceID     string          `json:"fpSourceId"`
	EnableWebRTC   bool            `json:"enableWebrtc"`
	LastOpenedAt   *int64          `json:"lastOpenedAt"`
	CreatedAt      int64           `json:"createdAt"`
	UpdatedAt      int64           `json:"updatedAt"`
	DeletedAt      *int64          `json:"deletedAt"`
}

// ProfileFilter narrows ListProfiles. Zero GroupID = any group. Trashed=true lists only soft-deleted rows.
type ProfileFilter struct {
	GroupID int64
	Tag     string
	Search  string // matches name, note or gl_id
	Trashed bool
	Limit   int // 0 = no limit
	Offset  int
}

// ProfilePatch updates only non-nil fields. For GroupID/ProxyID, a pointer to 0 clears the link (NULL).
type ProfilePatch struct {
	Name           *string
	GroupID        *int64
	Tags           *[]string
	Note           *string
	ProxyID        *int64
	ProxyStr       *string
	BrowserVersion *string
	FpValue        *json.RawMessage
	FpRaw          *json.RawMessage
	EnableWebRTC   *bool
}

const profileCols = `id,gl_id,name,group_id,tags,note,proxy_id,proxy_str,browser_version,fp_value,fp_raw,fp_source_id,
	enable_webrtc,last_opened_at,created_at,updated_at,deleted_at`

func scanProfile(r interface{ Scan(...any) error }) (Profile, error) {
	var p Profile
	var tags, fpv, fpr string
	var web int
	err := r.Scan(&p.ID, &p.GLID, &p.Name, &p.GroupID, &tags, &p.Note, &p.ProxyID, &p.ProxyStr, &p.BrowserVersion,
		&fpv, &fpr, &p.FpSourceID, &web, &p.LastOpenedAt, &p.CreatedAt, &p.UpdatedAt, &p.DeletedAt)
	if err != nil {
		return p, err
	}
	p.EnableWebRTC = web != 0
	p.FpValue, p.FpRaw = json.RawMessage(fpv), json.RawMessage(fpr)
	if err := json.Unmarshal([]byte(tags), &p.Tags); err != nil || p.Tags == nil {
		p.Tags = []string{}
	}
	return p, nil
}

func nullID(v int64) any {
	if v == 0 {
		return nil
	}
	return v
}

func rawOrEmptyObj(m json.RawMessage) string {
	if len(m) == 0 {
		return "{}"
	}
	return string(m)
}

func tagsJSON(t []string) string {
	if t == nil {
		t = []string{}
	}
	b, _ := json.Marshal(t)
	return string(b)
}

type execer interface {
	ExecContext(ctx context.Context, q string, args ...any) (sql.Result, error)
}

func insertProfile(ctx context.Context, q execer, p Profile, t int64) (Profile, error) {
	if p.GLID == "" {
		p.GLID = NewGLID()
	}
	web := 0
	if p.EnableWebRTC {
		web = 1
	}
	res, err := q.ExecContext(ctx, `INSERT INTO profiles(gl_id,name,group_id,tags,note,proxy_id,proxy_str,browser_version,
		fp_value,fp_raw,fp_source_id,enable_webrtc,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
		p.GLID, p.Name, p.GroupID, tagsJSON(p.Tags), p.Note, p.ProxyID, p.ProxyStr, p.BrowserVersion,
		rawOrEmptyObj(p.FpValue), rawOrEmptyObj(p.FpRaw), p.FpSourceID, web, t, t)
	if err != nil {
		return p, err
	}
	p.ID, _ = res.LastInsertId()
	p.CreatedAt, p.UpdatedAt = t, t
	if p.Tags == nil {
		p.Tags = []string{}
	}
	return p, nil
}

// CreateProfile inserts p (GLID generated when empty) and returns it with ID/timestamps set.
func (s *Store) CreateProfile(ctx context.Context, p Profile) (Profile, error) {
	return insertProfile(ctx, s.db, p, nowMs())
}

// CreateProfiles bulk-inserts in a single transaction; all-or-nothing.
func (s *Store) CreateProfiles(ctx context.Context, ps []Profile) ([]Profile, error) {
	out := make([]Profile, 0, len(ps))
	err := s.WithTx(ctx, func(tx *sql.Tx) error {
		t := nowMs()
		for _, p := range ps {
			c, err := insertProfile(ctx, tx, p, t)
			if err != nil {
				return err
			}
			out = append(out, c)
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return out, nil
}

// GetProfile returns the profile (trashed or not) or ErrNotFound.
func (s *Store) GetProfile(ctx context.Context, id int64) (Profile, error) {
	p, err := scanProfile(s.db.QueryRowContext(ctx, `SELECT `+profileCols+` FROM profiles WHERE id=?`, id))
	if errors.Is(err, sql.ErrNoRows) {
		return Profile{}, ErrNotFound
	}
	return p, err
}

// ListProfiles returns a page (newest first) plus the total matching rows ignoring Limit/Offset.
func (s *Store) ListProfiles(ctx context.Context, f ProfileFilter) ([]Profile, int, error) {
	where := []string{"deleted_at IS NULL"}
	if f.Trashed {
		where[0] = "deleted_at IS NOT NULL"
	}
	var args []any
	if f.GroupID != 0 {
		where = append(where, "group_id=?")
		args = append(args, f.GroupID)
	}
	if f.Tag != "" {
		where = append(where, "EXISTS (SELECT 1 FROM json_each(profiles.tags) WHERE value=?)")
		args = append(args, f.Tag)
	}
	if f.Search != "" {
		esc := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(f.Search)
		like := "%" + esc + "%"
		where = append(where, `(name LIKE ? ESCAPE '\' OR note LIKE ? ESCAPE '\' OR gl_id LIKE ? ESCAPE '\')`)
		args = append(args, like, like, like)
	}
	cond := strings.Join(where, " AND ")

	var total int
	if err := s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM profiles WHERE `+cond, args...).Scan(&total); err != nil {
		return nil, 0, err
	}
	q := `SELECT ` + profileCols + ` FROM profiles WHERE ` + cond + ` ORDER BY id DESC`
	qargs := append([]any{}, args...)
	if f.Limit > 0 {
		q += ` LIMIT ? OFFSET ?`
		qargs = append(qargs, f.Limit, f.Offset)
	}
	rows, err := s.db.QueryContext(ctx, q, qargs...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()
	items := []Profile{}
	for rows.Next() {
		p, err := scanProfile(rows)
		if err != nil {
			return nil, 0, err
		}
		items = append(items, p)
	}
	return items, total, rows.Err()
}

// UpdateProfile applies the non-nil fields of patch. Returns ErrNotFound if id does not exist.
func (s *Store) UpdateProfile(ctx context.Context, id int64, patch ProfilePatch) error {
	sets := []string{"updated_at=?"}
	args := []any{nowMs()}
	add := func(col string, v any) {
		sets = append(sets, col+"=?")
		args = append(args, v)
	}
	if patch.Name != nil {
		add("name", *patch.Name)
	}
	if patch.GroupID != nil {
		add("group_id", nullID(*patch.GroupID))
	}
	if patch.Tags != nil {
		add("tags", tagsJSON(*patch.Tags))
	}
	if patch.Note != nil {
		add("note", *patch.Note)
	}
	if patch.ProxyID != nil {
		add("proxy_id", nullID(*patch.ProxyID))
	}
	if patch.ProxyStr != nil {
		add("proxy_str", *patch.ProxyStr)
	}
	if patch.BrowserVersion != nil {
		add("browser_version", *patch.BrowserVersion)
	}
	if patch.FpValue != nil {
		add("fp_value", rawOrEmptyObj(*patch.FpValue))
	}
	if patch.FpRaw != nil {
		add("fp_raw", rawOrEmptyObj(*patch.FpRaw))
	}
	if patch.EnableWebRTC != nil {
		w := 0
		if *patch.EnableWebRTC {
			w = 1
		}
		add("enable_webrtc", w)
	}
	args = append(args, id)
	res, err := s.db.ExecContext(ctx, `UPDATE profiles SET `+strings.Join(sets, ",")+` WHERE id=?`, args...)
	return affected(res, err)
}

func idList(ids []int64) (string, []any) {
	ph := make([]string, len(ids))
	args := make([]any, len(ids))
	for i, id := range ids {
		ph[i], args[i] = "?", id
	}
	return strings.Join(ph, ","), args
}

// SoftDeleteProfiles moves profiles to trash (already-trashed rows are untouched).
func (s *Store) SoftDeleteProfiles(ctx context.Context, ids []int64) error {
	if len(ids) == 0 {
		return nil
	}
	ph, args := idList(ids)
	_, err := s.db.ExecContext(ctx, `UPDATE profiles SET deleted_at=? WHERE deleted_at IS NULL AND id IN (`+ph+`)`,
		append([]any{nowMs()}, args...)...)
	return err
}

// RestoreProfiles brings trashed profiles back.
func (s *Store) RestoreProfiles(ctx context.Context, ids []int64) error {
	if len(ids) == 0 {
		return nil
	}
	ph, args := idList(ids)
	_, err := s.db.ExecContext(ctx, `UPDATE profiles SET deleted_at=NULL WHERE id IN (`+ph+`)`, args...)
	return err
}

// HardDeleteProfiles removes rows permanently (profile directories are the caller's job).
func (s *Store) HardDeleteProfiles(ctx context.Context, ids []int64) error {
	if len(ids) == 0 {
		return nil
	}
	ph, args := idList(ids)
	_, err := s.db.ExecContext(ctx, `DELETE FROM profiles WHERE id IN (`+ph+`)`, args...)
	return err
}

// TouchProfileOpened stamps last_opened_at with now.
func (s *Store) TouchProfileOpened(ctx context.Context, id int64) error {
	res, err := s.db.ExecContext(ctx, `UPDATE profiles SET last_opened_at=? WHERE id=?`, nowMs(), id)
	return affected(res, err)
}

// ListTags returns the distinct tags across non-trashed profiles, sorted.
func (s *Store) ListTags(ctx context.Context) ([]string, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT DISTINCT j.value FROM profiles p, json_each(p.tags) j
		WHERE p.deleted_at IS NULL ORDER BY j.value`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []string{}
	for rows.Next() {
		var t string
		if err := rows.Scan(&t); err != nil {
			return nil, err
		}
		out = append(out, t)
	}
	return out, rows.Err()
}
