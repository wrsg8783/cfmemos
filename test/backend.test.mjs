// End-to-end backend test: simulates D1 + KV and drives worker.fetch
const fs = await import('fs');
const workerMod = await import('file:///Users/liboning/memos-cf/src/worker.js');
const worker = workerMod.default;

// ---------- minimal in-memory SQL engine ----------
class Table { constructor(cols) { this.cols = cols; this.rows = []; this.nextId = 1; } }
const db = {};
function table(name, cols) { if (!db[name]) db[name] = new Table(cols); return db[name]; }
table('users', ['id','username','nickname','password','salt','role','email','api_key','avatar_url','created_ts','updated_ts']);
table('memos', ['id','uid','content','visibility','pinned','created_ts','updated_ts']);
table('tags', ['id','uid','name','created_ts']);
table('comments', ['id','memo_id','uid','content','created_ts']);
table('verifications', ['id','email','purpose','code','expires_ts','used','created_ts']);
const kvStore = new Map();

function parseWhere(whereSql, args) {
  const conds = [];
  const re = /(?:AND\s+)?([a-z_]+)\s*(=|LIKE|IN\s*\(([^)]*)\))/g;
  let m;
  while ((m = re.exec(whereSql)) && /\S/.test(m[0]) && m[0].trim() !== '1=1') {
    const col = m[1], op = m[2].trim();
    if (op === 'IN') { const n = m[3].split('?').length - 1; conds.push({ col, op, vals: args.splice(0, n) }); }
    else conds.push({ col, op, val: args.shift() });
  }
  return conds;
}
function matches(row, conds) {
  for (const c of conds) {
    const rv = String(row[c.col]);
    if (c.op === '=' && rv !== String(c.val)) return false;
    if (c.op === 'LIKE' && !new RegExp('^' + String(c.val).replace(/%/g, '.*') + '$').test(rv)) return false;
    if (c.op === 'IN' && !c.vals.map(String).includes(rv)) return false;
  }
  return true;
}
const adapt = (row) => (row ? { ...row } : row);

const DB = {
  prepare(sql) {
    const bound = [];
    return {
      bind(...a) { bound.push(...a); return this; },
      async run() {
        const args = bound.slice();
        if (/^INSERT INTO users/i.test(sql)) { const t=db.users; let row; if(args.length===9){ row={id:t.nextId++,username:args[0],nickname:args[1],password:args[2],salt:args[3],role:args[4],email:args[5]||'',avatar_url:args[6]||'',created_ts:args[7],updated_ts:args[8]}; } else { row={id:t.nextId++,username:args[0],nickname:args[1],password:args[2],salt:args[3],role:args[4],email:args[5]||'',avatar_url:'',created_ts:args[6],updated_ts:args[7]}; } t.rows.push(row); return { meta:{last_row_id:row.id} }; }
        if (/^INSERT INTO memos/i.test(sql)) { const t=db.memos; const row={id:t.nextId++,uid:args[0],content:args[1],visibility:args[2],pinned:0,ip:args[3]||'',ip_location:args[4]||'',device:args[5]||'',created_ts:args[6],updated_ts:args[7]}; t.rows.push(row); return { meta:{last_row_id:row.id} }; }
        if (/INSERT OR IGNORE INTO tags/i.test(sql)) { const t=db.tags; if(!t.rows.some(r=>r.uid===args[0]&&r.name===args[1])) t.rows.push({id:t.nextId++,uid:args[0],name:args[1],created_ts:args[2]}); return { meta:{last_row_id:1} }; }
        if (/^INSERT INTO comments/i.test(sql)) { const t=db.comments; t.rows.push({id:t.nextId++,memo_id:args[0],uid:args[1],content:args[2],created_ts:args[3]}); return { meta:{last_row_id: t.rows[t.rows.length-1].id} }; }
        if (/^INSERT INTO verifications/i.test(sql)) { const t=db.verifications; t.rows.push({id:t.nextId++,email:args[0],purpose:args[1],code:args[2],expires_ts:args[3],used:0,created_ts:args[4]}); return { meta:{last_row_id:1} }; }
        if (/^UPDATE verifications SET used = 1/i.test(sql)) { for(const r of db.verifications.rows) if(r.email===args[0]&&r.purpose===args[1]) r.used=1; return { meta:{} }; }
        if (/^UPDATE users/i.test(sql)) { const id=String(args[args.length-1]); const u=db.users.rows.find(r=>String(r.id)===id); if (/password/i.test(sql)) { u.password=args[0]; u.salt=args[1]; u.updated_ts=args[2]; } else if (/api_key/i.test(sql)) { u.api_key=args[0]; } else { u.nickname=args[0]; u.avatar_url=args[1]; u.updated_ts=args[2]; } return { meta:{} }; }
        if (/^UPDATE memos/i.test(sql)) { const id=String(args[args.length-1]); for(const r of db.memos.rows) if(String(r.id)===id){ if(args.length===4){r.content=args[0];r.visibility=args[1];r.updated_ts=args[2];} else {r.pinned=args[0];r.updated_ts=args[1];} } return { meta:{} }; }
        if (/^DELETE FROM memos/i.test(sql)) { db.memos.rows=db.memos.rows.filter(r=>String(r.id)!==String(args[0])); return { meta:{} }; }
        if (/^DELETE FROM comments/i.test(sql)) { db.comments.rows=db.comments.rows.filter(r=>String(r.id)!==String(args[0])); return { meta:{} }; }
        if (/^DELETE FROM tags/i.test(sql)) { db.tags.rows=db.tags.rows.filter(r=>r.uid!==args[0]); return { meta:{} }; }
        throw new Error('unhandled run: '+sql);
      },
      async first() {
        const args = bound.slice();
        if (/^SELECT \* FROM users WHERE username = \?/.test(sql)) return adapt(db.users.rows.find(r=>r.username===args[0]));
        if (/^SELECT \* FROM users WHERE api_key = \?/.test(sql)) return adapt(db.users.rows.find(r=>r.api_key===args[0]));
        if (/^SELECT \* FROM users WHERE id = \?/.test(sql)) return adapt(db.users.rows.find(r=>r.id===args[0]));
        if (/^SELECT id FROM users WHERE username = \?/.test(sql)) { const r=db.users.rows.find(x=>x.username===args[0]); return r?{id:r.id}:null; }
        if (/^SELECT \* FROM memos WHERE id = \?/.test(sql)) return adapt(db.memos.rows.find(r=>String(r.id)===String(args[0])));
        if (/^SELECT COUNT\(\*\) as c FROM users/.test(sql)) return { c: db.users.rows.length };
        if (/^SELECT id FROM users WHERE email = \?/.test(sql)) { const r = db.users.rows.find(x=>x.email===args[0]); return r?{id:r.id}:null; }
        if (/^SELECT \* FROM comments WHERE id = \?/.test(sql)) return adapt(db.comments.rows.find(r=>String(r.id)===String(args[0])));
        if (/^SELECT \* FROM verifications/.test(sql)) {
          const r = db.verifications.rows.filter(x=>x.email===args[0]&&x.purpose===args[1]&&x.code===args[2]&&x.used===0).slice().reverse()[0];
          return adapt(r);
        }
        if (/^SELECT COUNT\(\*\) as c FROM memos/.test(sql)) { const conds=parseWhere(sql,args); return { c: db.memos.rows.filter(r=>matches(r,conds)).length }; }
        throw new Error('unhandled first: '+sql);
      },
      async all() {
        const args = bound.slice();
        if (/^SELECT \* FROM users/.test(sql)) { return { results: db.users.rows.map(adapt) }; }
        if (/^SELECT \* FROM memos/.test(sql)) {
          const conds=parseWhere(sql,args);
          let rows=db.memos.rows.filter(r=>matches(r,conds)).slice();
          if(/ORDER BY pinned DESC, created_ts DESC/.test(sql)) rows.sort((a,b)=>(b.pinned-a.pinned)||(b.created_ts-a.created_ts));
          const lim=/LIMIT (\d+) OFFSET (\d+)/.exec(sql); if(lim) rows=rows.slice(Number(lim[2]),Number(lim[2])+Number(lim[1]));
          return { results: rows.map(adapt) };
        }
        if (/^SELECT \* FROM comments/.test(sql)) { const rows=db.comments.rows.filter(r=>String(r.memo_id)===String(args[0])).slice().sort((a,b)=>a.created_ts-b.created_ts); return { results: rows.map(adapt) }; }
        if (/^SELECT name FROM tags WHERE uid = \? ORDER BY name/.test(sql)) { const uid=args[0]; return { results: db.tags.rows.filter(r=>r.uid===uid).map(r=>({name:r.name})) }; }
        if (/^SELECT name FROM tags/.test(sql)) { const q=/name IN \(([^)]*)\)/.exec(sql); const n=q[1].split('?').length-1; const vals=args.slice(1,1+n).map(String); const uid=args[0]; return { results: db.tags.rows.filter(r=>r.uid===uid&&vals.includes(r.name)).map(r=>({name:r.name})) }; }
        throw new Error('unhandled all: '+sql);
      },
    };
  },
};

const env = {
  DB,
  SESSIONS: { async put(k,v){kvStore.set(k,v);}, async get(k){return kvStore.get(k)||null;}, async delete(k){kvStore.delete(k);} },
  ASSETS: { async fetch(r){ return new Response('asset',{status:200}); } },
  ADMIN_EMAIL: 'bcihal@qq.com',
  UPLOAD_URL: 'https://admin.oopss.top/upload',
};

// Directly seed a verification code (bypasses SMTP in tests)
function seedCode(email, purpose, code, expiresInSec = 600) {
  db.verifications.rows.push({ id: db.verifications.nextId++, email, purpose, code, expires_ts: Math.floor(Date.now()/1000)+expiresInSec, used: 0, created_ts: Math.floor(Date.now()/1000) });
}

// Mock the Vaptcha server-side validation endpoint
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const urlStr = typeof input === 'string' ? input : String((input && input.url) || '');
  if (urlStr.includes('vaptcha.com/v2/validate')) {
    return new Response(JSON.stringify({ success: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  return realFetch(input, init);
};

let pass=0, fail=0;
function check(name, cond){ if(cond){pass++;console.log('  PASS '+name);} else {fail++;console.log('  FAIL '+name);} }

async function call(path, { method='GET', token='', body }={}) {
  const headers = {};
  if (token) headers['Authorization']='Bearer '+token;
  let payload;
  if (body){ headers['Content-Type']='application/json'; payload=JSON.stringify(body); }
  return worker.fetch(new Request('http://localhost'+path,{method,headers,body:payload}), env);
}

console.log('--- auth ---');
let r = await call('/api/auth/register',{method:'POST',body:{username:'alice',password:'secret123',nickname:'Alice',captcha:'test'}});
let d = await r.json();
check('register returns token+user ('+r.status+')', r.status===201 && d.token && d.user.username==='alice');
const token=d.token;

r = await call('/api/auth/register',{method:'POST',body:{username:'alice',password:'xxxxxx',captcha:'test'}});
check('duplicate register rejected', r.status===409);

r = await call('/api/auth/login',{method:'POST',body:{username:'alice',password:'wrong',captcha:'test'}});
check('bad login rejected', r.status===401);

r = await call('/api/auth/login',{method:'POST',body:{username:'alice',password:'secret123',captcha:'test'}});
d = await r.json();
check('good login works', r.status===200 && !!d.token);

r = await call('/api/auth/me',{token}); d = await r.json();
check('me with token', r.status===200 && d.user.username==='alice');
check('first user is ADMIN', d.isAdmin===true && d.user.role==='ADMIN' && d.user.email==='bcihal@qq.com');

r = await call('/api/auth/me');
check('me without token 401', r.status===401);

r = await call('/api/auth/apikey',{method:'POST',token}); d=await r.json();
check('generate api key', r.status===200 && !!d.apiKey);
const apiKey=d.apiKey;
r = await call('/api/auth/me',{token:apiKey}); d=await r.json();
check('api key authenticates', r.status===200 && d.user.username==='alice');

console.log('--- memos ---');
r = await call('/api/memos',{method:'POST',token,body:{content:'First #memo hello **world**',visibility:'PUBLIC'}});
d = await r.json();
check('create memo ('+r.status+')', r.status===201 && d.id && d.tags.includes('memo'));
const memoId=d.id;

r = await call('/api/memos',{method:'POST',token,body:{content:''}});
check('empty memo rejected', r.status===400);

r = await call('/api/memos',{token}); d=await r.json();
check('list memos', r.status===200 && d.memos.length===1 && d.total===1);

r = await call('/api/memos?tag=memo',{token}); d=await r.json();
check('filter by tag', r.status===200 && d.memos.length===1);

r = await call('/api/memos?keyword=world',{token}); d=await r.json();
check('search keyword', d.memos.length===1);

r = await call('/api/memo/'+memoId+'/pin',{method:'POST',token}); d=await r.json();
check('pin memo', r.status===200 && d.pinned===true);

r = await call('/api/memo/'+memoId,{method:'PATCH',token,body:{content:'Edited content'}}); d=await r.json();
check('edit memo', r.status===200 && d.content==='Edited content');

// second user registers directly (no email verification / captcha)
r = await call('/api/auth/register',{method:'POST',body:{username:'bob',password:'bobpass1',nickname:'Bob'}});
d = await r.json();
check('register ok + not admin', r.status===201 && d.user.username==='bob' && d.isAdmin===false);
r = await call('/api/auth/login',{method:'POST',body:{username:'bob',password:'bobpass1'}});
const bobToken=(await r.json()).token;
r = await call('/api/memos?scope=PUBLIC',{token:bobToken}); d=await r.json();
check('bob sees alice public memo', r.status===200 && d.memos.some(m=>m.id===memoId));

// anonymous (logged-out) users can browse public memos
r = await call('/api/memos?scope=PUBLIC'); d=await r.json();
check('anonymous can browse public memos', r.status===200 && d.memos.some(m=>m.id===memoId));

// private memos are hidden from others / explore
r = await call('/api/memos',{method:'POST',token,body:{content:'private only',visibility:'PRIVATE'}});
d = await r.json();
const privateId=d.id;
r = await call('/api/memos?scope=PUBLIC',{token:bobToken}); d=await r.json();
check('private memo hidden from others', r.status===200 && !d.memos.some(m=>m.id===privateId));

// admins can query every memo site-wide via the API (incl. other users' private memos)
r = await call('/api/memos',{method:'POST',token:bobToken,body:{content:'bob private',visibility:'PRIVATE'}});
d = await r.json();
const bobPrivateId = d.id;
r = await call('/api/memos?scope=ALL',{token}); d=await r.json();
check('admin sees all site memos (scope=ALL)', r.status===200 && d.memos.some(m=>m.id===bobPrivateId) && d.memos.some(m=>m.id===privateId));
r = await call('/api/memos?scope=ALL',{token:bobToken});
check('non-admin scope=ALL forbidden', r.status===403);
r = await call('/api/v1/memos',{token}); d=await r.json();
check('admin v1 lists all site memos', r.status===200 && d.memos.some(m=>m.name==='memos/'+bobPrivateId));

r = await call('/api/memo/'+memoId,{method:'PATCH',token:bobToken,body:{content:'hack'}});
check('cross-user edit forbidden', r.status===403);

r = await call('/api/memo/'+memoId,{method:'DELETE',token});
check('delete memo', r.status===200);

r = await call('/api/memos',{token}); d=await r.json();
check('public memo removed, private remains', d.memos.length===1 && d.memos[0].content==='private only');

console.log('--- memos v1 API ---');
// v1 signin (plain -> v1 mapping)
r = await call('/api/v1/auth/signin',{method:'POST',body:{username:'alice',password:'secret123'}});
d = await r.json();
check('v1 signin -> name users/N + token', r.status===200 && d.name && d.name.startsWith('users/') && !!d.token);
const v1token = d.token;

r = await call('/api/v1/workspace/profile',{token:v1token});
check('v1 workspace profile', r.status===200 && !!r);

r = await call('/api/v1/memos',{method:'POST',token:v1token,body:{content:'v1 memo #v1 hello'}});
d = await r.json();
check('v1 create memo', r.status===200 && d.name && d.name.startsWith('memos/'));
const v1memoName = d.name;

r = await call('/api/v1/memos',{token:v1token}); d=await r.json();
check('v1 list memos', r.status===200 && Array.isArray(d.memos) && d.memos.length>=1);

r = await call('/api/v1/tags',{token:v1token}); d=await r.json();
check('v1 tags', r.status===200 && Array.isArray(d.tags) && d.tags.includes('v1'));

r = await call('/api/v1/memos/'+v1memoName.replace('memos/','')+'/action/pin',{method:'POST',token:v1token}); d=await r.json();
check('v1 pin memo', r.status===200 && d.pinned===true);

r = await call('/api/v1/memos/'+v1memoName.replace('memos/',''),{method:'DELETE',token:v1token});
check('v1 delete memo', r.status===200);

// Memos v1 API compatibility additions
r = await call('/api/v1/instance/profile'); d = await r.json();
check('v1 instance profile (public)', r.status===200 && d.instanceUrl && d.needsSetup===false);
r = await call('/api/v1/auth/me',{token:v1token}); d=await r.json();
check('v1 auth/me', r.status===200 && d.name==='users/1');
r = await call('/api/v1/users',{token:v1token}); d=await r.json();
check('v1 list users', r.status===200 && Array.isArray(d.users) && d.users.length>=1);

// comments + memo link
r = await call('/api/memos',{method:'POST',token,body:{content:'public for comments',visibility:'PUBLIC'}}); d = await r.json();
const cmMemoId = d.id;
check('memo response includes link', r.status===201 && !!d.link && d.link.includes('/m/'+cmMemoId));
r = await call('/api/memo/'+cmMemoId+'/comments',{method:'POST',token:bobToken,body:{content:'nice post!'}}); d = await r.json();
check('bob comments on memo', r.status===201 && d.creator.username==='bob');
const commentId = d.id;
r = await call('/api/memo/'+cmMemoId+'/comments'); d = await r.json();
check('anonymous can read comments on public memo', r.status===200 && d.comments.length===1);
r = await call('/api/memo/'+cmMemoId,{token}); d = await r.json();
check('get single memo returns link', r.status===200 && !!d.link);
r = await call('/api/comment/'+commentId,{method:'DELETE',token:bobToken});
check('delete own comment', r.status===200);

// anonymous posting (momo)
r = await call('/api/memos',{method:'POST',body:{content:'anonymous memo #anon',anonymous:true}}); d = await r.json();
check('anonymous memo create (no token)', r.status===201 && d.creator && d.creator.nickname==='momo'); 
const anonMemoId = d.id;
const anonMemoAvatar = d.creator && d.creator.avatarUrl;
check('anonymous memo avatar is momo', r.status===201 && anonMemoAvatar==='https://jsd.oopss.top/uploads/2026/08110001.webp');
check('anonymous memo is public', r.status===201 && d.visibility==='PUBLIC');
r = await call('/api/memos?scope=PUBLIC'); d = await r.json();
check('anonymous memo visible in public plaza', r.status===200 && d.memos.some(m=>m.id===anonMemoId));
// anonymous comment on the earlier public memo (need a public memo id)
r = await call('/api/memo/'+cmMemoId+'/comments',{method:'POST',body:{content:'anon comment!',anonymous:true}}); d = await r.json();
check('anonymous comment (no token)', r.status===201 && d.creator && d.creator.nickname==='momo');

console.log('\n'+pass+' passed, '+fail+' failed');
process.exit(fail?1:0);
