CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  kind TEXT NOT NULL CHECK (kind IN ('stop-mark', 'problem')),
  app_version TEXT NOT NULL,
  client_id TEXT,
  lat REAL,
  lon REAL,
  accuracy REAL,
  stop_id TEXT,
  route TEXT,
  toward TEXT,
  text TEXT,
  rider TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'accepted', 'rejected'))
);

CREATE INDEX IF NOT EXISTS reports_client ON reports (client_id, created_at);
CREATE INDEX IF NOT EXISTS reports_created ON reports (created_at);
