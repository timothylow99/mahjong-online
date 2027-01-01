/* 四人麻将联机服务器：房间、发牌、判定、计分、电脑玩家、计时全部在服务器上运行 */
const http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto'),zlib=require('zlib');
let SITE_V='';try{SITE_V=(fs.readFileSync(path.join(__dirname,'public','index.html'),'utf8').match(/const DV='([^']+)'/)||[])[1]||''}catch(e){}/* 网页版本：旧网页连上来会知道要更新 */
const {WebSocketServer}=require('ws');
const E=require('./engine.js');
const PORT=process.env.PORT||3000,PUB=path.join(__dirname,'public');
const TYPES={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.ico':'image/x-icon','.webmanifest':'application/manifest+json','.json':'application/json'};

/* ===== 帐号与战绩：用户名+密码登录，每一局的结果存进资料库（Neon Postgres，DATABASE_URL）。没设 DATABASE_URL 就维持旧的不用登录 ===== */
let DB=null;
if(process.env.DATABASE_URL){try{const {Pool}=require('pg');DB=new Pool({connectionString:process.env.DATABASE_URL,max:5,idleTimeoutMillis:30000,connectionTimeoutMillis:15000});DB.on('error',e=>console.log('[db] idle error',e.message))}catch(e){console.log('[db] 无法载入 pg：',e.message);DB=null}}
const dq=(s,a)=>DB.query(s,a);
let dbReady=null;
function dbInit(){if(!DB)return Promise.resolve();return dbReady||(dbReady=(async()=>{await dq(`create table if not exists users(id serial primary key,uname text not null,uname_l text unique not null,pw text not null,created timestamptz default now(),last_login timestamptz,disabled boolean default false);
create table if not exists sessions(th text primary key,uid int not null references users(id) on delete cascade,created timestamptz default now(),expires timestamptz not null);
create table if not exists games(id text primary key,room text,started timestamptz default now(),updated timestamptz default now(),players jsonb);
create table if not exists hands(id bigserial primary key,game_id text references games(id),hand_no int,played timestamptz default now(),data jsonb not null);
create table if not exists hand_players(hand_id bigint not null references hands(id) on delete cascade,uid int not null references users(id),seat int,score int,primary key(hand_id,uid));
create index if not exists hp_uid on hand_players(uid,hand_id);create index if not exists hands_game on hands(game_id);`);console.log('[db] 资料库就绪')})().catch(e=>{console.log('[db] 初始化失败',e.message);dbReady=null;throw e}))}
if(DB)dbInit().catch(()=>{});
const sha=s=>crypto.createHash('sha256').update(s).digest('hex');
function hashPw(p){const salt=crypto.randomBytes(16).toString('hex');return new Promise((ok,no)=>crypto.scrypt(p,salt,64,(e,k)=>e?no(e):ok('s1$'+salt+'$'+k.toString('hex'))))}
function checkPw(p,stored){const [,salt,h]=String(stored).split('$');if(!salt||!h)return Promise.resolve(false);return new Promise(ok=>crypto.scrypt(p,salt,64,(e,k)=>{if(e)return ok(false);const b=Buffer.from(h,'hex');ok(b.length===k.length&&crypto.timingSafeEqual(b,k))}))}
const UNAME_RE=/^[\p{L}\p{N}_]{2,16}$/u;
const sessCache=new Map();
async function newSession(uid){const tok=crypto.randomBytes(32).toString('hex');await dq('insert into sessions(th,uid,expires) values($1,$2,now()+interval \'180 days\')',[sha(tok),uid]);return tok}
async function authToken(tok){if(!DB||typeof tok!=='string'||!/^[0-9a-f]{64}$/.test(tok))return null;const th=sha(tok),c=sessCache.get(th);if(c&&c.t>Date.now())return c.u;
  try{await dbInit();const r=await dq('select u.id,u.uname,u.disabled from sessions s join users u on u.id=s.uid where s.th=$1 and s.expires>now()',[th]);const u=r.rows[0]&&!r.rows[0].disabled?{id:r.rows[0].id,name:r.rows[0].uname}:null;
    sessCache.set(th,{u,t:Date.now()+5*60000});return u}catch(e){console.log('[db] auth',e.message);return c?c.u:null}}
function dropSessions(uid){for(const [k,c] of sessCache)if(c.u&&c.u.id===uid)sessCache.delete(k);return dq('delete from sessions where uid=$1',[uid])}
/* 每打完一局就记一笔（存进资料库失败会排队重试） */
const recQ=[];let recBusy=false;
function recordHands(room){if(!DB)return;const h=room.st.hist||[];if(room.recN===undefined)room.recN=h.length;if(h.length<room.recN){room.recN=0;room.gameId=null}
  while(room.recN<h.length){const e=h[room.recN++];if(!room.gameId)room.gameId=room.code+'-'+Date.now().toString(36);
    const seats=room.st.seats.map(x=>x&&x.uid&&/^u\d+$/.test(x.uid)?+x.uid.slice(1):null);
    const names=room.st.seats.map((x,i)=>{if(!x)return '';if(x.uid){const m=room.members.get(x.uid);return m?m.name:'玩家'}return '电脑'+'甲乙丙丁'[x.n!=null?x.n:i]});
    recQ.push({gid:room.gameId,room:room.code,n:e.n,data:Object.assign({names},e),seats,names,tries:0})}
  recFlush()}
async function recFlush(){if(recBusy||!recQ.length)return;recBusy=true;
  try{await dbInit();while(recQ.length){const j=recQ[0];
    await dq('insert into games(id,room,players) values($1,$2,$3) on conflict(id) do update set updated=now(),players=$3',[j.gid,j.room,JSON.stringify(j.names)]);
    const r=await dq('insert into hands(game_id,hand_no,data) values($1,$2,$3) returning id',[j.gid,j.n,JSON.stringify(j.data)]);
    for(let s=0;s<4;s++)if(j.seats[s])await dq('insert into hand_players(hand_id,uid,seat,score) select $1,$2,$3,$4 where exists(select 1 from users where id=$2) on conflict do nothing',[r.rows[0].id,j.seats[s],s,Math.round((j.data.pay||[])[s]||0)]);
    recQ.shift()}}
  catch(e){console.log('[db] 记录失败，稍后重试',e.message);const j=recQ[0];if(j&&++j.tries>50)recQ.shift();setTimeout(()=>{recBusy=false;recFlush()},15000);return}
  recBusy=false}
async function userStats(uid){
  const t=(await dq(`select coalesce(sum(hp.score),0)::int total,count(*)::int hands,
     count(*) filter (where exists(select 1 from jsonb_array_elements(h.data->'win') w where (w->>'s')::int=hp.seat))::int wins,
     count(*) filter (where (h.data->>'self')<>'true' and (h.data->>'from')::int=hp.seat and jsonb_array_length(coalesce(h.data->'win','[]'))>0)::int fang
     from hand_players hp join hands h on h.id=hp.hand_id where hp.uid=$1`,[uid])).rows[0];
  const days=(await dq(`select to_char(h.played at time zone 'Asia/Kuala_Lumpur','YYYY-MM-DD') d,sum(hp.score)::int score,count(*)::int hands from hand_players hp join hands h on h.id=hp.hand_id where hp.uid=$1 group by 1 order by 1 desc limit 90`,[uid])).rows;
  const games=(await dq(`select g.id,g.room,g.players,min(h.played) started,max(h.played) ended,sum(hp.score)::int score,count(*)::int hands from hand_players hp join hands h on h.id=hp.hand_id join games g on g.id=h.game_id where hp.uid=$1 group by g.id order by max(h.played) desc limit 100`,[uid])).rows;
  return {total:t.total,hands:t.hands,wins:t.wins,fang:t.fang,days,games}}
const RANGE_SQL={all:'true',today:"(h.played at time zone 'Asia/Kuala_Lumpur')::date=(now() at time zone 'Asia/Kuala_Lumpur')::date",week:"h.played>now()-interval '7 days'",month:"h.played>now()-interval '30 days'"};
async function playerBoard(range){const rg=RANGE_SQL[range]?range:'all';
  return (await dq(`with x as (select hp.uid,hp.score,hp.seat,h.data,h.played from hand_players hp join hands h on h.id=hp.hand_id where ${RANGE_SQL[rg]})
   select u.id,u.uname name,coalesce(sum(x.score),0)::int total,count(x.uid)::int hands,
   count(x.uid) filter (where exists(select 1 from jsonb_array_elements(coalesce(x.data->'win','[]')) w where (w->>'s')::int=x.seat))::int wins,
   count(x.uid) filter (where coalesce(x.data->>'self','')<>'true' and (x.data->>'from')::int=x.seat and jsonb_array_length(coalesce(x.data->'win','[]'))>0)::int fang,
   max(x.played) last
   from users u left join x on x.uid=u.id where not u.disabled group by u.id ${rg==='all'?'':'having count(x.uid)>0'} order by (count(x.uid)>0) desc,total desc,hands desc,u.id limit 500`)).rows}
async function gameHands(uid,gid){return (await dq(`select h.hand_no n,h.played,h.data,hp.seat,hp.score from hand_players hp join hands h on h.id=hp.hand_id where hp.uid=$1 and h.game_id=$2 order by h.id`,[uid,gid])).rows}
function readJSON(req,max=20000){return new Promise(ok=>{let b='';req.on('data',c=>{b+=c;if(b.length>max)req.destroy()});req.on('end',()=>{try{ok(JSON.parse(b))}catch(e){ok(null)}});req.on('error',()=>ok(null))})}
function jres(res,code,o){res.writeHead(code,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(o))}
const bearer=req=>{const a=String(req.headers.authorization||'');return a.startsWith('Bearer ')?a.slice(7):''};
const failMap=new Map();
async function apiAuth(p,req,res,ip){
  if(p==='/api/config')return jres(res,200,{login:!!DB});
  if(!DB)return jres(res,404,{err:'没有开启帐号功能'});
  if(p==='/api/register'||p==='/api/login'){if(req.method!=='POST')return jres(res,405,{err:'method'});
    if(!diagRate('auth:'+ip,30,1))return jres(res,429,{err:'尝试太多次，请等一分钟再试'});
    const b=await readJSON(req);const u=String(b&&b.u||'').trim(),pw=String(b&&b.p||'');
    if(!UNAME_RE.test(u))return jres(res,400,{err:'用户名要 2–16 个字，只能用中文、英文、数字或底线'});
    if(pw.length<6||pw.length>64)return jres(res,400,{err:'密码要 6–64 个字'});
    try{await dbInit()}catch(e){return jres(res,503,{err:'资料库暂时连不上，请稍后再试'})}
    const ul=u.toLowerCase();
    if(p==='/api/register'){const h=await hashPw(pw);let r;try{r=await dq('insert into users(uname,uname_l,pw,last_login) values($1,$2,$3,now()) returning id,uname',[u,ul,h])}catch(e){if(e.code==='23505')return jres(res,409,{err:'这个用户名已经有人用了'});console.log('[db] register',e.message);return jres(res,500,{err:'注册失败，请再试一次'})}
      const tok=await newSession(r.rows[0].id);return jres(res,200,{token:tok,user:{id:r.rows[0].id,name:r.rows[0].uname}})}
    const f=failMap.get(ul);if(f&&f.n>=8&&Date.now()-f.t<15*60000)return jres(res,429,{err:'密码错太多次，请 15 分钟后再试'});
    const r=await dq('select id,uname,pw,disabled from users where uname_l=$1',[ul]);const row=r.rows[0];
    const good=row?await checkPw(pw,row.pw):(await hashPw(pw),false);
    if(!good){const x=failMap.get(ul)||{n:0,t:Date.now()};if(Date.now()-x.t>15*60000){x.n=0;x.t=Date.now()}x.n++;failMap.set(ul,x);return jres(res,401,{err:'用户名或密码不对'})}
    if(row.disabled)return jres(res,403,{err:'这个帐号已被停用，请联系管理员'});
    failMap.delete(ul);await dq('update users set last_login=now() where id=$1',[row.id]);const tok=await newSession(row.id);return jres(res,200,{token:tok,user:{id:row.id,name:row.uname}})}
  const u=await authToken(bearer(req));
  if(p==='/api/logout'){if(u){const th=sha(bearer(req));sessCache.delete(th);await dq('delete from sessions where th=$1',[th]).catch(()=>{})}return jres(res,200,{ok:1})}
  if(!u)return jres(res,401,{err:'请先登录'});
  if(p==='/api/me')return jres(res,200,{user:u});
  const qs=new URL(req.url,'http://x').searchParams;
  const tuid=()=>{const v=qs.get('uid');return v&&/^\d{1,9}$/.test(v)?+v:u.id};
  if(p==='/api/players')return jres(res,200,{range:RANGE_SQL[qs.get('range')]?qs.get('range'):'all',players:await playerBoard(qs.get('range'))});
  if(p==='/api/stats'){const id=tuid();const r=(await dq('select id,uname from users where id=$1 and not disabled',[id])).rows[0];if(!r)return jres(res,404,{err:'找不到这个玩家'});
    return jres(res,200,Object.assign({id:r.id,name:r.uname},await userStats(r.id)))}
  if(p==='/api/game'){const gid=String(qs.get('id')||'').slice(0,60);return jres(res,200,{hands:await gameHands(tuid(),gid)})}
  return jres(res,404,{err:'not found'})}
/* ===== 管理页（用 DIAG_KEY 保护）：看全部玩家、战绩，重设密码、停用帐号 ===== */
function formBody(req){return new Promise(ok=>{let b='';req.on('data',c=>{b+=c;if(b.length>8000)req.destroy()});req.on('end',()=>ok(new URLSearchParams(b)));req.on('error',()=>ok(new URLSearchParams()))})}
const ADM_CSS=`body{font:14px/1.5 -apple-system,"PingFang SC","Microsoft YaHei",sans-serif;margin:0;background:#f6f3ee;color:#222}header{background:#3a1a0a;color:#ffe9b0;padding:14px 18px}h1{margin:0;font-size:20px}header a{color:#ffe9b0}
main{padding:14px 18px}table{border-collapse:collapse;width:100%;background:#fff;margin:8px 0 18px}td,th{border-top:1px solid #eee;padding:6px 8px;text-align:left;vertical-align:top}th{background:#faf7f2;font-weight:600}
.pos{color:#1e8449;font-weight:700}.neg{color:#c0392b;font-weight:700}.card{display:inline-block;background:#fff;border:1px solid #e5dccd;border-radius:10px;padding:8px 14px;margin:0 8px 8px 0}.card b{font-size:20px}
form{display:inline}.delf{display:block;margin-top:4px}.danger{color:#fff;background:#c0392b;border:1px solid #a93226;border-radius:4px}button,input{font:inherit}input[type=text]{width:110px}.muted{color:#888;font-size:12px}`;
const sc=n=>`<span class="${n>0?'pos':n<0?'neg':''}">${n>0?'+':''}${n}</span>`;
const TKL=ts=>ts?new Date(ts).toLocaleString('zh-CN',{timeZone:'Asia/Kuala_Lumpur',hour12:false,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}):'—';
function statsHTML(s,link){return `<div><span class="card">总积分 <b>${sc(s.total)}</b></span><span class="card">打了 <b>${s.hands}</b> 局</span><span class="card">胡牌 <b>${s.wins}</b> 次</span><span class="card">放枪 <b>${s.fang}</b> 次</span></div>
 <h3>每天</h3><table><tr><th>日期</th><th>局数</th><th>当天输赢</th></tr>${s.days.map(d=>`<tr><td>${H(d.d)}</td><td>${d.hands}</td><td>${sc(d.score)}</td></tr>`).join('')||'<tr><td>还没有记录</td></tr>'}</table>
 <h3>每一场</h3><table><tr><th>时间</th><th>房间</th><th>同桌</th><th>局数</th><th>这场输赢</th><th></th></tr>${s.games.map(g=>`<tr><td>${TKL(g.started)}</td><td>${H(g.room)}</td><td>${H((g.players||[]).filter(Boolean).join('、'))}</td><td>${g.hands}</td><td>${sc(g.score)}</td><td>${link?`<a href="${link(g.id)}">每局明细</a>`:''}</td></tr>`).join('')||'<tr><td>还没有记录</td></tr>'}</table>`}
function handsHTML(rows){return `<table><tr><th>局</th><th>时间</th><th>结果</th><th>每家输赢</th><th>这局我</th></tr>${rows.map(r=>{const d=r.data||{},nm=d.names||[],w=(d.win||[]);
  const res=w.length?w.map(x=>`${H(nm[x.s]||'?')} ${x.tai}台`).join('、')+(d.self?' 自摸':d.from!=null?` · ${H(nm[d.from]||'?')} 放枪`:''):(d.t==='zha'?'诈胡':'流局');
  return `<tr><td>${H(d.w||'')} 第${r.n}局</td><td>${TKL(r.played)}</td><td>${res}</td><td>${(d.pay||[]).map((p,i)=>`${H(nm[i]||'')} ${sc(Math.round(p))}`).join('　')}</td><td>${sc(r.score)}</td></tr>`}).join('')||'<tr><td>没有记录</td></tr>'}</table>`}
async function adminRoute(p,req,res,u){
  const page=(title,body)=>{res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Robots-Tag':'noindex'});res.end(`<!DOCTYPE html><html lang="zh"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${H(title)}</title><style>${ADM_CSS}</style></head><body>${body}</body></html>`)};
  if(!DIAG_KEY){res.writeHead(503,{'Content-Type':'text/plain; charset=utf-8'});return res.end('还没设定管理密码：请在 Render 的 Environment 加上 DIAG_KEY')}
  if(req.method==='POST'){const f=await formBody(req);if(!keyOK(f.get('key'))){res.writeHead(403,{'Content-Type':'text/plain; charset=utf-8'});return res.end('密码不对')}
    if(!DB){res.writeHead(503);return res.end('no db')}const uid=+f.get('uid'),k=encodeURIComponent(f.get('key'));let msg='';
    if(p==='/admin/reset'){const np=String(f.get('pw')||'');if(np.length<6||np.length>64)msg='新密码要 6–64 个字';else{await dq('update users set pw=$1 where id=$2',[await hashPw(np),uid]);await dropSessions(uid);msg='已重设密码，他要用新密码重新登录'}}
    if(p==='/admin/rename'){const r=(await dq('select uname from users where id=$1',[uid])).rows[0];const nn=String(f.get('name')||'').normalize('NFC').trim();
      if(!r)msg='找不到这个玩家';
      else if(!UNAME_RE.test(nn))msg='新用户名不合格式：2–16 个字，只能用中文、英文、数字或底线';
      else if(nn===r.uname)msg='新旧用户名一样，没有改';
      else{try{await dq('update users set uname=$1,uname_l=$2 where id=$3',[nn,nn.toLowerCase(),uid]);
          for(const c of sessCache.values())if(c.u&&c.u.id===uid)c.u.name=nn;
          for(const ws of wss.clients)if(ws.user&&ws.user.id===uid){ws.user.name=nn;ws.name=nn;send(ws,{t:'me',user:ws.user});const room=ws.code&&rooms.get(ws.code),mm=room&&room.members.get(ws.pid);if(mm){mm.name=nn;broadcast(room)}}
          for(const room of rooms.values()){const mm=room.members.get('u'+uid);if(mm&&mm.name!==nn){mm.name=nn;broadcast(room)}}
          msg='已把「'+r.uname+'」改名为「'+nn+'」，他用新名字和原本的密码登录'}
        catch(e){msg=e.code==='23505'?'「'+nn+'」已经有人用了，换一个':'改名失败：'+e.message}}}
    if(p==='/admin/delete'){const r=(await dq('select uname from users where id=$1',[uid])).rows[0];
      if(!r)msg='找不到这个玩家（可能已经删掉了）';
      else if(String(f.get('confirm')||'').trim()!==r.uname)msg='没有删除：确认栏要输入完全一样的用户名「'+r.uname+'」';
      else{await dropSessions(uid);const n=(await dq('delete from hand_players where uid=$1',[uid])).rowCount;await dq('delete from users where id=$1',[uid]);msg='已永久删除 '+r.uname+(n?'（清掉他 '+n+' 局的记录）':'')+'，这个用户名可以重新注册'}}
    if(p==='/admin/toggle'){const r=await dq('update users set disabled=not disabled where id=$1 returning disabled',[uid]);await dropSessions(uid);msg=r.rows[0]&&r.rows[0].disabled?'已停用':'已恢复'}
    res.writeHead(303,{Location:'/admin?key='+k+'&msg='+encodeURIComponent(msg)});return res.end()}
  if(!keyOK(u.searchParams.get('key'))){res.writeHead(403,{'Content-Type':'text/plain; charset=utf-8'});return res.end('密码不对')}
  const key=u.searchParams.get('key'),k=encodeURIComponent(key),top=`<header><h1>🀄 玩家管理</h1><div><a href="/admin?key=${k}">全部玩家</a> · <a href="/diag?key=${k}">问题回报</a></div></header>`;
  if(!DB)return page('玩家管理',top+'<main>还没开启帐号功能：请在 Render 的 Environment 加上 DATABASE_URL（Neon 的连接码）。</main>');
  await dbInit();
  if(p==='/admin/user'){const uid=+u.searchParams.get('uid');const r=(await dq('select id,uname from users where id=$1',[uid])).rows[0];if(!r)return page('找不到',top+'<main>找不到这个玩家</main>');
    const s=await userStats(uid);return page(r.uname+' 的战绩',top+`<main><h2>${H(r.uname)} 的战绩</h2>${statsHTML(s,gid=>`/admin/game?key=${k}&uid=${uid}&gid=${encodeURIComponent(gid)}`)}</main>`)}
  if(p==='/admin/game'){const uid=+u.searchParams.get('uid'),gid=u.searchParams.get('gid')||'';const r=(await dq('select uname from users where id=$1',[uid])).rows[0];
    return page('每局明细',top+`<main><h2>${H(r?r.uname:'')} · 房间 ${H(gid.split('-')[0])} 每局明细</h2><p><a href="/admin/user?key=${k}&uid=${uid}">← 回到 ${H(r?r.uname:'')} 的战绩</a></p>${handsHTML(await gameHands(uid,gid))}</main>`)}
  const rows=(await dq(`select u.id,u.uname,u.created,u.last_login,u.disabled,coalesce(sum(hp.score),0)::int total,count(hp.hand_id)::int hands from users u left join hand_players hp on hp.uid=u.id group by u.id order by total desc,u.id`)).rows;
  const msg=u.searchParams.get('msg');
  return page('玩家管理',top+`<main>${msg?`<p class="card">${H(msg)}</p>`:''}<p>共 ${rows.length} 位玩家（按总积分排）</p><table><tr><th>用户名</th><th>总积分</th><th>局数</th><th>注册</th><th>最后登录</th><th>状态</th><th>管理</th></tr>
   ${rows.map(r=>`<tr><td><a href="/admin/user?key=${k}&uid=${r.id}">${H(r.uname)}</a></td><td>${sc(r.total)}</td><td>${r.hands}</td><td class="muted">${TKL(r.created)}</td><td class="muted">${TKL(r.last_login)}</td><td>${r.disabled?'<span class="neg">已停用</span>':'正常'}</td>
   <td><form method="post" action="/admin/reset"><input type="hidden" name="key" value="${H(key)}"><input type="hidden" name="uid" value="${r.id}"><input type="text" name="pw" placeholder="新密码" minlength="6" maxlength="64" required> <button>重设密码</button></form>
   <form method="post" action="/admin/toggle" onsubmit="return confirm('确定吗？')"><input type="hidden" name="key" value="${H(key)}"><input type="hidden" name="uid" value="${r.id}"> <button>${r.disabled?'恢复':'停用'}</button></form>
   <form method="post" action="/admin/rename" class="delf"><input type="hidden" name="key" value="${H(key)}"><input type="hidden" name="uid" value="${r.id}"><input type="text" name="name" placeholder="新用户名" maxlength="16" autocomplete="off" required> <button>改名</button></form>
   <form method="post" action="/admin/delete" class="delf"><input type="hidden" name="key" value="${H(key)}"><input type="hidden" name="uid" value="${r.id}"><input type="text" name="confirm" placeholder="打用户名确认" autocomplete="off" required> <button class="danger">永久删除</button></form></td></tr>`).join('')||'<tr><td>还没有人注册</td></tr>'}</table></main>`)}
/* ===== 问题回报：手机自动传回来的错误/声音/网络记录，存最近 1000 条；/diag?key=密码 可以看 ===== */
const DIAG=[],DIAG_KEY=process.env.DIAG_KEY||'',ipHits=new Map();
const DF=['ts','type','msg','x','v','dev','br','os','pwa','mic','el','sess','ac','room','name','ph','snd'];
function addDiag(items,ip){if(!Array.isArray(items))return;const now=Date.now();
  for(const it of items.slice(0,20)){if(!it||typeof it!=='object')continue;const r={at:now,ip:String(ip||'').slice(-12)};
    for(const k of DF){let x=it[k];if(x===undefined||x===null)continue;if(typeof x==='object')x=JSON.stringify(x);r[k]=typeof x==='boolean'||typeof x==='number'?x:String(x).slice(0,k==='x'?900:300)}
    if(!r.type)continue;DIAG.push(r);if(r.type!=='info'&&r.type!=='health')console.log('[diag]',r.type,r.dev,r.br,r.v,r.msg,r.x||'')}
  if(DIAG.length>1000)DIAG.splice(0,DIAG.length-1000)}
/* 每个人/每个网址每分钟最多收 40 条，防止有人乱送把真正的问题挤掉 */
function diagRate(key,max,inc){const now=Date.now(),h=ipHits.get(key)||{t:now,n:0};if(now-h.t>60000){h.t=now;h.n=0}const room=Math.max(0,max-h.n);h.n+=inc||1;ipHits.set(key,h);return room}
setInterval(()=>{const now=Date.now();for(const [k,h] of ipHits)if(now-h.t>120000)ipHits.delete(k)},60000);
const H=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function keyOK(k){if(!DIAG_KEY||typeof k!=='string')return false;const a=Buffer.from(k),b=Buffer.from(DIAG_KEY);return a.length===b.length&&crypto.timingSafeEqual(a,b)}
function diagPage(q){const type=q.get('type')||'',list=DIAG.filter(r=>!type||r.type===type).slice(-400).reverse();
  const T=ts=>new Date(ts).toLocaleString('zh-CN',{timeZone:'Asia/Kuala_Lumpur',hour12:false,month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'});
  const day=DIAG.filter(r=>Date.now()-r.at<86400000),cnt={},devs={};for(const r of day){cnt[r.type]=(cnt[r.type]||0)+1;if(r.type==='info'){const d=r.dev+' '+r.br+(r.pwa?'（主画面App）':'');devs[d]=(devs[d]||0)+1}}
  const NM={error:'程序出错',sound:'声音问题',mic:'麦克风',net:'网络',report:'玩家回报',info:'进房间',health:'声音统计'};
  const k=encodeURIComponent(q.get('key'));
  const tabs=['',...Object.keys(NM)].map(t=>`<a class="${t===type?'on':''}" href="/diag?key=${k}${t?'&type='+t:''}">${t?NM[t]:'全部'}${t&&cnt[t]?' ('+cnt[t]+')':''}</a>`).join('');
  const rows=list.map(r=>`<tr class="t-${H(r.type)}"><td>${H(T(r.ts||r.at))}</td><td>${H(NM[r.type]||r.type)}</td><td><b>${H(r.msg)}</b>${r.x?`<div class="x">${H(r.x)}</div>`:''}</td><td>${H(r.name)}<div class="x">房 ${H(r.room)} · ${H(r.ph)}</div></td><td>${H(r.dev)} ${H(r.os)}<div class="x">${H(r.br)}${r.pwa?' · 主画面App':''}</div></td><td>${H(r.v)}<div class="x">麦:${r.mic?'开':'关'} · ${r.el?'小音档':'直接播'} · 声音:${H(r.ac)}${r.sess?' · '+H(r.sess):''}</div></td></tr>`).join('');
  return `<!DOCTYPE html><html lang="zh"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>麻将 · 问题回报</title><style>
body{font:14px/1.5 -apple-system,"PingFang SC","Microsoft YaHei",sans-serif;margin:0;background:#f6f3ee;color:#222}header{background:#3a1a0a;color:#ffe9b0;padding:14px 18px}h1{margin:0;font-size:20px}
.sum{display:flex;flex-wrap:wrap;gap:8px;padding:12px 18px}.card{background:#fff;border:1px solid #e5dccd;border-radius:10px;padding:8px 12px}.card b{font-size:18px}
nav{padding:0 18px 8px;display:flex;gap:6px;flex-wrap:wrap}nav a{padding:4px 10px;border-radius:14px;background:#fff;border:1px solid #ddd;color:#333;text-decoration:none}nav a.on{background:#3a1a0a;color:#fff}
table{border-collapse:collapse;width:100%;background:#fff}td{border-top:1px solid #eee;padding:6px 8px;vertical-align:top}.x{color:#888;font-size:12px;word-break:break-all}
tr.t-error td:nth-child(2),tr.t-sound td:nth-child(2){color:#c0392b;font-weight:700}tr.t-report td:nth-child(2){color:#8e44ad;font-weight:700}tr.t-info,tr.t-health{opacity:.7}
@media(max-width:700px){td:nth-child(6){display:none}}</style></head><body><header><h1>🀄 问题回报</h1><div>最近 24 小时 · 服务器重启或重新部署后会清空 · 时间为马来西亚时间</div></header>
<div class="sum"><div class="card">进房间 <b>${cnt.info||0}</b></div><div class="card">程序出错 <b>${cnt.error||0}</b></div><div class="card">声音问题 <b>${cnt.sound||0}</b></div><div class="card">网络 <b>${cnt.net||0}</b></div><div class="card">玩家回报 <b>${cnt.report||0}</b></div></div>
<div class="sum">${Object.entries(devs).sort((a,b)=>b[1]-a[1]).map(([d,n])=>`<div class="card">${H(d)} <b>${n}</b></div>`).join('')||'<div class="card">还没有人进房间</div>'}</div>
<nav>${tabs}</nav><table>${rows||'<tr><td>还没有记录</td></tr>'}</table></body></html>`}
const server=http.createServer((req,res)=>{
  let u,p;try{u=new URL(req.url||'/','http://x');p=decodeURIComponent(u.pathname)}catch(e){res.writeHead(400);return res.end()}
  if(p==='/health'){res.writeHead(200);return res.end('ok')}
  if(p.startsWith('/api/')){const ip=(req.headers['x-forwarded-for']||req.socket.remoteAddress||'').split(',')[0].trim();apiAuth(p,req,res,ip).catch(e=>{console.log('[api]',e.message);try{jres(res,500,{err:'服务器出错，请再试一次'})}catch(_){}});return}
  if(p==='/admin'||p.startsWith('/admin/')){adminRoute(p,req,res,u).catch(e=>{console.log('[admin]',e.message);try{res.writeHead(500);res.end('error')}catch(_){}});return}
  if(p==='/restore'&&req.method==='POST'){const ip=(req.headers['x-forwarded-for']||req.socket.remoteAddress||'').split(',')[0].trim();let body='';
    req.on('data',c=>{body+=c;if(body.length>3e6)req.destroy()});req.on('end',()=>{let r={err:'rate'};if(diagRate('rs:'+ip,20,1)){try{r=restoreRoom(JSON.parse(body).d)}catch(e){r={err:'bad'}}}
      res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(r))});return}
  if(p==='/diag'&&req.method==='POST'){const ip=(req.headers['x-forwarded-for']||req.socket.remoteAddress||'').split(',')[0].trim();let body='';
    req.on('data',c=>{body+=c;if(body.length>20000)req.destroy()});req.on('end',()=>{try{const it=JSON.parse(body).items;if(Array.isArray(it)){const n=diagRate('ip:'+ip,40,it.length);if(n)addDiag(it.slice(0,n),ip)}}catch(e){}res.writeHead(204);res.end()});return}
  if(p==='/diag'||p==='/diag.json'){
    if(!DIAG_KEY){res.writeHead(503,{'Content-Type':'text/plain; charset=utf-8'});return res.end('还没设定诊断密码：请在 Render 的 Environment 加上 DIAG_KEY')}
    if(!keyOK(u.searchParams.get('key'))){res.writeHead(403,{'Content-Type':'text/plain; charset=utf-8'});return res.end('密码不对')}
    if(p==='/diag.json'){res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});return res.end(JSON.stringify(DIAG))}
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Robots-Tag':'noindex'});return res.end(diagPage(u.searchParams))}
  if(p==='/')p='/index.html';
  const f=path.join(PUB,path.normalize(p));
  if(!f.startsWith(PUB)){res.writeHead(403);return res.end()}
  fs.readFile(f,(e,d)=>{if(e){res.writeHead(404);return res.end('not found')}
    res.writeHead(200,{'Content-Type':TYPES[path.extname(f)]||'application/octet-stream','Cache-Control':'no-cache'});res.end(d)});
});

const wss=new WebSocketServer({server,path:'/ws',maxPayload:16*1024});
const rooms=new Map();      // code -> room
const pidRoom=new Map();    // pid -> code
const LOBBY=['sit','stand','addAI','clear','start','next','restart','chat','roll','grab'];
/* 房间密码：只接受 4 个数字 */
const cleanPw=p=>{const v=String(p==null?'':p).trim();return /^[0-9]{4}$/.test(v)?v:null};
const clean=s=>[...String(s||'').replace(/[\u0000-\u001f<>]/g,'').trim()].slice(0,10).join('');

function newCode(){const A='ABCDEFGHJKLMNPQRSTUVWXYZ';for(;;){let c='';for(let i=0;i<4;i++)c+=A[crypto.randomInt(A.length)];if(!rooms.has(c))return c}}
function seatOf(room,pid){return room.st.seats.findIndex(x=>x&&x.uid===pid)}

/* 每个玩家只看得到自己的牌 */
function view(room,pid){
  const st=room.st,me=seatOf(room,pid),v=Object.assign({},st),open=st.phase==='end'||st.phase==='over';
  delete v.seqs;delete v.chatTs;delete v.taunt;delete v.hist;
  if(st.hands&&!open)v.hands=st.hands.map((h,i)=>i===me?h:h.map(()=>'?'));
  /* 开局补花补到的牌：只给本人看（画面要照实演补花） */
  if(st.startRep)v.startRep=st.startRep.map((r,i)=>i===me?r:[]);
  if(st.wall)v.wall=new Array(st.wall.length).fill(0);
  if(st.claims){const c={opts:{},resp:{}};if(st.claims.rob)c.rob=st.claims.rob;if(me>=0){if(st.claims.opts[me])c.opts[me]=st.claims.opts[me];if(st.claims.resp[me])c.resp[me]=st.claims.resp[me]}v.claims=c}
  if(st.turn!==me&&!open)v.drawn=null;
  if(st.ban&&st.ban.seat!==me)v.ban=null;
  if(st.pick)v.pick=E.pickView(st.pick);
  return v;
}
/* 观战室：没座位、在线的人就是观众，最多 2 人 */
const SPEC_MAX=2;
function specCount(room,except){let n=0;for(const [pid,m] of room.members)if(pid!==except&&m.ws&&seatOf(room,pid)<0)n++;return n}
function canWatch(room,pid){if(seatOf(room,pid)>=0)return true;if(room.st.phase==='lobby'&&room.st.seats.some(x=>!x))return true;return specCount(room,pid)<SPEC_MAX}
/* 某人的网络堵到积了 1MB 还没送出去 → 断掉让他自动重连，拿最新状态 */
function send(ws,o){if(ws.readyState!==1)return;if(ws.bufferedAmount>1e6){try{ws.terminate()}catch(e){}return}ws.send(JSON.stringify(o))}
/* 对外只用公开编号 vid，不把玩家的私密身份 pid 发给别人 */
const newVid=()=>crypto.randomBytes(6).toString('hex');
function vidOf(room,pid){const m=pid&&room.members.get(pid);return m?m.vid:pid}
function names(room){const n={};for(const m of room.members.values())n[m.vid]=m.name;return n}
function online(room){const o={};for(const m of room.members.values())o[m.vid]=!!m.ws;return o}
function voice(room){const v=[];for(const m of room.members.values())if(m.ws)v.push({v:m.vid,g:m.gen,mic:!!m.mic});return v}
/* 自动入座：还在等人时，有空位就让没主动选观战的人坐下（按进房先后）。按了「离座/去观战」或被房主请下来的人(m.watch)不会被拉回去 */
function autoSeat(room){const st=room.st;if(st.phase!=='lobby')return;
  const W=room.watch||new Set();for(const [pid,m] of room.members){if(!m.ws||W.has(pid)||seatOf(room,pid)>=0)continue;const i=st.seats.findIndex(x=>!x);if(i<0)break;E.lobbyStep(st,pid,pid===room.owner,{type:'sit',seat:i},Date.now())}}
/* ===== 不断局：每打完一局，把房间加密备份交给每个人的手机保管；服务器重启后由手机交回来恢复 =====
   用 Render 上设的密码（SNAP_KEY，没设就用 DIAG_KEY）加密 + 防篡改：玩家看不到里面的牌，也改不了积分 */
const SNAP_SECRET=process.env.SNAP_KEY||process.env.DIAG_KEY||'';
const SK=SNAP_SECRET?crypto.createHash('sha256').update('mj-snap|'+SNAP_SECRET).digest():null;
function seal(o){const iv=crypto.randomBytes(12),c=crypto.createCipheriv('aes-256-gcm',SK,iv);const ct=Buffer.concat([c.update(zlib.deflateRawSync(Buffer.from(JSON.stringify(o)))),c.final()]);return Buffer.concat([iv,c.getAuthTag(),ct]).toString('base64')}
function unseal(s){const b=Buffer.from(String(s),'base64');if(b.length<40)throw new Error('short');const d=crypto.createDecipheriv('aes-256-gcm',SK,b.subarray(0,12));d.setAuthTag(b.subarray(12,28));
  return JSON.parse(zlib.inflateRawSync(Buffer.concat([d.update(b.subarray(28)),d.final()]),{maxOutputLength:8e6}).toString())}
function snapRoom(room){if(!SK)return;const st=room.st;if(!['lobby','end','over'].includes(st.phase))return;
  const key=[st.phase,st.handNo,(st.scores||[]).join(),JSON.stringify(st.seats.map(x=>x&&(x.uid||(x.ai?'ai':'')))),room.owner,room.pw||'',(st.hist||[]).length].join('|');
  if(room.snapKey!==key){room.snapKey=key;try{room.snap={ts:Date.now(),d:seal({v:1,ts:Date.now(),code:room.code,pw:room.pw||'',owner:room.owner,known:[...(room.known||[])],
    members:[...room.members].map(([pid,m])=>({pid,name:m.name,vid:m.vid})),watch:[...(room.watch||[])],recN:room.recN,gameId:room.gameId,st})};room.snapSeq=(room.snapSeq||0)+1}catch(e){console.log('snap fail',e.message);return}}
  for(const m of room.members.values())if(m.ws&&m.snapSeq!==room.snapSeq){m.snapSeq=room.snapSeq;send(m.ws,{t:'snap',code:room.code,ts:room.snap.ts,d:room.snap.d})}}
function restoreRoom(d){if(!SK)return{err:'off'};let o;try{o=unseal(d)}catch(e){return{err:'bad'}}
  if(!o||o.v!==1||!o.code||!o.st||Date.now()-o.ts>24*3600*1000)return{err:'old'};if(rooms.has(o.code))return{ok:1,code:o.code,already:1};
  const now=Date.now(),room={code:o.code,pw:o.pw||'',pwBad:[],known:new Set(o.known||[]),owner:o.owner,members:new Map(),st:o.st,endAt:0,touched:now,watch:new Set(o.watch||[]),restoredAt:now,recN:o.recN,gameId:o.gameId};
  for(const x of o.members||[]){if(!x||!x.pid)continue;room.members.set(x.pid,{name:x.name||'玩家',ws:null,vid:x.vid||newVid(),gen:0,mic:false,off:now});if(!pidRoom.has(x.pid))pidRoom.set(x.pid,o.code)}
  (room.st.seats||[]).forEach(x=>{if(x&&x.uid)x.dc=true});rooms.set(o.code,room);console.log('[restore] room',o.code,'phase',room.st.phase,'hand',room.st.handNo);return{ok:1,code:o.code}}
function broadcast(room){autoSeat(room);try{recordHands(room)}catch(e){console.log('[rec]',e.message)}const nm=names(room),on=online(room),vc=voice(room),now=Date.now(),ow=vidOf(room,room.owner);
  for(const [pid,m] of room.members)if(m.ws){const st=view(room,pid);if(st.seats)st.seats=st.seats.map(x=>x&&x.uid?Object.assign({},x,{uid:vidOf(room,x.uid)}):x);
    const hl=(room.st.hist||[]).length;if(m.histN!==hl){m.histN=hl;send(m.ws,{t:'hist',h:room.st.hist||[]})}
    send(m.ws,{t:'room',code:room.code,locked:!!room.pw,pw:pid===room.owner?room.pw:undefined,owner:ow,me:m.vid,gen:m.gen,names:nm,online:on,voice:vc,now,st});
    if(room.restoredAt&&!m.toldRestore&&now-room.restoredAt<10*60*1000){m.toldRestore=1;send(m.ws,{t:'info',m:'服务器刚重新启动，已经帮大家回到上一局打完的时候，积分都在'})}}
  snapRoom(room)}

function attach(room,ws){const pid=ws.pid;if(room.known)room.known.add(pid);
  const old=pidRoom.get(pid);if(old&&old!==room.code)detach(ws,true);
  let m=room.members.get(pid);if(!m){m={name:ws.name||'玩家',ws:null,vid:newVid(),gen:0,mic:false};room.members.set(pid,m)}
  if(m.ws&&m.ws!==ws){try{send(m.ws,{t:'kicked'});m.ws.close()}catch(e){}}
  m.ws=ws;m.gen++;m.mic=false;m.histN=-1;m.name=ws.name||m.name;pidRoom.set(pid,room.code);ws.code=room.code;
  const s=seatOf(room,pid);if(s>=0&&room.st.seats[s].dc)room.st.seats[s].dc=false;
  if(!room.owner||!room.members.get(room.owner))room.owner=pid;
  broadcast(room);
}
function pickOwner(room,not){let o=null;for(const [p2,m2] of room.members)if(m2.ws&&p2!==not&&seatOf(room,p2)>=0){o=p2;break}
  if(!o)for(const [p2,m2] of room.members)if(m2.ws&&p2!==not){o=p2;break}if(o)room.owner=o}
function detach(ws,leaving){const code=ws.code,room=code&&rooms.get(code);ws.code=null;if(!room)return;
  const pid=ws.pid,m=room.members.get(pid);if(!m||m.ws!==ws&&!leaving)return;
  const s=seatOf(room,pid),st=room.st;
  m.mic=false;m.off=Date.now();
  if(leaving){if(st.phase==='lobby'||s<0){if(s>=0)st.seats[s]=null;room.members.delete(pid);pidRoom.delete(pid)}else{m.ws=null;if(s>=0)st.seats[s].dc=true}}
  else{m.ws=null;if(s>=0&&st.phase!=='lobby')st.seats[s].dc=true}
  if(room.owner===pid)pickOwner(room,pid);
  broadcast(room);
}

wss.on('connection',ws=>{
  ws.pid=null;ws.name='玩家';ws.code=null;ws.alive=true;let bucket=30,last=Date.now();
  ws.on('pong',()=>ws.alive=true);
  let rb=300,rl=Date.now();
  let ab=60,al=Date.now();
  /* 登录要查资料库（要等一下），这段时间收到的讯息先排队，查完再照顺序处理 */
  const onMsg=(raw,isBin)=>{
    if(ws.authQ){if(!isBin&&ws.authQ.length<50)ws.authQ.push(raw);return}
    const now=Date.now();
    /* 语音转发：点对点连不上时，声音经服务器转给指定的人。格式：[人数][每人6字节编号][声音数据] */
    if(isBin){ab=Math.min(60,ab+(now-al)/25);al=now;if(--ab<0)return;
      const room=ws.code&&rooms.get(ws.code),me=room&&room.members.get(ws.pid);if(!me||me.ws!==ws||!me.mic)return;
      const buf=Buffer.isBuffer(raw)?raw:Buffer.concat(raw),n=buf[0];if(!(n>=1&&n<=8)||buf.length<=1+6*n||buf.length>1+6*n+2400)return;
      const body=buf.subarray(1+6*n),out=Buffer.concat([Buffer.from(me.vid,'hex'),body]);
      for(let i=0;i<n;i++){const v=buf.subarray(1+6*i,7+6*i).toString('hex');for(const t of room.members.values())if(t.vid===v&&t.ws&&t!==me&&t.ws.readyState===1){if(t.ws.bufferedAmount<16000)t.ws.send(out,{binary:true});break}/* 对方网络塞车就丢掉这段声音，免得牌局资料排在声音后面 */}
      return}
    let m;try{m=JSON.parse(raw)}catch(e){return}if(!m||typeof m.t!=='string')return;
    /* 语音连线信令：只转发给同房间的指定玩家 */
    if(m.t==='rtc'){rb=Math.min(300,rb+(now-rl)/20);rl=now;if(--rb<0)return;
      const room=ws.code&&rooms.get(ws.code),me=room&&room.members.get(ws.pid);if(!me||me.ws!==ws||typeof m.to!=='string'||!m.d||typeof m.d!=='object')return;
      for(const t of room.members.values())if(t.vid===m.to&&t.ws&&t!==me){send(t.ws,{t:'rtc',from:me.vid,fg:me.gen,d:m.d});break}return}
    bucket=Math.min(30,bucket+(now-last)/100);last=now;if(--bucket<0)return;
    if(m.t==='mic'){const room=ws.code&&rooms.get(ws.code),me=room&&room.members.get(ws.pid);if(me&&me.ws===ws){me.mic=!!m.on;broadcast(room)}return}
    if(m.t==='diag'){if(!Array.isArray(m.items))return;if(!ws.__did)ws.__did=crypto.randomBytes(6).toString('hex');const n=diagRate('ws:'+(ws.pid||ws.__did),40,m.items.length);if(n)addDiag(m.items.slice(0,n),ws.pid);return}
    if(m.t==='hello'&&DB&&!m.__authed){ws.authQ=[];authToken(m.token).then(u=>{const q=ws.authQ||[];ws.authQ=null;ws.user=u||null;
        if(m.token&&!u)send(ws,{t:'badtoken'});
        const mm=Object.assign({},m,{__authed:1});if(u){mm.pid='u'+u.id;mm.name=u.name}onMsg(JSON.stringify(mm),false);for(const r of q)onMsg(r,false)});return}
    if(m.t==='hello'){if(!ws.user&&(typeof m.pid!=='string'||!/^[A-Za-z0-9]{8,40}$/.test(m.pid)))return send(ws,{t:'err',m:'身份无效，请刷新页面'});
      if(DB&&!ws.user&&/^u\d+$/.test(m.pid))return send(ws,{t:'err',m:'身份无效，请刷新页面'});
      ws.pid=ws.user?'u'+ws.user.id:m.pid;ws.name=ws.user?ws.user.name:(clean(m.name)||'玩家');if(ws.user)send(ws,{t:'me',user:ws.user});
      const code=pidRoom.get(ws.pid),room=code&&rooms.get(code);if(room&&!canWatch(room,ws.pid)){room.members.delete(ws.pid);pidRoom.delete(ws.pid);send(ws,{t:'hi',now,room:null,v:SITE_V});return send(ws,{t:'err',m:'观战室满了（最多 2 人观战）'})}
      send(ws,{t:'hi',now,room:room?code:null,v:SITE_V});if(room)attach(room,ws);return}
    if(!ws.pid)return;
    if(m.t==='name'){if(ws.user)return;ws.name=clean(m.name)||'玩家';const room=ws.code&&rooms.get(ws.code);if(room){const mm=room.members.get(ws.pid);if(mm)mm.name=ws.name;broadcast(room)}return}
    if(DB&&!ws.user&&(m.t==='create'||m.t==='join'))return send(ws,{t:'needlogin',m:'请先登录才能开房间或加入房间'});
    if(m.t==='create'){const code=newCode();const room={code,pw:cleanPw(m.pw),pwBad:[],known:new Set(),owner:ws.pid,members:new Map(),st:E.newGame([{uid:ws.pid,ai:false},null,null,null]),endAt:0,touched:now};rooms.set(code,room);attach(room,ws);return}
    if(m.t==='join'){const code=String(m.code||'').toUpperCase().trim(),room=rooms.get(code);if(!room)return send(ws,{t:'err',m:'找不到房间 '+code});
      /* 有密码的房间：新进来的人要输入房主给的密码（已经在房间里的人重连不用） */
      if(room.pw&&!room.members.has(ws.pid)&&!room.known.has(ws.pid)){if(typeof m.pw!=='string')return send(ws,{t:'needpw',code});
        room.pwBad=room.pwBad.filter(t=>now-t<60000);ws.pwBad=(ws.pwBad||[]).filter(t=>now-t<60000);
        if(ws.pwBad.length>=5||room.pwBad.length>=20)return send(ws,{t:'needpw',code,msg:'密码错太多次，请等一分钟再试'});
        if(m.pw.trim()!==room.pw){ws.pwBad.push(now);room.pwBad.push(now);return send(ws,{t:'needpw',code,msg:'密码不对，请再问房主'})}}
      if(!canWatch(room,ws.pid))return send(ws,{t:'err',m:'位子坐满了，观战室也满了（最多 2 人观战），请稍后再试'});
      attach(room,ws);return}
    if(m.t==='setpw'){const room=ws.code&&rooms.get(ws.code);if(!room||room.owner!==ws.pid)return;room.pw=cleanPw(m.pw);room.known=new Set(room.members.keys());broadcast(room);return}
    if(m.t==='leave'){detach(ws,true);return}
    /* 关掉页面：在等人的房间里直接让出座位；牌局中照旧保留座位（掉线处理） */
    if(m.t==='bye'){const room=ws.code&&rooms.get(ws.code);if(room&&(room.st.phase==='lobby'||seatOf(room,ws.pid)<0)){
      /* 关掉页面：先保留座位 5 秒（重新整理会马上回来），5 秒后还没回来才真的离开、让出位子 */
      const pid=ws.pid,code=ws.code,mm=room.members.get(pid);if(!mm||mm.ws!==ws)return;
      ws.code=null;mm.ws=null;mm.mic=false;mm.off=Date.now();broadcast(room);
      setTimeout(()=>{const r=rooms.get(code);if(!r)return;const x=r.members.get(pid);if(!x||x.ws)return;const s=seatOf(r,pid);
        if(r.st.phase!=='lobby'&&s>=0)return;if(s>=0)r.st.seats[s]=null;r.members.delete(pid);pidRoom.delete(pid);if(r.owner===pid)pickOwner(r,pid);broadcast(r)},5000)}return}
    if(m.t==='act'){const room=ws.code&&rooms.get(ws.code);if(!room)return;const a=m.a,st=room.st;
      if(!a||typeof a!=='object'||typeof a.type!=='string')return;if(a.seat!==undefined&&!Number.isInteger(a.seat))return;
      let ok=false;
      if(a.type==='stand'&&specCount(room,ws.pid)>=SPEC_MAX)return send(ws,{t:'err',m:'观战室满了（最多 2 人）'});
      if(a.type==='start'&&specCount(room)>SPEC_MAX)return send(ws,{t:'err',m:'有 '+specCount(room)+' 个人没坐下，观战室最多 2 人：请多出来的人先坐下或离开'});
      const clr=a.type==='clear'&&ws.pid===room.owner&&st.seats[a.seat]&&st.seats[a.seat].uid;
      if(LOBBY.includes(a.type)){ok=E.lobbyStep(st,ws.pid,ws.pid===room.owner,a,now);
        /* 记住谁主动观战（存在房间上，重新整理页面也不会忘） */
        const W=room.watch||(room.watch=new Set());
        if(ok&&a.type==='stand')W.add(ws.pid);
        if(ok&&a.type==='sit')W.delete(ws.pid);
        if(ok&&clr)W.add(clr)}
      else{const s=seatOf(room,ws.pid);if(s>=0)ok=E.step(st,s,a,now)===null}
      if(ok){room.touched=now;if(st.phase!=='end')room.endAt=0;broadcast(room)}else send(ws,{t:'nope'});return}
  };
  ws.on('message',onMsg);ws.__onMsg=onMsg;
  ws.on('close',()=>detach(ws,false));
});

/* 计时、电脑玩家、自动下一局 */
setInterval(()=>{const now=Date.now();
  for(const room of rooms.values()){const st=room.st;if(![...room.members.values()].some(m=>m.ws))continue;
    if(st.phase==='play'||st.phase==='pick'){let n=0;while(n<3&&E.hostTick(st,now))n++;if(n){room.touched=now;broadcast(room)}}
    if(st.phase==='end'&&[...room.members.values()].some(x=>x.ws)){if(!room.endAt)room.endAt=now;else if(now-room.endAt>30000){E.lobbyStep(st,room.owner,true,{type:'next'},now);room.endAt=0;broadcast(room)}}
  }},250);
/* 小心跳：房间里每 1.5 秒发一个很小的讯息，手机那边好几秒收不到就知道连线堵住了，会自己换新连线 */
setInterval(()=>{const hb=JSON.stringify({t:'hb'});for(const ws of wss.clients)if(ws.code&&ws.readyState===1&&ws.bufferedAmount<1e6)try{ws.send(hb)}catch(e){}},1500);
/* 心跳与清理：30 分钟没人连线的房间会被删除；等人的房间里离线超过 3 分钟的人会被请出座位 */
setInterval(()=>{const now=Date.now();
  for(const room of rooms.values()){if(room.st.phase!=='lobby')continue;let ch=false;
    for(const [pid,m] of [...room.members]){if(!m.ws&&m.off&&now-m.off>180000){const s=seatOf(room,pid);if(s>=0)room.st.seats[s]=null;room.members.delete(pid);if(pidRoom.get(pid)===room.code)pidRoom.delete(pid);ch=true}}
    if(ch){if(!room.members.get(room.owner)){room.owner=null;for(const [p2,m2] of room.members)if(m2.ws){room.owner=p2;break}}broadcast(room)}}
  for(const ws of wss.clients){if(!ws.alive){ws.terminate();continue}ws.alive=false;try{ws.ping()}catch(e){}}
  for(const [code,room] of rooms){const any=[...room.members.values()].some(m=>m.ws);if(!any&&now-room.touched>30*60*1000){rooms.delete(code);for(const pid of room.members.keys())if(pidRoom.get(pid)===code)pidRoom.delete(pid)}}
},20000);

server.listen(PORT,()=>console.log('麻将服务器已启动：http://localhost:'+PORT));
