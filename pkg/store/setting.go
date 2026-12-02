package store

import (
	"context"
	"database/sql"
	"errors"
)

// GetSetting returns the value for key; ok=false if unset.
func (s *Store) GetSetting(ctx context.Context, key string) (string, bool, error) {
	var v string
	err := s.db.QueryRowContext(ctx, `SELECT value FROM settings WHERE key=?`, key).Scan(&v)
	if errors.Is(err, sql.ErrNoRows) {
		return "", false, nil
	}
	return v, err == nil, err
}

// SetSetting upserts a setting.
func (s *Store) SetSetting(ctx context.Context, key, value string) error {
	_, err := s.db.ExecContext(ctx,
		`INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`, key, value)
	return err
}

// EnsureLocalUserID returns the persistent 24-hex local user id, generating it once.
func (s *Store) EnsureLocalUserID(ctx context.Context) (string, error) {
	const key = "local_user_id"
	if v, ok, err := s.GetSetting(ctx, key); err != nil || ok {
		return v, err
	}
	if _, err := s.db.ExecContext(ctx, `INSERT OR IGNORE INTO settings(key,value) VALUES(?,?)`, key, NewGLID()); err != nil {
		return "", err
	}
	v, _, err := s.GetSetting(ctx, key)
	return v, err
}
