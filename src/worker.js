import { json, error, readJson } from './utils.js';
import {
  register, login, logout, me, updateProfile, currentUser,
  getApiKey, generateApiKey,
} from './auth.js';
import { createMemo, listMemos, getMemo, updateMemo, deleteMemo, togglePin, stats } from './memos.js';
import { addComment, listComments, deleteComment } from './comments.js';
import { uploadImage } from './upload.js';
import { getAnonymousUser } from './anonymous.js';
import * as v1 from './memosV1.js';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method;

    // ---------------- API routes ----------------
    if (path.startsWith('/api/')) {
      try {
        // Memos v1 compatible API
        if (path.startsWith('/api/v1/')) {
          return await v1Route(request, env, url, path, method);
        }
        return await apiRoute(request, env, url, path, method);
      } catch (e) {
        console.error('API error:', e);
        return error('服务器内部错误。', 500);
      }
    }

    // ---------------- Static assets ----------------
    const res = await env.ASSETS.fetch(request);
    return withAssetCache(res, path);
  },
};

// Cache policy: HTML revalidates (so new versions are picked up immediately),
// while versioned/fingerprinted static assets are cached long & immutable.
function withAssetCache(res, path) {
  try {
    const h = new Headers(res.headers);
    if (path === '/' || path.endsWith('/') || path.endsWith('.html')) {
      h.set('Cache-Control', 'public, max-age=0, must-revalidate');
    } else if (/\.(js|css|mjs|svg|png|jpe?g|webp|gif|ico|avif|bmp|woff2?|ttf|otf)$/i.test(path)) {
      // Assets are versioned via ?v= in the URL, so cache aggressively.
      h.set('Cache-Control', 'public, max-age=31536000, immutable');
    }
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
  } catch (e) {
    return res;
  }
}

// ---- existing (plain) API ----
async function apiRoute(request, env, url, path, method) {
  // ---- auth ----
  if (path === '/api/auth/register' && method === 'POST') return register(env, await readJson(request));
  if (path === '/api/auth/login' && method === 'POST') return login(env, await readJson(request));
  if (path === '/api/auth/logout' && method === 'POST') return logout(env, request);

  // ---- public: anyone (including logged-out users) may browse public memos ----
  if (path === '/api/memos' && method === 'GET' && url.searchParams.get('scope') === 'PUBLIC') {
    return listMemos(env, null, url);
  }

  // ---- public: single memo detail + comments (visible for public memos) ----
  {
    const mm = path.match(/^\/api\/memo\/(\d+)$/);
    if (mm && method === 'GET') {
      const u = await currentUser(env, request);
      return getMemo(env, u, mm[1], url.origin);
    }
    const cm = path.match(/^\/api\/memo\/(\d+)\/comments$/);
    if (cm && method === 'GET') {
      const u = await currentUser(env, request);
      return listComments(env, u, cm[1]);
    }
  }

  // ---- upload (no auth required — matches the upstream image service spec) ----
  if (path === '/api/upload' && method === 'POST') return uploadImage(request, env);

  // ---- anonymous posting (no login needed) ----
  const isAnon = (b) => b && (b.anonymous === true || b.anonymous === 'true' || b.anonymous === 1);
  let anonMemoBody = null, anonCommentBody = null;
  if (path === '/api/memos' && method === 'POST') {
    const body = await readJson(request);
    if (isAnon(body)) {
      const momo = await getAnonymousUser(env);
      return createMemo(env, momo, { ...body, visibility: 'PUBLIC', anonymous: true }, url.origin, request);
    }
    anonMemoBody = body; // reuse for the authenticated path below
  }
  const cmAnon = path.match(/^\/api\/memo\/(\d+)\/comments$/);
  if (cmAnon && method === 'POST') {
    const body = await readJson(request);
    if (isAnon(body)) {
      const momo = await getAnonymousUser(env);
      return addComment(env, momo, cmAnon[1], body);
    }
    anonCommentBody = body; // reuse for the authenticated path below
  }

  // ---- everything below requires a valid session (session token or API key) ----
  const user = await currentUser(env, request);
  if (!user) return error('请先登录。', 401);

  if (path === '/api/auth/me' && method === 'GET') return me(user);
  if (path === '/api/auth/me' && method === 'PATCH') return updateProfile(env, user, await readJson(request));
  if (path === '/api/auth/apikey' && method === 'GET') return getApiKey(env, user);
  if (path === '/api/auth/apikey' && method === 'POST') return generateApiKey(env, user);

  // ---- memos ----
  if (path === '/api/memos' && method === 'GET') return listMemos(env, user, url);
  if (path === '/api/memos' && method === 'POST') return createMemo(env, user, anonMemoBody || await readJson(request), url.origin, request);
  if (path === '/api/stats' && method === 'GET') return stats(env, user);

  const memoMatch = path.match(/^\/api\/memo\/(\d+)$/);
  if (memoMatch) {
    const id = memoMatch[1];
    if (method === 'PATCH') return updateMemo(env, user, id, await readJson(request), url.origin);
    if (method === 'DELETE') return deleteMemo(env, user, id);
  }
  const pinMatch = path.match(/^\/api\/memo\/(\d+)\/pin$/);

  // comments
  const cm2 = path.match(/^\/api\/memo\/(\d+)\/comments$/);
  if (cm2 && method === 'POST') return addComment(env, user, cm2[1], anonCommentBody || await readJson(request));
  const cd = path.match(/^\/api\/comment\/(\d+)$/);
  if (cd && method === 'DELETE') return deleteComment(env, user, cd[1]);
  if (pinMatch && method === 'POST') return togglePin(env, user, pinMatch[1]);

  return error('接口不存在。', 404);
}

// ---- Memos v1 compatible API ----
async function v1Route(request, env, url, path, method) {
  const p = path.replace(/^\/api\/v1/, '');
  let m;

  // auth
  if (p === '/auth/signin' && method === 'POST') return v1.v1Signin(env, await readJson(request));
  if (p === '/auth/signup' && method === 'POST') return v1.v1Signup(env, await readJson(request));
  if (p === '/auth/session' && method === 'GET') return v1.v1Session(env, request);
  if (p === '/auth/me' && method === 'GET') return v1.v1AuthMe(env, request);
  if (p === '/auth/logout' || p === '/auth/signout') return v1.v1Logout(env, request);

  // instance
  if (p === '/instance/profile' && method === 'GET') return v1.v1InstanceProfile(env, request);
  if (p === '/instance/stats' && method === 'GET') return v1.v1InstanceStats(env, request);
  if (p === '/instance/settings:batchGet' && method === 'POST') return v1.v1BatchGetInstanceSettings(env, request);
  m = p.match(/^\/instance\/settings\/([a-zA-Z]+)$/);
  if (m && method === 'GET') return v1.v1GetInstanceSetting(env, request, m[1]);

  // users
  if (p === '/users' && method === 'GET') return v1.v1ListUsers(env, request);
  m = p.match(/^\/users\/(self|\d+)$/);
  if (m) {
    if (method === 'GET') return v1.v1GetUser(env, request, m[1]);
    if (method === 'PATCH') return v1.v1UpdateUser(env, request, m[1], await readJson(request));
  }
  m = p.match(/^\/users\/(self|\d+)\/memos$/);
  if (m && method === 'GET') return v1.v1ListMemos(env, request, url);

  // memos
  if (p === '/memos' && method === 'POST') return v1.v1CreateMemo(env, request, await readJson(request));
  if (p === '/memos' && method === 'GET') return v1.v1ListMemos(env, request, url);
  m = p.match(/^\/memos\/(\d+|memos\/\d+)$/);
  if (m) {
    if (method === 'GET') return v1.v1GetMemo(env, request, m[1]);
    if (method === 'PATCH') return v1.v1UpdateMemo(env, request, m[1], await readJson(request));
    if (method === 'DELETE') return v1.v1DeleteMemo(env, request, m[1]);
  }
  m = p.match(/^\/memos\/(\d+|memos\/\d+)\/comments$/);
  if (m) {
    if (method === 'GET') return v1.v1ListMemoComments(env, request, m[1]);
    if (method === 'POST') return v1.v1CreateMemoComment(env, request, m[1], await readJson(request));
  }
  m = p.match(/^\/memos\/(\d+|memos\/\d+)\/action\/(pin|unpin)$/);
  if (m && method === 'POST') return v1.v1PinMemo(env, request, m[1], m[2]);

  // tags / workspace
  if (p === '/tags' && method === 'GET') return v1.v1Tags(env, request);
  if (p === '/workspace/profile' && method === 'GET') return v1.v1Workspace(env);

  return error('接口不存在。', 404);
}

