# Memos Clone on Cloudflare (Workers + D1 + KV + Assets)

A 1:1-style clone of [Memos](https://github.com/usememos/memos) — a lightweight,
self-hosted note-taking web app — rebuilt on Cloudflare's free-tier infrastructure.

## Features

- **User system** — register / login / logout. **Login is stored in a 30-day HttpOnly cookie** (or a session token / API key via `Authorization: Bearer`).
- **Security** — PBKDF2 password hashing; no email/captcha required (registration is username + password, first user becomes admin).
- **Admin** — the **first registered user becomes the ADMIN** (admin email: `bcihal@qq.com`).
- **Visibility** — publish a memo as **公开** (appears in the 广场/Explore feed, visible to everyone incl. logged-out visitors) or **私密** (visible only to the owner & API).
- **Public home** — logged-out visitors can browse the public 广场 feed and are prompted to 登录/注册 when taking actions.
- **Avatar upload** — upload your own avatar (via `https://admin.oopss.top/upload`).
- **Per-memo detail + comments** — each memo has a unique URL (`/m/:id`) with a discussion; start a comment with **`@qwen`** and the AI assistant replies publicly as `@qwen` (dark-blue avatar).
- **API key** — generate a Memos-compatible API key in Settings; use it as `Authorization: Bearer <key>` with the `/api/v1` API.
- **Memos timeline** — create, edit, delete, pin/unpin; Markdown; `#tag` filtering; search; relative timestamps.
- **Memos-style UI** — design tokens ported 1:1 from `usememos/memos` (OKLCH palette, left navigation rail, centered timeline), light/dark themes.
- **Memos-compatible API** — `/api/v1/...` REST surface alongside the plain `/api/...` API.

## Architecture

```
public/            → static SPA (index.html, style.css, app.js)
src/worker.js      → Cloudflare Worker router (plain API + Memos v1 API + static assets)
src/memosV1.js     → Memos-compatible v1 endpoints & JSON shapes
src/{utils,auth,memos,upload,email}.js
migrations/*.sql   → D1 schema (users/memos/tags/verifications)
test/backend.test.mjs → offline integration test (mock D1 + KV)
```

Users, memos and tags live in **D1**; login sessions live in **KV**; the UI is served from
**Assets**. Verification codes are stored in D1 and emailed via the 远梦API (mmp.cc).

## Authentication

Two API surfaces share the same sessions and tokens (`Authorization: Bearer <token>`).

### Plain API (`/api/...`)

| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/auth/register` | `{username, password, nickname?}` → `{token, user, isAdmin}` + 30-day cookie. First user = admin. |
| POST | `/api/auth/login` | `{username, password}` → `{token, user, isAdmin}` + 30-day cookie |
| POST | `/api/auth/logout` | revoke session + clear cookie |
| GET/PATCH | `/api/auth/me` | current profile / update `{nickname, avatarUrl}` |
| GET/POST | `/api/auth/apikey` | read / regenerate Memos-compatible API key |
| GET | `/api/memos` | query: `page, size, tag, keyword, scope=PUBLIC` (public list needs no login), `scope=ALL` (管理员可查询全站所有说说，含私密) |
| POST | `/api/memos` | create `{content, visibility}` (`PUBLIC`→广场 / `PRIVATE`→仅自己) |
| PATCH/DELETE | `/api/memo/:id` | edit / delete |
| POST | `/api/memo/:id/pin` | toggle pin |
| GET | `/api/stats` | memo counts |
| POST | `/api/upload` | multipart image → `admin.oopss.top/upload` (`{success, result:[url]}`) |

### Memos v1 API (`/api/v1/...`) — Memos-compatible

| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/v1/auth/signin` | `{username, password}` → Memos `User` JSON + `token` |
| POST | `/api/v1/auth/signup` | `{username, password, email?, code?}` |
| GET | `/api/v1/auth/session`, POST `/api/v1/auth/logout` | session / logout |
| GET/PATCH | `/api/v1/users/{self\|id}` | user profile / update |
| GET | `/api/v1/users/{self\|id}/memos` | a user's memos |
| POST | `/api/v1/memos` | create memo |
| GET | `/api/v1/memos` | list; query: `pageSize, pageToken, filter` (e.g. `creator == 'users/1'`, `visibility == 'PUBLIC'`) |
| GET/PATCH/DELETE | `/api/v1/memos/{id}` | get / update / delete |
| POST | `/api/v1/memos/{id}/action/{pin\|unpin}` | pin/unpin |
| GET | `/api/v1/tags` | user tags |
| GET | `/api/v1/workspace/profile` | instance profile |

Memos v1 objects use resource names (`users/1`, `memos/1`) and RFC-3339 timestamps,
matching the upstream Memos API shapes.

## Setup

1. Install & log in to Wrangler:
   ```bash
   npm i -g wrangler && wrangler login
   ```
2. Create Cloudflare resources and paste their IDs into `wrangler.toml`:
   ```bash
   wrangler d1 create memos-cf-db          # → database_id
   wrangler kv namespace create SESSIONS   # → id
   ```
3. Apply migrations (both `0001` and `0002`):
   ```bash
   npm run db:migrate
   ```
4. Email env vars (`MMP_MAIL_URL`, `MMP_HOST/PORT/EMAIL/AUTH_CODE/SEND_NAME`, `ADMIN_EMAIL`) are already in
   `wrangler.toml` `[vars]`. If the sender mailbox or auth code ever change, update them there.
5. Run locally / deploy:
   ```bash
   npm run dev && npm run db:migrate:local   # local preview
   npm run deploy                            # go live
   ```

> **First run:** open the app and register the first account — it automatically becomes the
> **admin** (its email is set to `ADMIN_EMAIL`). Registration is username + password (no email needed).

## Test

Run the offline backend test harness (mock D1 + KV, no Cloudflare account / email API needed — it seeds
verification codes directly):

```bash
node test/backend.test.mjs
```

Covers: admin bootstrap, email-verified registration, memo CRUD + pin + tags + search,
cross-user authorization, the full Memos v1 API, and password reset.

