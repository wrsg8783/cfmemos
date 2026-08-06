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
  const comment = await commentToJson(env, row);

  // @qwen: ask the AI assistant and post its reply as a public comment
  if (/^@qwen\b/i.test(content)) {
    const reply = await qwenReply(env, memo, memoId, comment);
    if (reply) comment.reply = reply;
  }

  return json(comment, 201);
}


async function qwenReply(env, memo, memoId, userComment) {
  const { askQwen } = await import('./ai.js');
  const { results } = await env.DB.prepare('SELECT * FROM comments WHERE memo_id = ? ORDER BY created_ts ASC, id ASC').bind(memoId).all();
  const parts = ['这是一条 Memos 说说：', memo.content, '', '评论列表：'];
  for (const c of results) {
    const owner = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(c.uid).first();
    const name = (owner && (owner.nickname || owner.username)) || '用户';
    parts.push(name + ': ' + c.content);
  }
  parts.push('', '请以你的身份(@qwen)用中文简短(2-4句)友好地回复最后这条评论，直接输出回复内容，不要加前缀。');
  const prompt = parts.join('\n');
  const text = await askQwen(env, [{ role: 'user', content: prompt }]);
  if (!text) return null;
  const qwenUser = await env.DB.prepare("SELECT * FROM users WHERE username = 'qwen'").first();
  if (!qwenUser) return null;
  const rts = now();
  const rres = await env.DB.prepare('INSERT INTO comments (memo_id, uid, content, created_ts) VALUES (?,?,?,?)')
    .bind(memoId, qwenUser.id, text, rts)
    .run();
  const rrow = await env.DB.prepare('SELECT * FROM comments WHERE id = ?').bind(rres.meta.last_row_id).first();
  return commentToJson(env, rrow);
}

export async function listComments(env, user, memoId) {
  const memo = await env.DB.prepare('SELECT * FROM memos WHERE id = ?').bind(memoId).first();
  if (!memo) return error('备忘录不存在。', 404);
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
