package store

import "context"

// Group is a profile group.
type Group struct {
	ID           int64  `json:"id"`
	Name         string `json:"name"`
	Color        string `json:"color"`
	Note         string `json:"note"`
	ProfileCount int    `json:"profileCount"` // non-trashed profiles; filled by ListGroups only
	CreatedAt    int64  `json:"createdAt"`
	UpdatedAt    int64  `json:"updatedAt"`
}

// CreateGroup inserts g and returns it with ID/timestamps set.
func (s *Store) CreateGroup(ctx context.Context, g Group) (Group, error) {
	t := nowMs()
	res, err := s.db.ExecContext(ctx,
		`INSERT INTO groups(name,color,note,created_at,updated_at) VALUES(?,?,?,?,?)`, g.Name, g.Color, g.Note, t, t)
	if err != nil {
		return Group{}, err
	}
	g.ID, _ = res.LastInsertId()
	g.CreatedAt, g.UpdatedAt = t, t
	return g, nil
}

// ListGroups returns all groups ordered by name with their non-trashed profile counts.
func (s *Store) ListGroups(ctx context.Context) ([]Group, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT g.id,g.name,g.color,g.note,g.created_at,g.updated_at,
		(SELECT COUNT(*) FROM profiles p WHERE p.group_id=g.id AND p.deleted_at IS NULL)
		FROM groups g ORDER BY g.name`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Group{}
	for rows.Next() {
		var g Group
		if err := rows.Scan(&g.ID, &g.Name, &g.Color, &g.Note, &g.CreatedAt, &g.UpdatedAt, &g.ProfileCount); err != nil {
			return nil, err
		}
		out = append(out, g)
	}
	return out, rows.Err()
}

// UpdateGroup overwrites name/color/note of group g.ID.
func (s *Store) UpdateGroup(ctx context.Context, g Group) error {
	res, err := s.db.ExecContext(ctx, `UPDATE groups SET name=?,color=?,note=?,updated_at=? WHERE id=?`,
		g.Name, g.Color, g.Note, nowMs(), g.ID)
	return affected(res, err)
}

// DeleteGroup removes the group; its profiles are kept with group_id NULL.
func (s *Store) DeleteGroup(ctx context.Context, id int64) error {
	res, err := s.db.ExecContext(ctx, `DELETE FROM groups WHERE id=?`, id)
	return affected(res, err)
}
