// Memos-compatible REST v1 API (https://api.memos.com / Github usememos)
import { json, error, now, extractTags } from './utils.js';
import { login, currentUser } from './auth.js';

const iso = (ts) => new Date((ts || now()) * 1000).toISOString();

function roleV1(role) {
  return role === 'ADMIN' || role === 'HOST' ? (role === 'HOST' ? 'HOST' : 'ADMIN') : 'USER';
}

export function userToV1(u) {
  return {
    name: `users/${u.id}`,
    displayName: u.nickname || u.username,
    email: u.email || '',
    role: roleV1(u.role),
    username: u.username,
    avatarUrl: u.avatar_url || '',
    createTime: iso(u.created_ts),
    updateTime: iso(u.updated_ts),
  };
}

export function memoToV1(m) {
  return {
    name: `memos/${m.id}`,
    uid: `users/${m.creator ? m.creator.id : ''}`,
    rowStatus: 'NORMAL',
    creator: `users/${m.creator ? m.creator.id : ''}`,
    createTime: iso(m.createdTs),
    updateTime: iso(m.updatedTs),
    displayTime: iso(m.createdTs),
    content: m.content,
    visibility: m.visibility === 'PUBLIC' ? 'PUBLIC' : 'PRIVATE',
    tags: m.tags || [],
    pinned: !!m.pinned,
    resources: [],
  };
}

async function getRowById(env, id) {
  return env.DB.prepare('SELECT * FROM memos WHERE id = ?').bind(id).first();
}

async function memoRowToV1(env, row) {
  const owner = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(row.uid).first();
  const tagMatches = row.content ? row.content.match(/#([^\s#]+)/g) : null;
  let tags = [];
  if (tagMatches && tagMatches.length) {
    const ph = tagMatches.map(() => '?').join(',');
    const t = await env.DB.prepare(`SELECT name FROM tags WHERE uid = ? AND name IN (${ph})`).bind(row.uid, ...tagMatches.map((x) => x.slice(1))).all();
    tags = t.results.map((r) => r.name);
  }
  return memoToV1({
    id: row.id,
    content: row.content,
    visibility: row.visibility,
    pinned: row.pinned,
    createdTs: row.created_ts,
    updatedTs: row.updated_ts,
    tags,
    creator: owner ? { id: owner.id, nickname: owner.nickname, username: owner.username, avatar_url: owner.avatar_url } : { id: row.uid },
  });
}

// Parse a Memos filter like: visibility == "PUBLIC" | creator == "users/1" | content == "x"
function parseFilter(filter) {
  const out = { visibility: null, creatorId: null, content: null };
  if (!filter) return out;
  const m = String(filter).match(/visibility\s*==\s*["']?([A-Za-z]+)/i);
  if (m) out.visibility = m[1].toUpperCase();
  const c = String(filter).match(/creator\s*==\s*["']?users\/(\d+)/i);
  if (c) out.creatorId = Number(c[1]);
  const k = String(filter).match(/content\s*==\s*["']([^"']+)/i);
  if (k) out.content = k[1];
  return out;
}

// ========== auth ==========
export async function v1Signin(env, body) {
  const r = await login(env, { username: body.username, password: body.password });
  if (r.status !== 200) return r;
  const data = await r.json();
  return json({ ...userToV1(data.user), token: data.token }, 200);
}

export async function v1Signup(env, body) {
  // Reuse our register (first user becomes admin; others are regular users)
  const { register } = await import('./auth.js');
  const r = await register(env, {
    username: body.username,
    password: body.password,
    nickname: body.nickname || body.displayName,
    email: body.email,
    code: body.code,
  });
  if (r.status !== 201) return r;
  const data = await r.json();
  return json({ ...userToV1(data.user), token: data.token }, 200);
}

export async function v1Session(env, request) {
  const user = await currentUser(env, request);
  if (!user) return error('Unauthorized.', 401);
  return json(userToV1(user));
}

// ========== users ==========
export async function v1GetUser(env, request, idArg) {
  const user = await currentUser(env, request);
  if (!user) return error('Unauthorized.', 401);
  let uid;
  if (idArg === 'self') uid = user.id;
  else if (/^\d+$/.test(idArg)) uid = Number(idArg);
  else {
    const m = String(idArg).match(/users\/(\d+)/);
    if (!m) return error('Invalid user id.', 400);
    uid = Number(m[1]);
  }
  if (uid !== user.id && user.role !== 'ADMIN') return error('Forbidden.', 403);
  const target = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(uid).first();
  if (!target) return error('User not found.', 404);
  return json(userToV1(target));
}

export async function v1UpdateUser(env, request, idArg, body) {
  const user = await currentUser(env, request);
  if (!user) return error('Unauthorized.', 401);
  const uid = idArg === 'self' ? user.id : Number(idArg);
  if (uid !== user.id && user.role !== 'ADMIN') return error('Forbidden.', 403);
  const nickname = (body.displayName ?? user.nickname).toString().slice(0, 64);
  const avatarUrl = (body.avatarUrl ?? user.avatar_url).toString().slice(0, 500);
  await env.DB.prepare('UPDATE users SET nickname = ?, avatar_url = ?, updated_ts = ? WHERE id = ?').bind(nickname, avatarUrl, now(), uid).run();
  const target = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(uid).first();
  return json(userToV1(target));
}

// ========== memos ==========
export async function v1ListMemos(env, request, url) {
  const sp = new URL(url).searchParams;
  const pageSize = Math.min(100, Math.max(1, parseInt(sp.get('pageSize') || '20', 10)));
  const page = Math.max(1, parseInt(sp.get('page') || sp.get('pageToken') || '1', 10));
  const offset = (page - 1) * pageSize;
  const f = parseFilter(sp.get('filter'));
  const user = await currentUser(env, request);
  // Public explore is open to everyone (no login); anything else needs a session/API key
  if (!user && f.visibility !== 'PUBLIC') return error('Unauthorized.', 401);

  const where = ['1=1'];
  const args = [];
  if (f.visibility) { where.push('visibility = ?'); args.push(f.visibility === 'PUBLIC' ? 'PUBLIC' : 'PRIVATE'); }
  if (f.creatorId) { where.push('uid = ?'); args.push(f.creatorId); }
  if (f.content) { where.push('content LIKE ?'); args.push('%' + f.content + '%'); }
  // default: own memos — unless the requester is an ADMIN (sees all) or it's a public explore
  if (!f.visibility && !f.creatorId && (!user || user.role !== 'ADMIN')) { where.push('uid = ?'); args.push(user.id); }
  const whereSql = ' WHERE ' + where.join(' AND ');

  const total = (await env.DB.prepare('SELECT COUNT(*) as c FROM memos' + whereSql).bind(...args).first()).c;
  const sql = 'SELECT * FROM memos' + whereSql + ' ORDER BY pinned DESC, created_ts DESC LIMIT ? OFFSET ?';
  const { results } = await env.DB.prepare(sql).bind(...args, pageSize, offset).all();
  const memos = [];
  for (const row of results) memos.push(await memoRowToV1(env, row));
  return json({ memos, nextPageToken: offset + results.length < total ? String(page + 1) : '', totalSize: total });
}

export async function v1CreateMemo(env, request, body) {
  const user = await currentUser(env, request);
  if (!user) return error('Unauthorized.', 401);
  const content = (body.content || '').toString();
  if (!content.trim()) return error('Memo content is required.', 400);
  const visibility = body.visibility === 'PUBLIC' ? 'PUBLIC' : 'PRIVATE';
  const ts = now();
  const res = await env.DB.prepare('INSERT INTO memos (uid, content, visibility, pinned, created_ts, updated_ts) VALUES (?,?,?,0,?,?)').bind(user.id, content, visibility, ts, ts).run();
  const id = res.meta.last_row_id;
  // persist tags
  const tags = extractTags(content);
  for (const t of tags) await env.DB.prepare('INSERT OR IGNORE INTO tags (uid, name, created_ts) VALUES (?,?,?)').bind(user.id, t, ts).run();
  const row = await getRowById(env, id);
  return json(await memoRowToV1(env, row), 200);
}

export async function v1GetMemo(env, request, idArg) {
  const user = await currentUser(env, request);
  if (!user) return error('Unauthorized.', 401);
  const id = Number(String(idArg).replace(/^memos\//, ''));
  const row = await getRowById(env, id);
  if (!row) return error('Memo not found.', 404);
  if (row.uid !== user.id && user.role !== 'ADMIN' && row.visibility !== 'PUBLIC') return error('Forbidden.', 403);
  return json(await memoRowToV1(env, row));
}

export async function v1UpdateMemo(env, request, idArg, body) {
  const user = await currentUser(env, request);
  if (!user) return error('Unauthorized.', 401);
  const id = Number(String(idArg).replace(/^memos\//, ''));
  const row = await getRowById(env, id);
  if (!row) return error('Memo not found.', 404);
  if (row.uid !== user.id && user.role !== 'ADMIN') return error('Forbidden.', 403);
  const content = body.content !== undefined ? body.content.toString() : row.content;
  const visibility = body.visibility !== undefined ? (body.visibility === 'PUBLIC' ? 'PUBLIC' : 'PRIVATE') : row.visibility;
  await env.DB.prepare('UPDATE memos SET content = ?, visibility = ?, updated_ts = ? WHERE id = ?').bind(content, visibility, now(), id).run();
  await env.DB.prepare('DELETE FROM tags WHERE uid = ?').bind(user.id).run();
  for (const t of extractTags(content)) await env.DB.prepare('INSERT OR IGNORE INTO tags (uid, name, created_ts) VALUES (?,?,?)').bind(user.id, t, now()).run();
  return json(await memoRowToV1(env, await getRowById(env, id)));
}

export async function v1DeleteMemo(env, request, idArg) {
  const user = await currentUser(env, request);
  if (!user) return error('Unauthorized.', 401);
  const id = Number(String(idArg).replace(/^memos\//, ''));
  const row = await getRowById(env, id);
  if (!row) return error('Memo not found.', 404);
  if (row.uid !== user.id && user.role !== 'ADMIN') return error('Forbidden.', 403);
  await env.DB.prepare('DELETE FROM memos WHERE id = ?').bind(id).run();
  return json({});
}

export async function v1PinMemo(env, request, idArg, action) {
  const user = await currentUser(env, request);
  if (!user) return error('Unauthorized.', 401);
  const id = Number(String(idArg).replace(/^memos\//, ''));
  const row = await getRowById(env, id);
  if (!row) return error('Memo not found.', 404);
  if (row.uid !== user.id && user.role !== 'ADMIN') return error('Forbidden.', 403);
  const pinned = action === 'pin' ? 1 : 0;
  await env.DB.prepare('UPDATE memos SET pinned = ?, updated_ts = ? WHERE id = ?').bind(pinned, now(), id).run();
  return json(await memoRowToV1(env, await getRowById(env, id)));
}

// ========== tags / workspace ==========
export async function v1Tags(env, request) {
  const user = await currentUser(env, request);
  if (!user) return error('Unauthorized.', 401);
  const { results } = await env.DB.prepare('SELECT name FROM tags WHERE uid = ? ORDER BY name').bind(user.id).all();
  return json({ tags: results.map((r) => r.name) });
}

export async function v1Workspace(env) {
  return json({ name: 'memos-store', mode: 'dev', version: '0.22.0' });
}

export async function v1Logout(env, request) {
  const { logout } = await import('./auth.js');
  return logout(env, request);
}

// ========== instance ==========
export async function v1InstanceProfile(env, request) {
  const { results } = await env.DB.prepare('SELECT * FROM users ORDER BY id LIMIT 1').all();
  const admin = results[0] ? userToV1(results[0]) : null;
  const url = new URL(request.url);
  return json({
    version: '0.22.0',
    demo: false,
    instanceUrl: url.origin,
    admin,
    commit: '',
    needsSetup: results.length === 0,
  });
}

export async function v1InstanceStats(env, request) {
  const user = await currentUser(env, request);
  if (!user) return error('Unauthorized.', 401);
  if (user.role !== 'ADMIN') return error('Forbidden.', 403);
  return json({
    database: { driver: 'sqlite', sizeBytes: -1 },
    localStorageBytes: -1,
    generatedTime: new Date(now() * 1000).toISOString(),
  });
}

function minimalGeneralSetting() {
  return {
    name: 'instance/settings/general',
    generalSetting: {
      disallowUserRegistration: false,
      disallowPasswordAuth: false,
      additionalScript: '',
      additionalStyle: '',
      customProfile: { title: 'Memos', logoUrl: '' },
      weekStartDayOffset: 0,
    },
  };
}

export async function v1BatchGetInstanceSettings(env, request) {
  const user = await currentUser(env, request);
  if (!user) return error('Unauthorized.', 401);
  return json({ settings: [minimalGeneralSetting()] });
}

export async function v1GetInstanceSetting(env, request, name) {
  const user = await currentUser(env, request);
  if (!user) return error('Unauthorized.', 401);
  if (/general/i.test(name)) return json(minimalGeneralSetting());
  return error('Not found.', 404);
}

// ========== auth / users ==========
export async function v1AuthMe(env, request) {
  const user = await currentUser(env, request);
  if (!user) return error('Unauthorized.', 401);
  return json(userToV1(user));
}

export async function v1ListUsers(env, request) {
  const user = await currentUser(env, request);
  if (!user) return error('Unauthorized.', 401);
  const { results } = await env.DB.prepare('SELECT * FROM users ORDER BY id').all();
  return json({ users: results.map(userToV1), nextPageToken: '' });
}

// ========== comments ==========
async function v1CommentToJson(env, row) {
  const owner = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(row.uid).first();
  return {
    name: `memos/${row.memo_id}/comments/${row.id}`,
    creator: `users/${row.uid}`,
    content: row.content,
    createTime: iso(row.created_ts),
    updateTime: iso(row.created_ts),
    creatorUser: owner ? userToV1(owner) : null,
  };
}

export async function v1ListMemoComments(env, request, idArg) {
  const id = Number(String(idArg).replace('memos/', ''));
  const user = await currentUser(env, request);
  const memo = await env.DB.prepare('SELECT * FROM memos WHERE id = ?').bind(id).first();
  if (!memo) return error('Memo not found.', 404);
  if (memo.visibility !== 'PUBLIC' && (!user || (user.id !== memo.uid && user.role !== 'ADMIN'))) return error('Forbidden.', 403);
  const { results } = await env.DB.prepare('SELECT * FROM comments WHERE memo_id = ? ORDER BY created_ts ASC').bind(id).all();
  const comments = [];
  for (const row of results) comments.push(await v1CommentToJson(env, row));
  return json({ comments });
}

export async function v1CreateMemoComment(env, request, idArg, body) {
  const id = Number(String(idArg).replace('memos/', ''));
  const user = await currentUser(env, request);
  if (!user) return error('Unauthorized.', 401);
  const memo = await env.DB.prepare('SELECT * FROM memos WHERE id = ?').bind(id).first();
  if (!memo) return error('Memo not found.', 404);
  const content = (body.content || '').toString().trim();
  if (!content) return error('Comment content is required.', 400);
  const ts = now();
  const res = await env.DB.prepare('INSERT INTO comments (memo_id, uid, content, created_ts) VALUES (?,?,?,?)').bind(id, user.id, content, ts).run();
  const row = await env.DB.prepare('SELECT * FROM comments WHERE id = ?').bind(res.meta.last_row_id).first();
  return json(await v1CommentToJson(env, row), 200);
}
