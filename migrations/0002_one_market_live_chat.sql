-- ONE Country Market seller live rooms and moderated viewer chat.
-- Apply to the AmatexGlobal ONE D1 database before enabling the API.
CREATE TABLE IF NOT EXISTS one_seller_profiles (
  member_id TEXT PRIMARY KEY REFERENCES members(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  adult_verified INTEGER NOT NULL DEFAULT 0 CHECK (adult_verified IN (0,1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS one_live_sessions (
  id TEXT PRIMARY KEY,
  seller_id TEXT NOT NULL REFERENCES one_seller_profiles(member_id),
  room_name TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'live' CHECK (status IN ('live','ended')),
  started_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ended_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_one_live_status_started ON one_live_sessions(status, started_at DESC);
CREATE TABLE IF NOT EXISTS one_live_chat (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL REFERENCES one_live_sessions(id) ON DELETE CASCADE,
  member_id TEXT NOT NULL REFERENCES members(id),
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'visible' CHECK (status IN ('visible','hidden','reported')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_one_live_chat_session_id ON one_live_chat(session_id,id);
CREATE TABLE IF NOT EXISTS one_live_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id INTEGER NOT NULL REFERENCES one_live_chat(id) ON DELETE CASCADE,
  reporter_id TEXT NOT NULL REFERENCES members(id),
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(chat_id,reporter_id)
);
