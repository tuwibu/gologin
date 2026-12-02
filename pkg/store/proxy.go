package store

import (
	"context"
	"database/sql"
	"errors"
)

// Proxy is a saved proxy. Password is stored in plaintext.
type Proxy struct {
	ID            int64  `json:"id"`
	Name          string `json:"name"`
	Scheme        string `json:"scheme"` // http | socks5
	Address       string `json:"address"`
	Username      string `json:"username"`
	Password      string `json:"password"`
	Status        string `json:"status"`
	Country       string `json:"country"`
	PublicIP      string `json:"publicIp"`
	LastCheckedAt *int64 `json:"lastCheckedAt"`
	CreatedAt     int64  `json:"createdAt"`
	UpdatedAt     int64  `json:"updatedAt"`
}

const proxyCols = `id,name,scheme,address,username,password,status,country,public_ip,last_checked_at,created_at,updated_at`

func scanProxy(r interface{ Scan(...any) error }) (Proxy, error) {
	var p Proxy
	err := r.Scan(&p.ID, &p.Name, &p.Scheme, &p.Address, &p.Username, &p.Password, &p.Status, &p.Country,
		&p.PublicIP, &p.LastCheckedAt, &p.CreatedAt, &p.UpdatedAt)
	return p, err
}

func defaultProxy(p *Proxy) {
	if p.Scheme == "" {
		p.Scheme = "http"
	}
	if p.Status == "" {
		p.Status = "pending"
	}
}

const proxyInsert = `INSERT INTO proxies(name,scheme,address,username,password,status,country,public_ip,created_at,updated_at)
	VALUES(?,?,?,?,?,?,?,?,?,?)`

// CreateProxy inserts p; a duplicate (address, username, password) returns a UNIQUE error.
func (s *Store) CreateProxy(ctx context.Context, p Proxy) (Proxy, error) {
	defaultProxy(&p)
	t := nowMs()
	res, err := s.db.ExecContext(ctx, proxyInsert, p.Name, p.Scheme, p.Address, p.Username, p.Password, p.Status, p.Country, p.PublicIP, t, t)
	if err != nil {
		return Proxy{}, err
	}
	p.ID, _ = res.LastInsertId()
	p.CreatedAt, p.UpdatedAt = t, t
	return p, nil
}

// CreateProxies bulk-inserts in one tx, skipping rows whose (address, username, password) already exist.
func (s *Store) CreateProxies(ctx context.Context, ps []Proxy) (inserted, dup int, err error) {
	err = s.WithTx(ctx, func(tx *sql.Tx) error {
		t := nowMs()
		for _, p := range ps {
			defaultProxy(&p)
			res, err := tx.ExecContext(ctx, proxyInsert+` ON CONFLICT(address,username,password) DO NOTHING`,
				p.Name, p.Scheme, p.Address, p.Username, p.Password, p.Status, p.Country, p.PublicIP, t, t)
			if err != nil {
				return err
			}
			if n, _ := res.RowsAffected(); n > 0 {
				inserted++
			} else {
				dup++
			}
		}
		return nil
	})
	if err != nil {
		return 0, 0, err
	}
	return inserted, dup, nil
}

// ListProxies returns all proxies, newest first.
func (s *Store) ListProxies(ctx context.Context) ([]Proxy, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT `+proxyCols+` FROM proxies ORDER BY id DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Proxy{}
	for rows.Next() {
		p, err := scanProxy(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

// GetProxy returns one proxy or ErrNotFound.
func (s *Store) GetProxy(ctx context.Context, id int64) (Proxy, error) {
	p, err := scanProxy(s.db.QueryRowContext(ctx, `SELECT `+proxyCols+` FROM proxies WHERE id=?`, id))
	if errors.Is(err, sql.ErrNoRows) {
		return Proxy{}, ErrNotFound
	}
	return p, err
}

// UpdateProxy overwrites the editable fields (name, scheme, address, username, password) of p.ID.
func (s *Store) UpdateProxy(ctx context.Context, p Proxy) error {
	defaultProxy(&p)
	res, err := s.db.ExecContext(ctx, `UPDATE proxies SET name=?,scheme=?,address=?,username=?,password=?,updated_at=? WHERE id=?`,
		p.Name, p.Scheme, p.Address, p.Username, p.Password, nowMs(), p.ID)
	return affected(res, err)
}

// UpdateProxyCheck records the result of a proxy health check.
func (s *Store) UpdateProxyCheck(ctx context.Context, id int64, status, country, ip string) error {
	t := nowMs()
	res, err := s.db.ExecContext(ctx, `UPDATE proxies SET status=?,country=?,public_ip=?,last_checked_at=?,updated_at=? WHERE id=?`,
		status, country, ip, t, t, id)
	return affected(res, err)
}

// DeleteProxy removes the proxy; profiles using it keep existing with proxy_id NULL.
func (s *Store) DeleteProxy(ctx context.Context, id int64) error {
	res, err := s.db.ExecContext(ctx, `DELETE FROM proxies WHERE id=?`, id)
	return affected(res, err)
}
