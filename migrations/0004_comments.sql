-- Comments on memos
CREATE TABLE IF NOT EXISTS comments (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  memo_id    INTEGER NOT NULL,
  uid        INTEGER NOT NULL,
  content    TEXT NOT NULL,
  created_ts INTEGER NOT NULL DEFAULT (unixepoch()),
  FOREIGN KEY (memo_id) REFERENCES memos(id),
  FOREIGN KEY (uid) REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_comments_memo ON comments(memo_id, created_ts);
