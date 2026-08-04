-- Memos-compatible per-user API key
ALTER TABLE users ADD COLUMN api_key TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS idx_users_api_key ON users(api_key);
