CREATE TABLE IF NOT EXISTS comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  page TEXT NOT NULL,
  selector TEXT,
  tag TEXT,
  el_text TEXT,
  section TEXT,
  rel_x REAL,
  rel_y REAL,
  viewport_w INTEGER,
  device TEXT,
  author TEXT,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS comments_page ON comments(page, deleted);
