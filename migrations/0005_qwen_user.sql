-- The @qwen AI assistant represented as a user (dark-blue avatar)
INSERT OR IGNORE INTO users (username, nickname, password, salt, role, email, avatar_url, created_ts, updated_ts)
VALUES (
  'qwen',
  'Qwen',
  '70376d64f792bc952b1d4b6839b37def1577eb0ed1db6c166e4a6d852aeaa19c',
  'ecaa945c72c9fce8ef7d6fcac6bc5862',
  'USER',
  '',
  'https://jsd.oopss.top/twikoo/08050002.svg',
  unixepoch(),
  unixepoch()
);
