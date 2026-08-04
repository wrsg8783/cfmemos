import { json, error, now } from './utils.js';

async function commentToJson(env, row) {
  const owner = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(row.uid).first();
  return {
    id: row.id,
    memoId: row.memo_id,
    content: row.content,
    createdTs: row.created_ts,
    creator: owner
      ? { id: owner.id, nickname: owner.nickname, username: owner.username, avatarUrl: owner.avatar_url || '' }
      : { id: row.uid },
  };
}

export async function addComment(env, user, memoId, body) {
  const memo = await env.DB.prepare('SELECT * FROM memos WHERE id = ?').bind(memoId).first();
  if (!memo) return error('备忘录不存在。', 404);
  const content = (body.content || '').toString().trim();
  if (!content) return error('评论内容不能为空。', 400);
  const ts = now();
  const res = await env.DB.prepare('INSERT INTO comments (memo_id, uid, content, created_ts) VALUES (?,?,?,?)')
    .bind(memoId, user.id, content, ts)
    .run();
  const row = await env.DB.prepare('SELECT * FROM comments WHERE id = ?').bind(res.meta.last_row_id).first();
  return json(await commentToJson(env, row), 201);
}

export async function listComments(env, user, memoId) {
  const memo = await env.DB.prepare('SELECT * FROM memos WHERE id = ?').bind(memoId).first();
  if (!memo) return error('备忘录不存在。', 404);
  // public memo → anyone may view; private memo → only owner / admin
  if (memo.visibility !== 'PUBLIC' && (!user || (user.id !== memo.uid && user.role !== 'ADMIN'))) {
    return error('无权查看。', 403);
  }
  const { results } = await env.DB.prepare('SELECT * FROM comments WHERE memo_id = ? ORDER BY created_ts ASC').bind(memoId).all();
  const comments = [];
  for (const row of results) comments.push(await commentToJson(env, row));
  return json({ comments });
}

export async function deleteComment(env, user, commentId) {
  const row = await env.DB.prepare('SELECT * FROM comments WHERE id = ?').bind(commentId).first();
  if (!row) return error('评论不存在。', 404);
  if (row.uid !== user.id && user.role !== 'ADMIN') return error('无权操作。', 403);
  await env.DB.prepare('DELETE FROM comments WHERE id = ?').bind(commentId).run();
  return json({ message: 'ok' });
}
