import { hashPassword, genSalt, randToken, now } from './utils.js';

export const MOMO_AVATAR = 'https://jsd.oopss.top/uploads/2026/08110001.webp';

// Ensure the shared anonymous "momo" user exists and return it.
// All anonymous memos/comments attach to this single identity (nickname momo).
export async function getAnonymousUser(env) {
  let u = await env.DB.prepare("SELECT * FROM users WHERE username = ?").bind('momo').first();
  if (!u) {
    const salt = genSalt();
    const hash = await hashPassword(randToken(24), salt);
    await env.DB.prepare(
      "INSERT INTO users (username, nickname, password, salt, role, email, avatar_url, created_ts, updated_ts) VALUES (?,?,?,?,?,?,?,?,?)"
    )
      .bind('momo', 'momo', hash, salt, 'USER', '', MOMO_AVATAR, now(), now())
      .run();
    u = await env.DB.prepare("SELECT * FROM users WHERE username = ?").bind('momo').first();
  }
  return u;
}
