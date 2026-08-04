-- Email verification + admin

-- Add email column to users (idempotent-safe; D1 runs migrations once)
ALTER TABLE users ADD COLUMN email TEXT NOT NULL DEFAULT '';

-- Verification codes for email registration / password reset
CREATE TABLE IF NOT EXISTS verifications (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  email      TEXT NOT NULL,
  purpose    TEXT NOT NULL,            -- 'register' | 'reset'
  code       TEXT NOT NULL,
  expires_ts INTEGER NOT NULL,
  used       INTEGER NOT NULL DEFAULT 0,
  created_ts INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_verif_email_purpose ON verifications(email, purpose);
