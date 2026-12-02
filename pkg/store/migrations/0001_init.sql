CREATE TABLE groups (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  color TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE proxies (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL DEFAULT '',
  scheme TEXT NOT NULL DEFAULT 'http' CHECK (scheme IN ('http', 'socks5')),
  address TEXT NOT NULL,
  username TEXT NOT NULL DEFAULT '',
  password TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  country TEXT NOT NULL DEFAULT '',
  public_ip TEXT NOT NULL DEFAULT '',
  last_checked_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (address, username, password)
);

CREATE TABLE profiles (
  id INTEGER PRIMARY KEY,
  gl_id TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  group_id INTEGER REFERENCES groups(id) ON DELETE SET NULL,
  tags TEXT NOT NULL DEFAULT '[]',
  note TEXT NOT NULL DEFAULT '',
  proxy_id INTEGER REFERENCES proxies(id) ON DELETE SET NULL,
  proxy_str TEXT NOT NULL DEFAULT '',
  browser_version TEXT NOT NULL DEFAULT '',
  fp_value TEXT NOT NULL,
  fp_raw TEXT NOT NULL,
  fp_source_id TEXT NOT NULL DEFAULT '',
  enable_webrtc INTEGER NOT NULL DEFAULT 1,
  last_opened_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);

CREATE INDEX idx_profiles_group ON profiles(group_id);

CREATE INDEX idx_profiles_deleted ON profiles(deleted_at);

CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
