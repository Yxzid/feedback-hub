CREATE TABLE IF NOT EXISTS feedback (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source TEXT,
  text TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now')),
  themes TEXT,
  sentiment TEXT,
  urgency INTEGER,
  value_score INTEGER,
  summary TEXT
);