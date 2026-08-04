// Shared helpers
export const json = (data, status = 200, extraHeaders = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...extraHeaders },
  });

export const error = (message, status = 400, extra = {}) =>
  json({ error: message, ...extra }, status);

// Base64url helpers
const b64url = (bytes) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export const randToken = (bytes = 32) => {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return b64url(buf);
};

// PBKDF2 password hashing (async, Web Crypto)
export async function hashPassword(password, salt) {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: enc.encode(salt), iterations: 100000, hash: 'SHA-256' },
    keyMaterial,
    256
  );
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export const genSalt = () => randToken(16);

export const now = () => Math.floor(Date.now() / 1000);

// parse : json body safely
export async function readJson(request) {
  try {
    return await request.json();
  } catch {
    return {};
  }
}

export const publicUser = (u) => ({
  id: u.id,
  username: u.username,
  nickname: u.nickname,
  email: u.email || '',
  role: u.role,
  avatarUrl: u.avatar_url || '',
  createdTs: u.created_ts,
});

// Parse memos-style tags (#tag, ##tag) out of content preserving their text
export function extractTags(content) {
  const set = new Set();
  const re = /(^|\s)#([^\s#]+)/g;
  let m;
  while ((m = re.exec(content))) {
    set.add(m[2]);
  }
  return [...set];
}
