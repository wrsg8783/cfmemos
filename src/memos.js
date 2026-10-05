import { json, error, now, extractTags } from './utils.js';
import { resolveIpLocation, parseDevice } from './geo.js';

// Render a memo row + owner
async function rowToMemo(env, row) {
  if (!row) return null;
  const owner = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(row.uid).first();
  const tagMatches = row.content ? row.content.match(/#([^\s#]+)/g) : null;
  let tags = [];
  if (tagMatches && tagMatches.length) {
    const placeholders = tagMatches.map(() => '?').join(',');
    const t = await env.DB.prepare(
      `SELECT name FROM tags WHERE uid = ? AND name IN (${placeholders})`
    )
      .bind(row.uid, ...tagMatches.map((m) => m.slice(1)))
      .all();
    tags = t.results.map((r) => r.name);
  }
  return {
    id: row.id,
    content: row.content,
    visibility: row.visibility,
    pinned: !!row.pinned,
    createdTs: row.created_ts,
    updatedTs: row.updated_ts,
    ipLocation: row.ip_location || '',
    device: row.device || '',
    tags,
    creator: owner
      ? { id: owner.id, nickname: owner.nickname, username: owner.username, avatarUrl: owner.avatar_url || '' }
      : { id: row.uid },
  };
}

async function syncTags(env, uid, content) {
  const tags = extractTags(content);
  await env.DB.prepare('DELETE FROM tags WHERE uid = ?').bind(uid).run();
  for (const name of tags) {
    await env.DB.prepare('INSERT OR IGNORE INTO tags (uid, name, created_ts) VALUES (?,?,?)')
      .bind(uid, name, now())
      .run();
  }
}

// ---------- get one ----------
export async function getMemo(env, user, id, origin) {
  const row = await env.DB.prepare('SELECT * FROM memos WHERE id = ?').bind(id).first();
  if (!row) return error('备忘录不存在。', 404);
  if (row.visibility !== 'PUBLIC' && (!user || (user.id !== row.uid && user.role !== 'ADMIN'))) return error('无权查看。', 403);
  const memo = await rowToMemo(env, row);
  return json({ ...memo, link: origin + '/m/' + memo.id });
}

// ---------- create ----------
export async function createMemo(env, user, body, origin = "", request = null) {
  const content = (body.content || '').toString();
  if (!content.trim()) return error('内容不能为空。');
  const visibility = body.visibility === 'PUBLIC' ? 'PUBLIC' : 'PRIVATE';
  const ts = now();

  // IP location + device metadata for the UI (the raw IP is never exposed in the API)
  let ip = '', ipLocation = '', device = '';
  if (request) {
    ip = request.headers.get('CF-Connecting-IP') || request.headers.get('x-forwarded-for') || '';
    const ua = request.headers.get('User-Agent') || '';
    device = ua ? parseDevice(ua) : '';
    if (ip) ipLocation = await resolveIpLocation(env, ip);
  }

  const res = await env.DB.prepare(
    'INSERT INTO memos (uid, content, visibility, pinned, ip, ip_location, device, created_ts, updated_ts) VALUES (?,?,?,0,?,?,?,?,?)'
  )
    .bind(user.id, content, visibility, ip, ipLocation, device, ts, ts)
    .run();

  const id = res.meta.last_row_id;
  // Skip tag sync for anonymous (shared "momo") uid so one anonymous memo's tags
  // don't wipe another's.
  if (!body.anonymous) await syncTags(env, user.id, content);
  const memo = await rowToMemo(env, await env.DB.prepare('SELECT * FROM memos WHERE id = ?').bind(id).first());

  return json({ ...memo, link: origin + "/m/" + memo.id }, 201);
}

// ---------- list ----------
export async function listMemos(env, user, url) {
  const search = new URL(url).searchParams;
  const page = Math.max(1, parseInt(search.get('page') || '1', 10));
  const size = Math.min(100, Math.max(1, parseInt(search.get('size') || '20', 10)));
  const offset = (page - 1) * size;
  const tag = (search.get('tag') || '').trim();
  const keyword = (search.get('keyword') || '').trim();
  const showPublic = search.get('scope') === 'PUBLIC';
  const scopeAll = search.get('scope') === 'ALL';

  const where = ['1=1'];
  const args = [];

  if (scopeAll) {
    // Admins may query every memo on the site (including private ones)
    if (!user || user.role !== 'ADMIN') return error('无权操作。', 403);
  } else if (showPublic) {
    where.push('visibility = ?');
    args.push('PUBLIC');
  } else {
    where.push('uid = ?');
    args.push(user.id);
  }
  if (tag) {
    where.push('content LIKE ?');
    args.push('%#' + tag + '%');
  }
  if (keyword) {
    where.push('content LIKE ?');
    args.push('%' + keyword + '%');
  }

  const whereSql = ' WHERE ' + where.join(' AND ');
  const countRow = await env.DB.prepare('SELECT COUNT(*) as c FROM memos' + whereSql).bind(...args).first();

  const sql = 'SELECT * FROM memos' + whereSql + ' ORDER BY pinned DESC, created_ts DESC LIMIT ? OFFSET ?';
  const fullArgs = [...args, size, offset];
  const { results } = await env.DB.prepare(sql).bind(...fullArgs).all();

  const memos = [];
  for (const row of results) {
    memos.push(await rowToMemo(env, row));
  }

  return json({ memos: memos.map((m) => ({ ...m, link: url.origin + "/m/" + m.id })), total: countRow.c, page, size, hasMore: offset + results.length < countRow.c });
}

// ---------- update ----------
export async function updateMemo(env, user, id, body, origin = "") {
  const row = await env.DB.prepare('SELECT * FROM memos WHERE id = ?').bind(id).first();
  if (!row) return error('备忘录不存在。', 404);
  if (row.uid !== user.id) return error('无权操作。', 403);

  const content = body.content !== undefined ? body.content.toString() : row.content;
  const visibility = body.visibility !== undefined ? (body.visibility === 'PUBLIC' ? 'PUBLIC' : 'PRIVATE') : row.visibility;

  await env.DB.prepare('UPDATE memos SET content = ?, visibility = ?, updated_ts = ? WHERE id = ?')
    .bind(content, visibility, now(), id)
    .run();
  await syncTags(env, user.id, content);

  const memo = await rowToMemo(env, await env.DB.prepare('SELECT * FROM memos WHERE id = ?').bind(id).first());
  return json(memo);
}

// ---------- delete ----------
export async function deleteMemo(env, user, id) {
  const row = await env.DB.prepare('SELECT * FROM memos WHERE id = ?').bind(id).first();
  if (!row) return error('备忘录不存在。', 404);
  if (row.uid !== user.id) return error('无权操作。', 403);
  // comments.memo_id 有外键指向 memos(id)，但建表时没写 ON DELETE CASCADE，
  // 而 D1 默认开启外键约束（PRAGMA foreign_keys = 1）。不先清评论，
  // 删除「有评论的说说」会直接报 FOREIGN KEY constraint failed，
  // 上层只能看到一句「服务器内部错误」。
  await env.DB.prepare('DELETE FROM comments WHERE memo_id = ?').bind(id).run();
  await env.DB.prepare('DELETE FROM memos WHERE id = ?').bind(id).run();
  await syncTags(env, user.id, '');
  return json({ message: 'ok' });
}

// ---------- pin toggle ----------
export async function togglePin(env, user, id) {
  const row = await env.DB.prepare('SELECT * FROM memos WHERE id = ?').bind(id).first();
  if (!row) return error('备忘录不存在。', 404);
  if (row.uid !== user.id) return error('无权操作。', 403);
  const pinned = row.pinned ? 0 : 1;
  await env.DB.prepare('UPDATE memos SET pinned = ?, updated_ts = ? WHERE id = ?')
    .bind(pinned, now(), id)
    .run();
  return json({ pinned: !!pinned });
}

// ---------- stats ----------
export async function stats(env, user) {
  const total = await env.DB.prepare('SELECT COUNT(*) as c FROM memos WHERE uid = ?').bind(user.id).first();
  const pinned = await env.DB.prepare('SELECT COUNT(*) as c FROM memos WHERE uid = ? AND pinned = 1').bind(user.id).first();
  return json({ total: total.c, pinned: pinned.c });
}
