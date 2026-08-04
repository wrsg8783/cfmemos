-- Memos clone schema

CREATE TABLE IF NOT EXISTS users (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  username    TEXT NOT NULL UNIQUE,
  nickname    TEXT NOT NULL DEFAULT '',
  password    TEXT NOT NULL,          -- PBKDF2 hash
  salt        TEXT NOT NULL,          -- per-user salt
  role        TEXT NOT NULL DEFAULT 'USER',
  avatar_url  TEXT NOT NULL DEFAULT '',
  created_ts  INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_ts  INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE IF NOT EXISTS memos (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  uid         INTEGER NOT NULL,               -- owning user id
  content     TEXT NOT NULL DEFAULT '',
  visibility  TEXT NOT NULL DEFAULT 'PRIVATE',-- PRIVATE | PUBLIC
  pinned      INTEGER NOT NULL DEFAULT 0,     -- 0/1
  created_ts  INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_ts  INTEGER NOT NULL DEFAULT (unixepoch()),
  FOREIGN KEY (uid) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_memos_uid ON memos(uid, created_ts DESC);
CREATE INDEX IF NOT EXISTS idx_memos_pinned ON memos(pinned);

-- Stores extra string tags parsed from memo content
CREATE TABLE IF NOT EXISTS tags (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  uid         INTEGER NOT NULL,
  name        TEXT NOT NULL,
  created_ts  INTEGER NOT NULL DEFAULT (unixepoch()),
  UNIQUE (uid, name),
  FOREIGN KEY (uid) REFERENCES users(id)
);
