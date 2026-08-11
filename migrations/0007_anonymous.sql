-- Shared anonymous identity "momo" (nickname momo, fixed avatar).
-- Cannot log in (password is a random unguessable value).
INSERT OR IGNORE INTO users (username, nickname, password, salt, role, email, avatar_url, created_ts, updated_ts)
VALUES ('momo', 'momo', 'momo-anonymous-no-login', 'momo-no-login-salt', 'USER', '', 'https://jsd.oopss.top/uploads/2026/08110001.webp', unixepoch(), unixepoch());
