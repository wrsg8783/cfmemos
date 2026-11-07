/* ============ Memos clone frontend (Memos-style UI) ============ */

// Version guard: force each client to refresh once when a new build deploys
const APP_VERSION = '16';
try {
  const prev = localStorage.getItem('memos_ver');
  if (prev && prev !== APP_VERSION) {
    localStorage.setItem('memos_ver', APP_VERSION);
    location.reload();
  } else {
    localStorage.setItem('memos_ver', APP_VERSION);
  }
} catch (e) { /* ignore */ }

const state = {
  user: null,
  scope: 'home', // 'home' | 'explore'
  tag: '',
  keyword: '',
  page: 1,
  hasMore: false,
  memos: [],
  tagsAll: [],
  total: 0,
  draft: '',
  pendingImages: [],
  visibility: 'PRIVATE',
  anonymous: false, // post/comment as shared anonymous identity "momo"
  apiPage: false,
  detailId: null,
};

const MOMO_AVATAR = 'https://jsd.oopss.top/uploads/2026/08110001.webp';

const app = document.getElementById('app');
const toastEl = document.getElementById('toast');
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// All external resources must go through jsdelivr. Rewrite cdn.jsdelivr.net -> jsd.onmicrosoft.cn.
function mirrorJsdelivr(url) {
  try {
    const u = new URL(url, location.href);
    if (u.hostname === 'cdn.jsdelivr.net') u.hostname = 'jsd.onmicrosoft.cn';
    return u.href;
  } catch (e) {
    return url;
  }
}
// Verify a resource exists (HEAD, GET fallback) before using it; returns a working URL.
async function verifyResource(url) {
  try {
    const res = await fetch(url, { method: 'HEAD' });
    if (res.ok) return url;
    const get = await fetch(url, { method: 'GET' });
    if (get.ok) return url;
    return null;
  } catch (e) {
    return null;
  }
}
// Load an external script via the jsdelivr mirror, checking it exists first (falls back to the original host).
async function loadExternalScript(originalUrl) {
  const mirrored = mirrorJsdelivr(originalUrl);
  const src = mirrored !== originalUrl ? ((await verifyResource(mirrored)) || originalUrl) : originalUrl;
  return new Promise((resolve) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = () => resolve(src);
    s.onerror = () => resolve(originalUrl);
    document.head.appendChild(s);
  });
}

// ViewImage lightbox (loaded via jsdelivr mirror; init uses event delegation so it
// works for dynamically-rendered images). It must be loaded once at startup.
const VIEW_IMAGE_URL = 'https://cdn.jsdelivr.net/gh/tokinx/ViewImage/view-image.min.js';
const VIEW_IMAGE_SELECTOR = '.memo img, .comment img, .memo-detail-card img, .comment-content img';
let viewImageLoaded = false;
async function loadViewImage() {
  if (viewImageLoaded) return;
  viewImageLoaded = true;
  try {
    await loadExternalScript(VIEW_IMAGE_URL);
    if (window.ViewImage) ViewImage.init(VIEW_IMAGE_SELECTOR);
  } catch (e) { /* lightbox is non-critical enhancement */ }
}

function toast(msg, isError = false) {
  toastEl.textContent = msg;
  toastEl.classList.toggle('error', isError);
  toastEl.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => toastEl.classList.remove('show'), 2600);
}

function closeModal() { document.getElementById('modal-root').innerHTML = ''; document.removeEventListener('keydown', onModalKey); }
function onModalKey(e) { if (e.key === 'Escape') closeModal(); }

const IC = {
  home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 9.5 12 3l9 6.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/></svg>',
  explore: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5z"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>',
  moon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>',
  sun: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
  gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.09A1.7 1.7 0 0 0 8.9 19.4a1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.6 8.9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34H9a1.7 1.7 0 0 0 1-1.56V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1.03 1.56 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87V9a1.7 1.7 0 0 0 1.56 1.03H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1z"/></svg>',
  image: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="9" cy="9" r="2"/><path d="m21 15-5-5L5 21"/></svg>',
  world: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18"/></svg>',
  lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>',
  pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 4h6l-1 7 3 2v2H7v-2l3-2z"/><path d="M12 15v5"/></svg>',
  dots: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/></svg>',
  edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 3a2.8 2.8 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5z"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>',
  logout: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5M21 12H9"/></svg>',
  copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>',
  close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6 6 18M6 6l12 12"/></svg>',
  user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M20 21a8 8 0 1 0-16 0"/></svg>',
  book: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>',
  link: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/></svg>',
};

// ---------- markdown renderer ----------
function renderInline(text) {
  let t = esc(text);
  t = t.replace(/(^|\s)#([\p{L}\p{N}_-]+)/gu, '$1<span class="tag-chip">#$2</span>');
  t = t.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (m, alt, url) => {
    const src = mirrorJsdelivr(url);
    return `<img src="${esc(src)}" alt="${esc(alt)}" loading="lazy" decoding="async" data-orig="${esc(url)}" onerror="this.onerror=null;this.src=this.dataset.orig;"/>`;
  });
  t = t.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  t = t.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  t = t.replace(/(^|[^*\w])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  t = t.replace(/~~([^~]+)~~/g, '<del>$1</del>');
  t = t.replace(/`([^`]+)`/g, '<code>$1</code>');
  return t;
}

function mdToHtml(src) {
  const lines = String(src).split('\n');
  let html = '';
  let listType = null;
  let inCode = false;
  let codeLang = '';
  let codeBuf = [];
  const closeList = () => { if (listType) { html += '</' + listType + '>'; listType = null; } };
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const cm = line.match(/^```(\w*)/);
    if (inCode) {
      if (cm) { html += '<pre><code class="language-' + codeLang + '">' + codeBuf.join('\n') + '</code></pre>'; inCode = false; codeBuf = []; codeLang = ''; i++; continue; }
      codeBuf.push(esc(line)); i++; continue;
    }
    if (cm) { closeList(); inCode = true; codeLang = cm[1] || ''; i++; continue; }
    const h = line.match(/^(#{1,4})\s+(.*)/);
    if (h) { closeList(); const n = h[1].length; html += '<h' + n + '>' + renderInline(h[2]) + '</h' + n + '>'; i++; continue; }
    const bq = line.match(/^>\s?(.*)/);
    if (bq) { closeList(); html += '<blockquote>' + renderInline(bq[1]) + '</blockquote>'; i++; continue; }
    const tk = line.match(/^\s*[-*]\s+\[( |x|X)\]\s+(.*)/);
    if (tk) { if (listType !== 'ul') { closeList(); html += '<ul class="task">'; listType = 'ul'; } html += '<li><input type="checkbox" ' + (tk[1] !== ' ' ? 'checked' : '') + ' disabled/> ' + renderInline(tk[2]) + '</li>'; i++; continue; }
    const ul = line.match(/^\s*[-*+]\s+(.*)/);
    if (ul) { if (listType !== 'ul') { closeList(); html += '<ul>'; listType = 'ul'; } html += '<li>' + renderInline(ul[1]) + '</li>'; i++; continue; }
    const ol = line.match(/^\s*\d+\.\s+(.*)/);
    if (ol) { if (listType !== 'ol') { closeList(); html += '<ol>'; listType = 'ol'; } html += '<li>' + renderInline(ol[1]) + '</li>'; i++; continue; }
    if (line.trim() === '') { closeList(); i++; continue; }
    closeList();
    html += '<p>' + renderInline(line) + '</p>';
    i++;
  }
  if (inCode) html += '<pre><code class="language-' + codeLang + '">' + codeBuf.join('\n') + '</code></pre>';
  closeList();
  return '<div class="md">' + html + '</div>';
}

function relTime(ts) {
  const diff = Math.floor(Date.now() / 1000) - ts;
  if (diff < 60) return '刚刚';
  if (diff < 3600) return Math.floor(diff / 60) + ' 分钟前';
  if (diff < 86400) return Math.floor(diff / 3600) + ' 小时前';
  if (diff < 2592000) return Math.floor(diff / 86400) + ' 天前';
  return new Date(ts * 1000).toLocaleDateString();
}

// ---------- theme ----------
let theme = localStorage.getItem('memos_theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
function applyTheme(t) { document.documentElement.setAttribute('data-theme', t); localStorage.setItem('memos_theme', t); }
applyTheme(theme);

// ---------- API (cookie-based auth) ----------
async function api(path, opts = {}) {
  const headers = { ...(opts.headers || {}) };
  let body = opts.body;
  if (opts.body && !(opts.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }
  const res = await fetch('/api' + path, { ...opts, headers, body, credentials: 'same-origin' });
  let data = {};
  try { data = await res.json(); } catch (e) {}
  if (!res.ok) {
    const err = new Error(data.error || '请求失败');
    err.status = res.status;
    throw err;
  }
  return data;
}

function avatarHtml(user, cls) {
  if (user && user.avatarUrl) return '<div class="avatar ' + (cls || '') + '"><img src="' + esc(user.avatarUrl) + '" alt="" loading="lazy" decoding="async"/></div>';
  const ch = ((user && (user.nickname || user.username)) || '?').slice(0, 1).toUpperCase();
  return '<div class="avatar ' + (cls || '') + '">' + esc(ch) + '</div>';
}

// ---------- auth view ----------
function renderAuthView(mode) {
  const m = mode === 'register' ? 'register' : 'login';
  const titles = { login: '登录', register: '注册账号' };
  const subs = {
    login: '登录后记录你的想法。',
    register: '开启你的私密备忘录生活。',
  };

  let fields = '';
  let submitLabel = '登录';
  if (m === 'register') {
    fields += `<div class="field"><label>昵称</label><input id="af-nick" type="text" autocomplete="nickname"/></div>`;
    fields += `<div class="field"><label>用户名</label><input id="af-user" type="text" autocomplete="username" required/></div>`;
    fields += `<div class="field"><label>密码</label><input id="af-pass" type="password" autocomplete="new-password" required/></div>`;
    submitLabel = '注册';
  } else {
    fields += `<div class="field"><label>用户名</label><input id="af-user" type="text" autocomplete="username" required/></div>`;
    fields += `<div class="field"><label>密码</label><input id="af-pass" type="password" autocomplete="current-password" required/></div>`;
  }

  const promptHtml = m === 'login'
    ? `还没有账号？<a href="#" data-switch="register">注册</a>`
    : `<a href="#" data-switch="login">返回登录</a>`;

  app.innerHTML = `
  <div class="auth-wrap">
    <div class="auth-grow">
      <div class="auth-card">
        <div class="auth-brand"><span class="logo" style="background:var(--primary);border-radius:50%;width:24px;height:24px;display:inline-flex;align-items:center;justify-content:center;color:var(--primary-foreground);font-weight:700;font-size:13px">M</span><span>Memos</span></div>
        <div class="auth-chip">${titles[m]}</div>
        <h1>${titles[m]}</h1>
        <p class="auth-sub">${subs[m]}</p>
        <form class="auth-form" id="auth-form">${fields}
          <button class="btn btn-primary btn-block" type="submit">${submitLabel}</button>
        </form>
        <p class="auth-prompt">${promptHtml}</p>
        <div class="auth-explore"><a href="#" data-explore="1">${IC.explore} 浏览公开的说说</a></div>
      </div>
    </div>
    <div class="auth-footer">Memos &middot; 自托管笔记工具</div>
  </div>`;

  $('#auth-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('#auth-form .btn');
    btn.disabled = true;
    try {
      if (m === 'login') {
        const data = await api('/auth/login', { method: 'POST', body: {
          username: $('#af-user').value.trim(),
          password: $('#af-pass').value,
        }});
        await afterAuth(data);
      } else {
        const data = await api('/auth/register', { method: 'POST', body: {
          username: $('#af-user').value.trim(),
          password: $('#af-pass').value,
          nickname: $('#af-nick') ? $('#af-nick').value.trim() : '',
        }});
        await afterAuth(data);
      }
    } catch (err) {
      toast(err.message, true);
    } finally {
      btn.disabled = false;
    }
  });

  $$('[data-switch]').forEach((el) => el.addEventListener('click', (e) => { e.preventDefault(); renderAuthView(el.dataset.switch); }));
  const ex = $('[data-explore]');
  if (ex) ex.addEventListener('click', (e) => { e.preventDefault(); state.scope = 'explore'; state.apiPage = false; history.pushState({}, '', '/'); renderApp(); loadMemos(true); });
}

async function afterAuth(data) {
  state.user = data.user;
  toast((data.isAdmin ? '管理员账号。' : '') + '欢迎，' + (data.user.nickname || data.user.username) + '！');
  renderApp();
  await loadMemos(true);
}

// ---------- memo card ----------
function memoCard(m) {
  const isOwn = state.user && m.creator && m.creator.id === state.user.id;
  return `
  <div class="memo ${m.pinned ? 'pinned-row' : ''}" data-id="${m.id}" view-image>
    <div class="memo-head">
      ${avatarHtml(m.creator)}
      <div style="display:flex;flex-direction:column;min-width:0">
        <span class="memo-author">${esc(m.creator ? (m.creator.nickname || m.creator.username) : '未知用户')}</span>
        <span class="memo-time">${relTime(m.createdTs)}</span>
      </div>
      <div class="msgs">
        ${m.visibility === 'PUBLIC' ? `<span class="foot-item" title="公开">${IC.world}</span>` : `<span class="foot-item" title="私密">${IC.lock}</span>`}
        ${isOwn ? `<div class="dropdown">
          <button class="menu-btn" data-menu="${m.id}">${IC.dots}</button>
          <div class="dropdown-menu" hidden>
            <button data-act="pin" data-id="${m.id}">${IC.pin} ${m.pinned ? '取消置顶' : '置顶'}</button>
            <button data-act="edit" data-id="${m.id}">${IC.edit} 编辑</button>
            <button data-act="copy" data-id="${m.id}">${IC.copy} 复制</button>
            <button data-act="delete" data-id="${m.id}" class="danger">${IC.trash} 删除</button>
          </div>
        </div>` : ''}
      </div>
    </div>
    <div class="memo-body" data-open="${m.id}">${mdToHtml(m.content)}</div>
    ${m.tags && m.tags.length ? `<div class="memo-tags">${m.tags.map((t) => `<span class="tag-chip" data-tag="${esc(t)}">#${esc(t)}</span>`).join('')}</div>` : ''}
    <div class="memo-foot">
      ${m.pinned ? `<span class="foot-item pinned-flag">${IC.pin} 已置顶</span>` : ''}
      <button class="foot-item" data-open="${m.id}">${IC.link} 详情</button>
      ${m.ipLocation || m.device ? `<span class="foot-item memo-source">${[m.ipLocation ? '📍 ' + m.ipLocation : '', m.device].filter(Boolean).join(' · ')}</span>` : ''}
    </div>
  </div>`;
}

function renderTimeline() {
  const list = $('#memo-list');
  if (!list) return;
  if (!state.memos.length) {
    list.innerHTML = '<div class="empty">' + (state.keyword || state.tag ? '没有找到结果。' : (state.scope === 'explore' ? '广场上还没有公开的说说。' : '还没有备忘录，在上面写下第一条吧！')) + '</div>';
    return;
  }
  list.innerHTML = state.memos.map(memoCard).join('');
}

// ---------- composer ----------
function renderComposer() {
  const anon = state.anonymous;
  const vis = state.visibility;
  const u = state.user;
  const idHtml = (anon || !u)
    ? `<span class="anon-id">${avatarHtml({ avatarUrl: MOMO_AVATAR })}<span>匿名(momo)发布</span></span>`
    : `<span class="anon-id">${avatarHtml(u)}<span>${esc(u.nickname || u.username)}</span></span>`;
  return `
  <div class="composer">
    <div class="composer-id">
      ${idHtml}
      ${u ? `<button class="anon-btn" data-anon title="切换匿名">${anon ? '退出匿名' : '匿名发布'}</button>` : ''}
    </div>
    <textarea id="composer-input" placeholder="有什么想法？">${esc(state.draft)}</textarea>
    ${state.pendingImages.length ? `<div class="resource-preview">${state.pendingImages.map((u2, i) => `<div class="rm"><img src="${esc(u2)}" alt="" loading="lazy" decoding="async"/><button class="x" data-rmimg="${i}">${IC.close}</button></div>`).join('')}</div>` : ''}
    <div class="composer-toolbar">
      <button class="tb-btn" data-tb="img" title="上传图片">${IC.image}</button>
      <div class="spacer"></div>
      ${u && !anon ? `<button class="vis-btn" data-vis title="可见性">${vis === 'PUBLIC' ? IC.world + ' 公开' : IC.lock + ' 私密'}</button>` : ''}
      <button class="save-btn" id="composer-save">发布</button>
    </div>
  </div>`;
}

// ---------- main app view ----------
function renderApp() {
  const user = state.user;
  const loggedIn = !!user;
  const onApi = state.apiPage;

  const railItems = `
    ${loggedIn ? `<button class="rail-item ${!onApi && state.scope === 'home' ? 'active' : ''}" data-nav="home">${IC.home}<span>时间线</span></button>` : ''}
    <button class="rail-item ${!onApi && state.scope === 'explore' ? 'active' : ''}" data-nav="explore">${IC.explore}<span>广场</span></button>
    <button class="rail-item ${onApi ? 'active' : ''}" data-nav="api">${IC.book}<span>API文档</span></button>`;

  const railBottom = loggedIn
    ? `
      <button class="rail-item" id="theme-btn" title="切换主题">${theme === 'dark' ? IC.sun : IC.moon}<span>主题</span></button>
      <button class="rail-item" id="setup-btn" title="设置">${IC.gear}<span>设置</span></button>
      <button class="rail-item" data-auth="login" title="退出登录">${IC.logout}<span>退出</span></button>`
    : `
      <button class="rail-item" id="theme-btn" title="切换主题">${theme === 'dark' ? IC.sun : IC.moon}<span>主题</span></button>
      <button class="rail-item" data-auth="login">${IC.user}<span>登录</span></button>`;

  const explorer = (!onApi && loggedIn)
    ? `
    <aside class="explorer" id="explorer">
      <div class="search-box">${IC.search}<input id="search-input" value="${esc(state.keyword)}" placeholder="搜索..."/></div>
      <div class="user-card">${avatarHtml(user)}<div class="uinfo"><span class="uname">${esc(user.nickname || user.username)}</span><span class="ustats">@${esc(user.username)} · ${state.total} 条说说</span></div></div>
      <h3>标签</h3>
      <div id="explorer-tags">${state.tagsAll.length ? state.tagsAll.map((t) => `<div class="tag-row ${state.tag === t ? 'active' : ''}" data-tag="${esc(t)}"><span>#${esc(t)}</span><span class="count"></span></div>`).join('') : '<span style="color:var(--muted-foreground);font-size:13px">暂无标签</span>'}</div>
    </aside>`
    : '';

  const mainContent = onApi
    ? apiDocsHtml()
    : state.detailId
      ? '<div id="memo-detail" class="memo-detail"></div>'
      : `${renderComposer()}
        <div class="memo-list" id="memo-list"></div>
        <button class="load-more" id="load-more" hidden>加载更多</button>`;

  app.innerHTML = `
  <div class="rail">
    <div class="rail-top">
      <div class="rail-logo"><span class="logo" style="background:var(--primary);border-radius:50%;width:32px;height:32px;display:flex;align-items:center;justify-content:center;color:var(--primary-foreground);font-weight:700">M</span></div>
      ${railItems}
    </div>
    <div class="rail-bottom">${railBottom}</div>
  </div>
  <div class="layout">
    ${explorer}
    <div class="main-col">
      <div class="main-inner">
        ${mainContent}
      </div>
    </div>
  </div>`;

  if (!onApi && !state.detailId) bindComposer();
  bindGlobal();
  if (!onApi) renderTimeline();
  updateLoadMore();
}

function updateLoadMore() {
  const lm = $('#load-more');
  if (!lm) return;
  if (state.apiPage) { lm.hidden = true; return; }
  if (state.hasMore) { lm.hidden = false; lm.disabled = false; lm.textContent = '加载更多'; }
  else if (state.memos.length > 0) { lm.hidden = false; lm.disabled = true; lm.textContent = '已加载全部'; }
  else { lm.hidden = true; }
}

// ---------- composer bindings ----------
function bindComposer() {
  const ta = $('#composer-input');
  if (!ta) return;
  ta.addEventListener('input', () => {
    state.draft = ta.value;
    ta.style.height = 'auto';
    ta.style.height = Math.min(ta.scrollHeight, 320) + 'px';
  });
  ta.addEventListener('keydown', (e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') submitMemo(); });
  const saveBtn = $('#composer-save');
  if (saveBtn) saveBtn.addEventListener('click', submitMemo);
  const visBtn = $('[data-vis]');
  if (visBtn) visBtn.addEventListener('click', () => {
    state.visibility = state.visibility === 'PUBLIC' ? 'PRIVATE' : 'PUBLIC';
    visBtn.innerHTML = (state.visibility === 'PUBLIC' ? IC.world + ' 公开' : IC.lock + ' 私密');
  });
  const anonBtn = $('[data-anon]');
  if (anonBtn) anonBtn.addEventListener('click', () => { state.anonymous = !state.anonymous; renderApp(); });
  const tbImg = $('[data-tb="img"]');
  if (tbImg) tbImg.addEventListener('click', () => {
    const fi = document.createElement('input');
    fi.type = 'file'; fi.accept = 'image/*';
    fi.onchange = () => { if (fi.files[0]) uploadImageLocal(fi.files[0]); };
    fi.click();
  });
}

function captureDraft() { const ta = $('#composer-input'); if (ta) state.draft = ta.value; }

// ---------- data loading ----------
async function loadMemos(reset = true) {
  if (reset) state.page = 1;
  const q = new URLSearchParams();
  q.set('page', state.page);
  q.set('size', '20');
  if (state.scope === 'explore') q.set('scope', 'PUBLIC');
  if (state.tag) q.set('tag', state.tag);
  if (state.keyword) q.set('keyword', state.keyword);
  try {
    const data = await api('/memos?' + q.toString());
    state.memos = reset ? data.memos : state.memos.concat(data.memos);
    state.hasMore = data.hasMore;
    state.total = data.total;
    const tagSet = new Set();
    data.memos.forEach((m) => (m.tags || []).forEach((t) => tagSet.add(t)));
    state.tagsAll = reset ? [...tagSet] : [...new Set([...state.tagsAll, ...tagSet])];
    renderTimeline();
    updateLoadMore();
    const et = $('#explorer-tags');
    if (et) et.innerHTML = state.tagsAll.length ? state.tagsAll.map((t) => `<div class="tag-row ${state.tag === t ? 'active' : ''}" data-tag="${esc(t)}"><span>#${esc(t)}</span><span class="count"></span></div>`).join('') : '<span style="color:var(--muted-foreground);font-size:13px">暂无标签</span>';
  } catch (err) {
    if (err.status === 401) { state.user = null; renderApp(); return; }
    toast(err.message, true);
  }
}

// ---------- submit memo ----------
async function submitMemo() {
  const ta = $('#composer-input');
  if (!ta) return;
  let content = ta.value.trim();
  if (state.pendingImages.length) {
    const imgMd = state.pendingImages.map((u) => `![image](${u})`).join('\n');
    content = content ? content + '\n\n' + imgMd : imgMd;
  }
  if (!content) { toast('内容不能为空。', true); return; }
  try {
    const body = { content, visibility: state.anonymous ? 'PUBLIC' : state.visibility };
    if (state.anonymous) body.anonymous = true;
    await api('/memos', { method: 'POST', body });
    ta.value = ''; ta.style.height = 'auto'; state.draft = ''; state.pendingImages = []; state.anonymous = false;
    toast('已发布');
    await loadMemos(true);
  } catch (err) { toast(err.message, true); }
}

// ---------- image upload ----------
async function uploadImageLocal(file) {
  const fd = new FormData();
  fd.append('image', file);
  try {
    toast('上传中...');
    const data = await api('/upload', { method: 'POST', body: fd });
    if (data.success && data.result && data.result.length) {
      state.pendingImages.push(data.result[0]);
      captureDraft();
      renderApp();
      toast('图片上传成功');
    } else toast('上传失败：' + (data.error || '未知错误'), true);
  } catch (err) { toast('上传失败：' + err.message, true); }
}

// ---------- settings modal (nickname / avatar / API key) ----------
function openSettings() {
  const u = state.user;
  const root = document.getElementById('modal-root');
  root.innerHTML = `<div class="modal-overlay">
    <div class="modal">
      <h2>设置</h2>
      <div class="row avatar-upload">${avatarHtml(u)}
        <div>
          <div class="caption">上传你的头像</div>
          <button class="btn btn-outline" id="up-avatar" style="height:30px;font-size:13px">选择图片</button>
          <input type="file" id="avatar-file" accept="image/*" hidden/>
        </div>
      </div>
      <div class="field" style="margin-top:12px"><label>昵称</label><input id="set-nick" value="${esc(u.nickname || '')}"/></div>
      <div class="caption" style="margin:16px 0 6px">API Key（兼容 Memos API，可作为 Bearer Token 使用）</div>
      <div class="row"><span class="apikey" id="apikey-val">${esc(u.apiKey || '')}</span></div>
      <div class="row">
        <button class="btn btn-outline" id="copy-key" style="height:30px;font-size:13px">${IC.copy} 复制</button>
        <button class="btn btn-outline" id="gen-key" style="height:30px;font-size:13px">生成新的 API Key</button>
      </div>
      <div class="modal-actions">
        <button class="btn btn-ghost" id="set-cancel">取消</button>
        <button class="btn btn-primary" id="set-save">保存</button>
      </div>
    </div>
  </div>`;
  document.addEventListener('keydown', onModalKey);
  let avatarUrl = u.avatarUrl || '';

  api('/auth/apikey').then((d) => { $('#apikey-val').textContent = d.apiKey || ''; }).catch(() => {});

  $('#up-avatar').addEventListener('click', () => $('#avatar-file').click());
  $('#avatar-file').addEventListener('change', async () => {
    const f = $('#avatar-file').files[0];
    if (!f) return;
    const fd = new FormData();
    fd.append('image', f);
    try {
      const data = await api('/upload', { method: 'POST', body: fd });
      if (data.success && data.result && data.result.length) {
        avatarUrl = data.result[0];
        $('.avatar-upload .avatar').innerHTML = '<img src="' + esc(avatarUrl) + '" alt=""/>';
        toast('头像已选择，保存后生效');
      } else toast('上传失败', true);
    } catch (err) { toast('上传失败：' + err.message, true); }
  });

  $('#gen-key').addEventListener('click', async () => {
    try {
      const d = await api('/auth/apikey', { method: 'POST' });
      $('#apikey-val').textContent = d.apiKey || '';
      toast('已生成新的 API Key');
    } catch (err) { toast(err.message, true); }
  });
  $('#copy-key').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText($('#apikey-val').textContent); toast('已复制'); }
    catch (e) { toast('复制失败', true); }
  });

  $('#set-cancel').addEventListener('click', closeModal);
  $('#set-save').addEventListener('click', async () => {
    try {
      const data = await api('/auth/me', { method: 'PATCH', body: { nickname: $('#set-nick').value.trim(), avatarUrl } });
      state.user = data.user;
      closeModal();
      renderApp();
      toast('已保存');
    } catch (err) { toast(err.message, true); }
  });
}

// ---------- memo actions ----------
async function handleMemoClick(e) {
  const menuBtn = e.target.closest('[data-menu]');
  if (menuBtn) {
    e.stopPropagation();
    const menu = menuBtn.parentElement.querySelector('.dropdown-menu');
    const wasOpen = !menu.hidden;
    $$('.dropdown-menu').forEach((m) => (m.hidden = true));
    if (!wasOpen) menu.hidden = false;
    return;
  }
  const actBtn = e.target.closest('[data-act]');
  if (actBtn && actBtn.dataset.id) {
    const id = Number(actBtn.dataset.id);
    $$('.dropdown-menu').forEach((m) => (m.hidden = true));
    if (actBtn.dataset.act === 'pin') togglePin(id);
    else if (actBtn.dataset.act === 'edit') openEdit(id);
    else if (actBtn.dataset.act === 'copy') copyMemo(id);
    else if (actBtn.dataset.act === 'delete') confirmDelete(id);
    return;
  }
  const open = e.target.closest('[data-open]');
  if (open && !e.target.closest('a') && !e.target.closest('img')) { openMemo(Number(open.dataset.open)); return; }
  const dc = e.target.closest('[data-delcomment]');
  if (dc) { deleteCommentUI(Number(dc.dataset.delcomment)); return; }
  $$('.dropdown-menu').forEach((m) => (m.hidden = true));
}

function openEdit(id) {
  const memo = state.memos.find((m) => m.id === id);
  if (!memo) return;
  const root = document.getElementById('modal-root');
  root.innerHTML = `<div class="modal-overlay"><div class="modal">
    <h2>编辑备忘录</h2>
    <textarea id="edit-input">${esc(memo.content)}</textarea>
    <div class="caption">修改将保存到你的时间线（D1）中。</div>
    <div class="modal-actions"><button class="btn btn-ghost" id="edit-cancel">取消</button><button class="btn btn-primary" id="edit-save">保存</button></div>
  </div></div>`;
  document.addEventListener('keydown', onModalKey);
  $('#edit-cancel').addEventListener('click', closeModal);
  $('#edit-save').addEventListener('click', async () => {
    const content = $('#edit-input').value.trim();
    if (!content) { toast('内容不能为空。', true); return; }
    try {
      const updated = await api('/memo/' + id, { method: 'PATCH', body: { content } });
      const idx = state.memos.findIndex((m) => m.id === id);
      if (idx >= 0) state.memos[idx] = updated;
      closeModal(); renderTimeline(); toast('已更新');
    } catch (err) { toast(err.message, true); }
  });
}

async function confirmDelete(id) {
  if (!confirm('确定删除这条备忘录吗？此操作不可撤销。')) return;
  try {
    await api('/memo/' + id, { method: 'DELETE' });
    state.memos = state.memos.filter((m) => m.id !== id);
    renderTimeline(); toast('已删除');
  } catch (err) { toast(err.message, true); }
}

async function togglePin(id) {
  try { await api('/memo/' + id + '/pin', { method: 'POST' }); await loadMemos(true); }
  catch (err) { toast(err.message, true); }
}

async function copyMemo(id) {
  const memo = state.memos.find((m) => m.id === id);
  if (!memo) return;
  try { await navigator.clipboard.writeText(memo.content); toast('已复制'); }
  catch (err) { toast('复制失败', true); }
}

// ---------- global bindings ----------
function bindGlobal() {
  $$('[data-nav]').forEach((b) => b.addEventListener('click', () => {
    const nav = b.dataset.nav;
    state.apiPage = nav === 'api';
    state.detailId = null;
    if (nav === 'home' || nav === 'explore') state.scope = nav;
    state.page = 1;
    history.pushState({}, '', state.apiPage ? '/api-docs' : '/');
    renderApp();
    if (!state.apiPage) loadMemos(true);
  }));
  const themeBtn = $('#theme-btn');
  if (themeBtn) themeBtn.addEventListener('click', () => { theme = theme === 'dark' ? 'light' : 'dark'; applyTheme(theme); renderApp(); });
  const setupBtn = $('#setup-btn');
  if (setupBtn) setupBtn.addEventListener('click', openSettings);
  const authBtn = $('[data-auth="login"]');
  if (authBtn) authBtn.addEventListener('click', () => { if (state.user) logout(); else renderAuthView('login'); });
  const searchInput = $('#search-input');
  if (searchInput) searchInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { state.keyword = searchInput.value.trim(); state.page = 1; loadMemos(true); } });
  const loadMore = $('#load-more');
  if (loadMore) loadMore.addEventListener('click', async () => {
    if (state.hasMore) {
      const before = state.memos.length;
      state.page += 1;
      await loadMemos(false);
      if (state.memos.length === before || !state.hasMore) toast('已加载全部');
    } else {
      toast('已加载全部');
    }
  });
  app.querySelectorAll('.tag-chip[data-tag], .tag-row[data-tag]').forEach((el) => el.addEventListener('click', () => {
    state.tag = state.tag === el.dataset.tag ? '' : el.dataset.tag;
    state.page = 1; renderApp(); loadMemos(true);
  }));
  app.querySelectorAll('[data-rmimg]').forEach((el) => el.addEventListener('click', () => {
    state.pendingImages.splice(Number(el.dataset.rmimg), 1); captureDraft(); renderApp();
  }));
  if (!app._boundClick) { app.addEventListener('click', handleMemoClick); app._boundClick = true; }
}

// ---------- logout ----------
async function logout() {
  try { await api('/auth/logout', { method: 'POST' }); } catch (e) {}
  state.user = null; state.memos = []; state.tagsAll = []; state.total = 0;
  renderAuthView('login');
}

// ---------- init ----------
async function init() {
  loadViewImage(); // lightbox for memo/comment images (one-time, event-delegated)
  // Dedicated URLs: /api-docs (or /docs) → API docs; /m/:id → memo detail with comments
  const docPath = location.pathname;
  if (docPath === '/api-docs' || docPath === '/docs') {
    state.apiPage = true;
    state.scope = 'explore';
    state.detailId = null;
    state.user = null;
    try { const d = await api('/auth/me'); state.user = d.user; } catch (e) {}
    renderApp();
    return;
  }
  const mDetail = docPath.match(/^\/m\/(\d+)$/);
  if (mDetail) {
    state.apiPage = false;
    state.detailId = Number(mDetail[1]);
    state.user = null;
    try { const d = await api('/auth/me'); state.user = d.user; } catch (e) {}
    renderApp();
    loadDetail();
    return;
  }
  try {
    const data = await api('/auth/me');
    state.user = data.user;
    renderApp();
    await loadMemos(true);
    return;
  } catch (err) {
    // Not logged in → public explore home (posting is anonymous)
    state.user = null;
    state.scope = 'explore';
    state.anonymous = true;
    renderApp();
    await loadMemos(true);
  }
}

// Back/forward navigation between pages
window.addEventListener('popstate', () => {
  const docPath = location.pathname;
  const mDetail = docPath.match(/^\/m\/(\d+)$/);
  if (mDetail) {
    state.detailId = Number(mDetail[1]);
    state.apiPage = false;
    renderApp();
    loadDetail();
    return;
  }
  state.detailId = null;
  state.apiPage = docPath === '/api-docs' || docPath === '/docs';
  if (!state.apiPage && state.scope !== 'home') state.scope = 'explore';
  renderApp();
  if (!state.apiPage) loadMemos(true);
});

init();

// ---------- API docs page ----------
function apiDocsHtml() {
  return `
  <div class="apidocs">
    <h1>API 文档</h1>
    <p class="doc-sub">Memos 兼容的 REST API。所有请求均返回 JSON，错误返回 <code>{"error":"..."}</code>。</p>

    <h2>认证方式</h2>
    <ul>
      <li><b>Cookie</b> — 网页登录后自动携带，30 天有效。</li>
      <li><b>Bearer Token</b> — 登录/注册返回的 <code>token</code>，通过请求头 <code>Authorization: Bearer &lt;token&gt;</code> 发送。</li>
      <li><b>API Key</b> — 在「设置」中生成，与 Bearer Token 用法一致，兼容 Memos 客户端。</li>
    </ul>

    <h2>基础接口</h2>
    <table>
      <tr><th>方法</th><th>路径</th><th>说明</th></tr>
      <tr><td>POST</td><td><code>/api/auth/register</code></td><td>注册 <code>{username, password, nickname?}</code>，第一个用户为管理员</td></tr>
      <tr><td>POST</td><td><code>/api/auth/login</code></td><td>登录 <code>{username, password}</code>，返回 token 并种下 Cookie</td></tr>
      <tr><td>POST</td><td><code>/api/auth/logout</code></td><td>退出登录</td></tr>
      <tr><td>GET/PATCH</td><td><code>/api/auth/me</code></td><td>获取/更新个人信息 <code>{nickname, avatarUrl}</code></td></tr>
      <tr><td>GET/POST</td><td><code>/api/auth/apikey</code></td><td>查看 / 重新生成 API Key</td></tr>
      <tr><td>GET</td><td><code>/api/memos</code></td><td>列表，参数 <code>page, size, tag, keyword, scope=PUBLIC</code>（公开，<b>无需登录</b>）/ <code>scope=ALL</code>（管理员查看全站所有说说）</td></tr>
      <tr><td>POST</td><td><code>/api/memos</code></td><td>发布 <code>{content, visibility, anonymous}</code>（anonymous=true 匿名，昵称统一 <b>momo</b>、固定头像，自动公开到广场，<b>无需登录</b>）</td></tr>
      <tr><td>PATCH</td><td><code>/api/memo/:id</code></td><td>编辑</td></tr>
      <tr><td>DELETE</td><td><code>/api/memo/:id</code></td><td>删除</td></tr>
      <tr><td>GET</td><td><code>/api/memo/:id</code></td><td>单条详情（公开的无需登录），返回含 <code>link</code> 永久链接</td></tr>
      <tr><td>GET</td><td><code>/api/memo/:id/comments</code></td><td>查看评论（公开说说无需登录）</td></tr>
      <tr><td>POST</td><td><code>/api/memo/:id/comments</code></td><td>发表评论 <code>{content, anonymous}</code>（anonymous=true 匿名，昵称 <b>momo</b>，<b>无需登录</b>）</td></tr>
      <tr><td>DELETE</td><td><code>/api/comment/:id</code></td><td>删除自己的评论</td></tr>
      <tr><td>POST</td><td><code>/api/memo/:id/pin</code></td><td>置顶 / 取消置顶</td></tr>
      <tr><td>POST</td><td><code>/api/upload</code></td><td>上传图片（multipart/form-data，字段名任意，如 <code>image</code>）</td></tr>
    </table>

    <h2>图片上传</h2>
    <table>
      <tr><th>方法</th><th>路径</th><th>说明</th></tr>
      <tr><td>POST</td><td><code>/api/upload</code></td><td>multipart/form-data，任意字段名（如 <code>image</code>），取第一个文件；<b>无需登录</b>，代理到 <code>admin.oopss.top/upload</code></td></tr>
    </table>
    <p>支持格式：PNG、JPG/JPEG、GIF、WebP、SVG、AVIF、BMP、ICO。单个文件建议 ≤ 80MB。</p>
    <p>成功响应：<code>{"success":true,"result":["https://jsd.oopss.top/..."]}</code>；失败：<code>{"success":false,"result":[],"error":"原因"}</code>。</p>
    <pre># 上传（curl）
curl -X POST https://memos.oopss.top/api/upload -F 'image=@/path/to/img.jpg'

# 上传（JavaScript）
const fd = new FormData(); fd.append('image', file);
const res = await fetch('/api/upload', { method: 'POST', body: fd });</pre>

    <h2>Memos v1 兼容接口</h2>
    <table>
      <tr><th>方法</th><th>路径</th><th>说明</th></tr>
      <tr><td>POST</td><td><code>/api/v1/auth/signin</code></td><td>登录 <code>{username, password}</code></td></tr>
      <tr><td>POST</td><td><code>/api/v1/auth/signup</code></td><td>注册</td></tr>
      <tr><td>GET</td><td><code>/api/v1/auth/session</code></td><td>当前会话</td></tr>
      <tr><td>GET/PATCH</td><td><code>/api/v1/users/{self|id}</code></td><td>用户信息 / 更新</td></tr>
      <tr><td>GET</td><td><code>/api/v1/users/{self|id}/memos</code></td><td>某个用户的说说</td></tr>
      <tr><td>GET/POST</td><td><code>/api/v1/memos</code></td><td>列表 / 创建；支持 <code>pageSize, pageToken, filter</code>；<code>filter=visibility == "PUBLIC"</code> 公开探索<b>无需登录</b></td></tr>
      <tr><td>GET/PATCH/DELETE</td><td><code>/api/v1/memos/{id}</code></td><td>查看 / 更新 / 删除</td></tr>
      <tr><td>POST</td><td><code>/api/v1/memos/{id}/action/{pin|unpin}</code></td><td>置顶 / 取消置顶</td></tr>
      <tr><td>GET</td><td><code>/api/v1/tags</code></td><td>标签列表</td></tr>
      <tr><td>GET</td><td><code>/api/v1/workspace/profile</code></td><td>实例信息</td></tr>
    </table>

    <h2>输出示例</h2>

    <h3>浏览广场（GET /api/memos?scope=PUBLIC，无需登录）</h3>
    <pre>{
  "memos": [
    {
      "id": 3,
      "content": "你好，世界！![图片](https://jsd.oopss.top/twikoo/08040001.png)",
      "visibility": "PUBLIC",
      "pinned": false,
      "createdTs": 1785838191,
      "updatedTs": 1785838191,
      "tags": ["hello"],
      "creator": { "id": 1, "nickname": "Brandon", "username": "Brandon", "avatarUrl": "https://jsd.oopss.top/twikoo/08040004.webp" },
      "link": "https://memos.oopss.top/m/3"
    }
  ],
  "total": 1,
  "page": 1,
  "size": 20,
  "hasMore": false
}</pre>

    <h3>发布说说（POST /api/memos）</h3>
    <pre>请求：{"content":"你好，#memo","visibility":"PUBLIC"}

响应：
{
  "id": 4,
  "content": "你好，#memo",
  "visibility": "PUBLIC",
  "pinned": false,
  "createdTs": 1785839000,
  "updatedTs": 1785839000,
  "tags": ["memo"],
  "creator": { "id": 1, "nickname": "Brandon", "username": "Brandon", "avatarUrl": "https://jsd.oopss.top/twikoo/08040004.webp" }
}</pre>

    <h3>登录（POST /api/auth/login）</h3>
    <pre>请求：{"username":"Brandon","password":"******"}

响应（同时种下 30 天 Cookie）：
{
  "token": "xxxx.sessiontoken",
  "user": {
    "id": 1,
    "username": "Brandon",
    "nickname": "Brandon",
    "email": "bcihal@qq.com",
    "role": "ADMIN",
    "avatarUrl": "https://jsd.oopss.top/twikoo/08040004.webp"
  },
  "isAdmin": true
}</pre>

    <h3>API Key（GET /api/auth/apikey）</h3>
    <pre>响应：{"apiKey":"qF4JwAApW4rLM81EC6qnnrgo8mAWLv0B"}</pre>

    <h3>管理员查看全站（GET /api/memos?scope=ALL）</h3>
    <pre>响应结构与广场一致，但包含所有用户的私密说说：
{"memos":[{"id":1,"content":"私密内容","visibility":"PRIVATE","creator":{"nickname":"Brandon","avatarUrl":"..."}}],"total":1,"page":1,"size":20,"hasMore":false}</pre>

    <h3>评论（GET /api/memo/:id/comments，公开的无需登录；POST 需登录）</h3>
    <p style="font-size:13px;color:var(--muted-foreground)">评论以 <code>@qwen</code> 开头会自动召唤 AI 助手公开回复（以 @qwen 用户身份，深蓝色头像）。</p>
    <pre>响应：
{
  "comments": [
    {
      "id": 1,
      "memoId": 3,
      "content": "nice post!",
      "createdTs": 1785839500,
      "creator": { "id": 2, "nickname": "张三", "username": "zhangsan", "avatarUrl": "https://jsd.oopss.top/..." }
    }
  ]
}</pre>

    <h3>上传图片（POST /api/upload，无需登录）</h3>
    <pre>成功：{"success":true,"result":["https://jsd.oopss.top/twikoo/08040010.png"]}
失败：{"success":false,"result":[],"error":"错误原因"}</pre>

    <h2>示例</h2>

    <h2>示例</h2>
    <pre># 注册（第一个用户将成为管理员）
curl -X POST https://memos.oopss.top/api/auth/register \\
  -H 'Content-Type: application/json' \\
  -d '{"username":"demo","password":"123456","nickname":"Demo"}'

# 登录
curl -X POST https://memos.oopss.top/api/auth/login \\
  -H 'Content-Type: application/json' \\
  -d '{"username":"demo","password":"123456"}'

# 发布公开说说（广场可见）
curl -X POST https://memos.oopss.top/api/memos \\
  -H 'Authorization: Bearer &lt;token&gt;' -H 'Content-Type: application/json' \\
  -d '{"content":"你好，世界 #hello","visibility":"PUBLIC"}'

# 浏览广场（无需登录）
curl 'https://memos.oopss.top/api/memos?scope=PUBLIC'

# 上传图片
curl -X POST https://memos.oopss.top/api/upload -F 'image=@/path/to/img.jpg'

# 使用 API Key 调用 Memos v1 接口
curl -X POST https://memos.oopss.top/api/v1/memos \\
  -H 'Authorization: Bearer &lt;api_key&gt;' -H 'Content-Type: application/json' \\
  -d '{"content":"hello from api"}'</pre>
  </div>`;
}

// ---------- memo detail page + comments ----------
function openMemo(id) {
  state.detailId = Number(id);
  history.pushState({}, '', '/m/' + id);
  renderApp();
  loadDetail();
}

async function loadDetail() {
  const wrap = $('#memo-detail');
  if (!wrap) return;
  wrap.innerHTML = '<div class="empty">加载中...</div>';
  try {
    const memo = await api('/memo/' + state.detailId);
    const data = await api('/memo/' + state.detailId + '/comments');
    renderDetail(memo, data.comments);
  } catch (e) {
    wrap.innerHTML = '<div class="empty">' + esc(e.message) + '</div>';
  }
}

function commentHtml(c) {
  const isOwn = state.user && c.creator && c.creator.id === state.user.id;
  return `
  <div class="comment" view-image>
    ${avatarHtml(c.creator)}
    <div class="comment-main">
      <div class="comment-head">
        <span class="memo-author">${esc(c.creator ? (c.creator.nickname || c.creator.username) : '未知用户')}</span>
        <span class="memo-time">${relTime(c.createdTs)}</span>
        ${isOwn ? `<button class="menu-btn" data-delcomment="${c.id}" title="删除评论">${IC.trash}</button>` : ''}
      </div>
      <div class="comment-content">${esc(c.content)}</div>
    </div>
  </div>`;
}

function renderDetail(memo, comments) {
  const wrap = $('#memo-detail');
  if (!wrap) return;
  const commentForm = '<div class="comment-form">' +
      '<div class="comment-form-id">' +
        (state.user
          ? avatarHtml(state.user) + '<span>' + esc(state.user.nickname || state.user.username) + '</span>'
          : '<span class="anon-id">' + avatarHtml({ avatarUrl: MOMO_AVATAR }) + '<span>匿名(momo)评论</span></span>') +
      '</div>' +
      '<textarea id="comment-input" placeholder="写下你的评论..."></textarea>' +
      '<div class="comment-form-actions">' +
        (state.user ? '<label class="anon-check"><input type="checkbox" id="comment-anon"> 匿名</label>' : '') +
        '<button class="btn btn-primary" id="comment-send">发表评论</button>' +
      '</div>' +
    '</div>';
  wrap.innerHTML = `
    <div class="detail-head">
      <button class="btn btn-outline" id="detail-back" style="height:32px;font-size:13px">← 返回</button>
      ${memo.link ? `<a class="detail-link" href="${esc(memo.link)}" target="_blank" rel="noopener">${IC.link} 永久链接</a>` : ''}
    </div>
    <div class="memo-detail-card">${memoCard(memo)}</div>
    <div class="comments-section">
      <h2>评论（${comments.length}）</h2>
      <div id="comment-list">
        ${comments.length ? comments.map(commentHtml).join('') : '<div class="empty">还没有评论，来抢沙发吧！</div>'}
      </div>
      ${commentForm}
    </div>`;
  $('#detail-back').addEventListener('click', () => { history.pushState({}, '', '/'); state.detailId = null; renderApp(); if (state.scope === 'home') loadMemos(true); });
  const send = $('#comment-send');
  if (send) send.addEventListener('click', submitComment);
  const ci = $('#comment-input');
  if (ci) ci.addEventListener('keydown', (e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') submitComment(); });
  const cl = $('#comment-login');
  if (cl) cl.addEventListener('click', (e) => { e.preventDefault(); renderAuthView('login'); });
}

async function submitComment() {
  const input = $('#comment-input');
  const content = input ? input.value.trim() : '';
  if (!content) { toast('评论内容不能为空。', true); return; }
  try {
    const anonEl = document.getElementById('comment-anon');
    const anon = !state.user || (anonEl ? anonEl.checked : false);
    const body = { content };
    if (anon) body.anonymous = true;
    await api('/memo/' + state.detailId + '/comments', { method: 'POST', body });
    await loadDetail();
    toast('评论已发布');
  } catch (err) { toast(err.message, true); }
}

async function deleteCommentUI(id) {
  try {
    await api('/comment/' + id, { method: 'DELETE' });
    await loadDetail();
    toast('评论已删除');
  } catch (err) { toast(err.message, true); }
}
