-- IP location + device metadata on memos
ALTER TABLE memos ADD COLUMN ip TEXT NOT NULL DEFAULT '';
ALTER TABLE memos ADD COLUMN ip_location TEXT NOT NULL DEFAULT '';
ALTER TABLE memos ADD COLUMN device TEXT NOT NULL DEFAULT '';
