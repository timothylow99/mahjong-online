/* 四人麻将联机服务器：房间、发牌、判定、计分、电脑玩家、计时全部在服务器上运行 */
const http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto');
const {WebSocketServer}=require('ws');
const E=require('./engine.js');
const PORT=process.env.PORT||3000,PUB=path.join(__dirname,'public');
const TYPES={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.ico':'image/x-icon'};

const server=http.createServer((req,res)=>{
  let p=decodeURIComponent((req.url||'/').split('?')[0]);
  if(p==='/health'){res.writeHead(200);return res.end('ok')}
  if(p==='/')p='/index.html';
  const f=path.join(PUB,path.normalize(p));
  if(!f.startsWith(PUB)){res.writeHead(403);return res.end()}
  fs.readFile(f,(e,d)=>{if(e){res.writeHead(404);return res.end('not found')}
    res.writeHead(200,{'Content-Type':TYPES[path.extname(f)]||'application/octet-stream','Cache-Control':'no-cache'});res.end(d)});
});

const wss=new WebSocketServer({server,path:'/ws',maxPayload:16*1024});
const rooms=new Map();      // code -> room
const pidRoom=new Map();    // pid -> code
const LOBBY=['sit','stand','addAI','clear','auto','start','next','restart','chat'];
const clean=s=>String(s||'').replace(/[\u0000-\u001f<>]/g,'').trim().slice(0,12);

function newCode(){const A='ABCDEFGHJKLMNPQRSTUVWXYZ';for(;;){let c='';for(let i=0;i<4;i++)c+=A[crypto.randomInt(A.length)];if(!rooms.has(c))return c}}
function seatOf(room,pid){return room.st.seats.findIndex(x=>x&&x.uid===pid)}

/* 每个玩家只看得到自己的牌 */
function view(room,pid){
  const st=room.st,me=seatOf(room,pid),v=Object.assign({},st),open=st.phase==='end'||st.phase==='over';
  delete v.seqs;delete v.chatTs;delete v.taunt;
  if(st.hands&&!open)v.hands=st.hands.map((h,i)=>i===me?h:h.map(()=>'?'));
  if(st.wall)v.wall=new Array(st.wall.length).fill(0);
  if(st.claims){const c={opts:{},resp:{}};if(st.claims.rob)c.rob=st.claims.rob;if(me>=0){if(st.claims.opts[me])c.opts[me]=st.claims.opts[me];if(st.claims.resp[me])c.resp[me]=st.claims.resp[me]}v.claims=c}
  if(st.turn!==me&&!open)v.drawn=null;
  if(st.ban&&st.ban.seat!==me)v.ban=null;
  return v;
}
function send(ws,o){if(ws.readyState===1)ws.send(JSON.stringify(o))}
function names(room){const n={};for(const [pid,m] of room.members)n[pid]=m.name;return n}
function online(room){const o={};for(const [pid,m] of room.members)o[pid]=!!m.ws;return o}
function broadcast(room){const nm=names(room),on=online(room),now=Date.now();
  for(const [pid,m] of room.members)if(m.ws)send(m.ws,{t:'room',code:room.code,owner:room.owner,names:nm,online:on,now,st:view(room,pid)})}

function attach(room,ws){const pid=ws.pid;
  const old=pidRoom.get(pid);if(old&&old!==room.code)detach(ws,true);
  let m=room.members.get(pid);if(!m){m={name:ws.name||'玩家',ws:null};room.members.set(pid,m)}
  if(m.ws&&m.ws!==ws){try{send(m.ws,{t:'kicked'});m.ws.close()}catch(e){}}
  m.ws=ws;m.name=ws.name||m.name;pidRoom.set(pid,room.code);ws.code=room.code;
  const s=seatOf(room,pid);if(s>=0&&room.st.seats[s].dc){room.st.seats[s].dc=false;room.st.seats[s].ai=false}
  if(!room.owner||!room.members.get(room.owner))room.owner=pid;
  broadcast(room);
}
function detach(ws,leaving){const code=ws.code,room=code&&rooms.get(code);ws.code=null;if(!room)return;
  const pid=ws.pid,m=room.members.get(pid);if(!m||m.ws!==ws&&!leaving)return;
  const s=seatOf(room,pid),st=room.st;
  if(leaving){if(st.phase==='lobby'){if(s>=0)st.seats[s]=null;room.members.delete(pid);pidRoom.delete(pid)}else{m.ws=null;if(s>=0&&!st.seats[s].ai){st.seats[s].ai=true;st.seats[s].dc=true}}}
  else{m.ws=null;if(s>=0&&st.phase!=='lobby'&&!st.seats[s].ai){st.seats[s].ai=true;st.seats[s].dc=true}}
  if(room.owner===pid){for(const [p2,m2] of room.members)if(m2.ws&&p2!==pid){room.owner=p2;break}}
  broadcast(room);
}

wss.on('connection',ws=>{
  ws.pid=null;ws.name='玩家';ws.code=null;ws.alive=true;let bucket=30,last=Date.now();
  ws.on('pong',()=>ws.alive=true);
  ws.on('message',raw=>{
    const now=Date.now();bucket=Math.min(30,bucket+(now-last)/100);last=now;if(--bucket<0)return;
    let m;try{m=JSON.parse(raw)}catch(e){return}if(!m||typeof m.t!=='string')return;
    if(m.t==='hello'){if(typeof m.pid!=='string'||!/^[A-Za-z0-9]{8,40}$/.test(m.pid))return send(ws,{t:'err',m:'身份无效，请刷新页面'});
      ws.pid=m.pid;ws.name=clean(m.name)||'玩家';send(ws,{t:'hi',now});
      const code=pidRoom.get(ws.pid),room=code&&rooms.get(code);if(room)attach(room,ws);return}
    if(!ws.pid)return;
    if(m.t==='name'){ws.name=clean(m.name)||'玩家';const room=ws.code&&rooms.get(ws.code);if(room){const mm=room.members.get(ws.pid);if(mm)mm.name=ws.name;broadcast(room)}return}
    if(m.t==='create'){const code=newCode();const room={code,owner:ws.pid,members:new Map(),st:E.newGame([{uid:ws.pid,ai:false},null,null,null]),endAt:0,touched:now};rooms.set(code,room);attach(room,ws);return}
    if(m.t==='join'){const code=String(m.code||'').toUpperCase().trim(),room=rooms.get(code);if(!room)return send(ws,{t:'err',m:'找不到房间 '+code});attach(room,ws);return}
    if(m.t==='leave'){detach(ws,true);return}
    if(m.t==='act'){const room=ws.code&&rooms.get(ws.code);if(!room)return;const a=m.a,st=room.st;
      if(!a||typeof a!=='object'||typeof a.type!=='string')return;if(a.seat!==undefined&&!Number.isInteger(a.seat))return;
      let ok=false;
      if(LOBBY.includes(a.type))ok=E.lobbyStep(st,ws.pid,ws.pid===room.owner,a,now);
      else{const s=seatOf(room,ws.pid);if(s>=0)ok=E.step(st,s,a,now)===null}
      if(ok){room.touched=now;if(st.phase!=='end')room.endAt=0;broadcast(room)}else send(ws,{t:'nope'});return}
  });
  ws.on('close',()=>detach(ws,false));
});

/* 计时、电脑玩家、自动下一局 */
setInterval(()=>{const now=Date.now();
  for(const room of rooms.values()){const st=room.st;
    if(st.phase==='play'){let n=0;while(n<3&&E.hostTick(st,now))n++;if(n){room.touched=now;broadcast(room)}}
    if(st.phase==='end'){if(!room.endAt)room.endAt=now;else if(now-room.endAt>30000){E.lobbyStep(st,room.owner,true,{type:'next'},now);room.endAt=0;broadcast(room)}}
  }},250);
/* 心跳与清理：30 分钟没人连线的房间会被删除 */
setInterval(()=>{const now=Date.now();
  for(const ws of wss.clients){if(!ws.alive){ws.terminate();continue}ws.alive=false;try{ws.ping()}catch(e){}}
  for(const [code,room] of rooms){const any=[...room.members.values()].some(m=>m.ws);if(!any&&now-room.touched>30*60*1000){rooms.delete(code);for(const pid of room.members.keys())if(pidRoom.get(pid)===code)pidRoom.delete(pid)}}
},20000);

server.listen(PORT,()=>console.log('麻将服务器已启动：http://localhost:'+PORT));
