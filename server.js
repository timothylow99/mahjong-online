/* 四人麻将联机服务器：房间、发牌、判定、计分、电脑玩家、计时全部在服务器上运行 */
const http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto'),zlib=require('zlib');
const {WebSocketServer}=require('ws');
const E=require('./engine.js');
const PORT=process.env.PORT||3000,PUB=path.join(__dirname,'public');
const TYPES={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.ico':'image/x-icon','.webmanifest':'application/manifest+json','.json':'application/json'};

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
    members:[...room.members].map(([pid,m])=>({pid,name:m.name,vid:m.vid})),watch:[...(room.watch||[])],st})};room.snapSeq=(room.snapSeq||0)+1}catch(e){console.log('snap fail',e.message);return}}
  for(const m of room.members.values())if(m.ws&&m.snapSeq!==room.snapSeq){m.snapSeq=room.snapSeq;send(m.ws,{t:'snap',code:room.code,ts:room.snap.ts,d:room.snap.d})}}
function restoreRoom(d){if(!SK)return{err:'off'};let o;try{o=unseal(d)}catch(e){return{err:'bad'}}
  if(!o||o.v!==1||!o.code||!o.st||Date.now()-o.ts>24*3600*1000)return{err:'old'};if(rooms.has(o.code))return{ok:1,code:o.code,already:1};
  const now=Date.now(),room={code:o.code,pw:o.pw||'',pwBad:[],known:new Set(o.known||[]),owner:o.owner,members:new Map(),st:o.st,endAt:0,touched:now,watch:new Set(o.watch||[]),restoredAt:now};
  for(const x of o.members||[]){if(!x||!x.pid)continue;room.members.set(x.pid,{name:x.name||'玩家',ws:null,vid:x.vid||newVid(),gen:0,mic:false,off:now});if(!pidRoom.has(x.pid))pidRoom.set(x.pid,o.code)}
  (room.st.seats||[]).forEach(x=>{if(x&&x.uid)x.dc=true});rooms.set(o.code,room);console.log('[restore] room',o.code,'phase',room.st.phase,'hand',room.st.handNo);return{ok:1,code:o.code}}
function broadcast(room){autoSeat(room);const nm=names(room),on=online(room),vc=voice(room),now=Date.now(),ow=vidOf(room,room.owner);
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
  ws.on('message',(raw,isBin)=>{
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
    if(m.t==='hello'){if(typeof m.pid!=='string'||!/^[A-Za-z0-9]{8,40}$/.test(m.pid))return send(ws,{t:'err',m:'身份无效，请刷新页面'});
      ws.pid=m.pid;ws.name=clean(m.name)||'玩家';
      const code=pidRoom.get(ws.pid),room=code&&rooms.get(code);if(room&&!canWatch(room,ws.pid)){room.members.delete(ws.pid);pidRoom.delete(ws.pid);send(ws,{t:'hi',now,room:null});return send(ws,{t:'err',m:'观战室满了（最多 2 人观战）'})}
      send(ws,{t:'hi',now,room:room?code:null});if(room)attach(room,ws);return}
    if(!ws.pid)return;
    if(m.t==='name'){ws.name=clean(m.name)||'玩家';const room=ws.code&&rooms.get(ws.code);if(room){const mm=room.members.get(ws.pid);if(mm)mm.name=ws.name;broadcast(room)}return}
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
  });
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
