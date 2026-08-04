import { json, error, hashPassword, genSalt, randToken, now, publicUser } from './utils.js';

const SESSION_TTL = 60 * 60 * 24 * 30; // 30 days
const SESSION_COOKIE = 'memo_token';

function sessionKey(token) { return `session_${token}`; }
function cookieHeader(token, ttl) { return `${SESSION_COOKIE}=${token}; Path=/; Max-Age=${ttl}; HttpOnly; SameSite=Lax`; }
function authResponse(payload, status) {
  return json({ ...payload }, status, { 'Set-Cookie': cookieHeader(payload.token, SESSION_TTL) });
}

async function createSession(env, userId) {
  const token = randToken(32);
  const payload = { uid: userId, expires: now() + SESSION_TTL };
  await env.SESSIONS.put(sessionKey(token), JSON.stringify(payload), { expirationTtl: SESSION_TTL });
  return token;
}

function tokenFromRequest(request) {
  const auth = request.headers.get('Authorization') || '';
  let token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!token) {
    const cookie = request.headers.get('Cookie') || '';
    const pair = cookie.split(';').map((s) => s.trim()).find((c) => c.startsWith(SESSION_COOKIE + '='));
    if (pair) token = pair.slice((SESSION_COOKIE + '=').length);
  }
  return token;
}

export async function currentUser(env, request) {
  const token = tokenFromRequest(request);
  if (!token) return null;
  const raw = await env.SESSIONS.get(sessionKey(token));
  if (raw) {
    const payload = JSON.parse(raw);
    if (payload.expires && payload.expires >= now()) {
      return (await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(payload.uid).first()) || null;
    }
  }
  // Memos-compatible API key
  return (await env.DB.prepare('SELECT * FROM users WHERE api_key = ?').bind(token).first()) || null;
}

function userCount(env) { return env.DB.prepare('SELECT COUNT(*) as c FROM users').first(); }

// ---------- registration ----------
// The FIRST registered user becomes the ADMIN; everyone else is a regular USER.
export async function register(env, body) {
  const username = (body.username || '').trim();
  const password = body.password || '';
  const nickname = (body.nickname || '').trim() || username;

  if (!/^[a-zA-Z0-9_.-]{2,32}$/.test(username)) return error('用户名需为2-32位（字母、数字、_ . -）。');
  if (password.length < 6) return error('密码至少需要6位。');

  const existing = await env.DB.prepare('SELECT id FROM users WHERE username = ?').bind(username).first();
  if (existing) return error('用户名已存在。', 409);

  const isFirstUser = (await userCount(env)).c === 0;
  const email = isFirstUser ? (env.ADMIN_EMAIL || 'bcihal@qq.com') : ((body.email || '').trim());
  const salt = genSalt();
  const passwordHash = await hashPassword(password, salt);
  const ts = now();
  const role = isFirstUser ? 'ADMIN' : 'USER';

  const res = await env.DB.prepare(
    'INSERT INTO users (username, nickname, password, salt, role, email, created_ts, updated_ts) VALUES (?,?,?,?,?,?,?,?)'
  ).bind(username, nickname, passwordHash, salt, role, email, ts, ts).run();

  const userId = res.meta.last_row_id;
  const user = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(userId).first();
  const token = await createSession(env, userId);
  return authResponse({ token, user: publicUser(user), isAdmin: role === 'ADMIN' }, 201);
}

// ---------- login ----------
export async function login(env, body) {
  const username = (body.username || '').trim();
  const password = body.password || '';
  if (!username || !password) return error('请输入用户名和密码。');

  const user = await env.DB.prepare('SELECT * FROM users WHERE username = ?').bind(username).first();
  if (!user) return error('用户名或密码错误。', 401);
  const hash = await hashPassword(password, user.salt);
  if (hash !== user.password) return error('用户名或密码错误。', 401);

  const token = await createSession(env, user.id);
  return authResponse({ token, user: publicUser(user), isAdmin: user.role === 'ADMIN' });
}

// ---------- logout ----------
export async function logout(env, request) {
  const token = tokenFromRequest(request);
  if (token) await env.SESSIONS.delete(sessionKey(token));
  return json({ message: 'ok' }, 200, { 'Set-Cookie': cookieHeader('', 0) });
}

// ---------- me ----------
export async function me(user) {
  return json({ user: publicUser(user), isAdmin: user.role === 'ADMIN' });
}

// ---------- update profile ----------
export async function updateProfile(env, user, body) {
  const nickname = (body.nickname ?? user.nickname).toString().slice(0, 64);
  const avatarUrl = (body.avatarUrl ?? user.avatar_url).toString().slice(0, 500);
  await env.DB.prepare('UPDATE users SET nickname = ?, avatar_url = ?, updated_ts = ? WHERE id = ?')
    .bind(nickname, avatarUrl, now(), user.id).run();
  const updated = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(user.id).first();
  return json({ user: publicUser(updated), isAdmin: updated.role === 'ADMIN' });
}

// ---------- API key (Memos-compatible) ----------
export async function getApiKey(env, user) {
  const row = await env.DB.prepare('SELECT api_key FROM users WHERE id = ?').bind(user.id).first();
  return json({ apiKey: (row && row.api_key) || '' });
}

export async function generateApiKey(env, user) {
  const apiKey = randToken(24);
  await env.DB.prepare('UPDATE users SET api_key = ? WHERE id = ?').bind(apiKey, user.id).run();
  return json({ apiKey });
}
