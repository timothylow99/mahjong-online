/*ENGINE*/
const CLAIM_MS=15000,TURN_MS=30000,INTRO_MS=7400,RESERVE=14,YJ='s1';
const NUM='一二三四五六七八九',ZN='东南西北中发白',FN='梅兰菊竹',GN='春夏秋冬';
const TILE_RE=/^([mps][1-9]|z[1-7]|[fg][1-4])$/;
const isBonus=t=>t[0]==='f'||t[0]==='g';
function tname(t){const n=+t[1];switch(t[0]){case'm':return NUM[n-1]+'万';case'p':return NUM[n-1]+'筒';case's':return n===1?'幺鸡':NUM[n-1]+'条';case'z':return ZN[n-1];case'f':return FN[n-1];case'g':return GN[n-1]}return'?'}
function cmpT(a,b){const o='mpszfg';return o.indexOf(a[0])-o.indexOf(b[0])||a[1]-b[1]}
const sortT=a=>a.slice().sort(cmpT);
function shuffle(a){for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a}
function makeWall(){const w=[];for(const s of'mps')for(let n=1;n<=9;n++)for(let k=0;k<4;k++)w.push(s+n);for(let n=1;n<=7;n++)for(let k=0;k<4;k++)w.push('z'+n);for(let n=1;n<=4;n++)w.push('f'+n,'g'+n);return shuffle(w)}
function rm(arr,t,n=1){for(let k=0;k<n;k++){const i=arr.indexOf(t);if(i<0)return false;arr.splice(i,1)}return true}
const cnt=(arr,t)=>arr.filter(x=>x===t).length;
function addLog(st,e){st.log=(st.log||[]).concat([e]).slice(-8)}
function counts(ts){const c={};for(const t of ts)c[t]=(c[t]||0)+1;return c}
function canSets(c){const ks=Object.keys(c).filter(k=>c[k]>0).sort(cmpT);if(!ks.length)return[[]];const t=ks[0],res=[];
 if(c[t]>=3){c[t]-=3;for(const r of canSets(c))res.push([{k:'pung',t}].concat(r));c[t]+=3}
 if(t[0]!=='z'){const n=+t[1],b=t[0]+(n+1),d=t[0]+(n+2);if(n<=7&&c[b]>0&&c[d]>0){c[t]--;c[b]--;c[d]--;for(const r of canSets(c))res.push([{k:'chow',t}].concat(r));c[t]++;c[b]++;c[d]++}}
 return res}
function decomps(ts){const c=counts(ts),out=[];for(const p of Object.keys(c))if(c[p]>=2){c[p]-=2;for(const s of canSets(c))out.push({pair:p,sets:s});c[p]+=2}return out}
const ORPH=['m1','m9','p1','p9','s1','s9','z1','z2','z3','z4','z5','z6','z7'];
const isThirteen=t=>t.length===14&&ORPH.every(x=>t.includes(x))&&t.every(x=>ORPH.includes(x));
function canWin(t,mc){if(t.length!==14-3*mc)return false;if(!mc&&isThirteen(t))return true;return decomps(t).length>0}
const KINDS=[...'mps'].flatMap(s=>[1,2,3,4,5,6,7,8,9].map(n=>s+n)).concat([1,2,3,4,5,6,7].map(n=>'z'+n));
function tenpai(h,mc){return h.length===13-3*mc&&KINDS.some(t=>canWin(h.concat(t),mc))}
function waitsOf(h,mc){return h.length===13-3*mc?KINDS.filter(t=>canWin(h.concat(t),mc)):[]}
function nearWait(h,mc,t){return waitsOf(h,mc).some(w=>w[0]==='z'?t[0]==='z':w[0]===t[0]&&Math.abs(+w[1]-+t[1])<=1)}
const seatWind=(st,s)=>(s-st.dealer+4)%4+1;
const hval=(st,s,n)=>(n>=5?1:0)+(n===seatWind(st,s)?1:0)+(n===st.wind+1?1:0);
function price(T){const a=2**(Math.floor(T)+1),b=2**(Math.ceil(T)+1);return(a+b)/2}
/* 收一张花；凑成一套花杠（同季四张=暗杠，1234 不同花=明杠）时记一笔「花杠」，大家会听到喊「杠」 */
function addFlower(st,s,t,log){const a=flowerKongs(st.flowers[s]);st.flowers[s].push(t);if(log)addLog(st,[s,'补花 '+tname(t)]);const b=flowerKongs(st.flowers[s]);
 if(b.ak>a.ak)addLog(st,[s,'花杠（暗杠）']);else if(b.mk>a.mk)addLog(st,[s,'花杠（明杠）'])}
function drawTile(st,s,back){let fl=false;for(;;){if(st.wall.length<=RESERVE)return null;const t=back?st.wall.pop():st.wall.shift();if(isBonus(t)){addFlower(st,s,t,true);back=true;fl=true;continue}st.hands[s].push(t);st.repDraw=fl;return t}}
function startHand(st,now){const w=makeWall();
 Object.assign(st,{pause:null,startRep:[[],[],[],[]],wall:w,hands:[[],[],[],[]],melds:[[],[],[],[]],flowers:[[],[],[],[]],discards:[[],[],[],[]],front:[[],[],[],[]],first:[null,null,null,null],nd:[0,0,0,0],anyMeld:false,last:null,claims:null,result:null,phase:'play',kongDraw:false,log:[],ban:null});
 for(let i=0;i<4;i++){const s=(st.dealer+i)%4;for(let k=0;k<(i?13:14);k++)st.hands[s].push(w.shift())}
 for(let i=0;i<4;i++){const s=(st.dealer+i)%4,h=st.hands[s];let b;while((b=h.findIndex(isBonus))>=0){addFlower(st,s,h.splice(b,1)[0],false);const r=drawTile(st,s,true);if(r)st.startRep[s].push(r)}}st.repDraw=false;
 const dh=st.hands[st.dealer];st.turn=st.dealer;st.stage='discard';st.drawn=dh[dh.length-1];st.ts=now+INTRO_MS;st.deadline=now+INTRO_MS+TURN_MS;st.handNo=(st.handNo||0)+1;
 for(let i=0;i<4;i++)if(checkEight(st,(st.dealer+i)%4,now))return}
function checkEight(st,s,now){if(st.phase==='play'&&st.flowers[s].length===8&&Object.values(counts(st.hands[s])).some(c=>c>=2)){finishWin(st,[{seat:s,tiles:st.hands[s].slice(),items:[['八张花，直接胡',4]],raw:4,tai:4}],true,null,now);return true}return false}
function nextTurn(st,now){st.turn=(st.turn+1)%4;const d=drawTile(st,st.turn,false);if(d===null)return exhaust(st);st.stage='discard';st.drawn=d;st.kongDraw=false;st.ts=now;st.deadline=now+TURN_MS;checkEight(st,st.turn,now)}
function claimOpts(st,o,tile,from){const h=st.hands[o],r={};
 if(nearWait(h,st.melds[o].length,tile))r.win=1;
 const c=cnt(h,tile);if(c>=2)r.pung=1;if(c>=3&&st.wall.length>RESERVE)r.kong=1;
 if(o===(from+1)%4&&tile[0]!=='z'){const n=+tile[1],su=tile[0],ch=[];for(const d of[-2,-1,0]){const a=n+d;if(a<1||a+2>9)continue;const need=[a,a+1,a+2].filter(x=>x!==n);if(need.every(x=>h.includes(su+x)))ch.push(need.map(x=>su+x))}if(ch.length)r.chows=ch}
 return Object.keys(r).length?r:null}
function canDeclareSelf(st,s){const h=st.hands[s];if(!st.drawn||!h.includes(st.drawn))return false;const x=h.slice();rm(x,st.drawn);return nearWait(x,st.melds[s].length,st.drawn)}
function banned(st,s){return st.ban&&st.ban.seat===s?st.ban.tiles:[]}
function canDiscard(st,s,t){const b=banned(st,s);return !b.includes(t)||st.hands[s].every(x=>b.includes(x))}
function kongOpts(st,s){if(st.wall.length<=RESERVE)return[];const h=st.hands[s],r=[];for(const t of new Set(h))if(cnt(h,t)===4)r.push(t);for(const m of st.melds[s])if(m.k==='pung'&&h.includes(m.tiles[0]))r.push(m.tiles[0]);return r}
/* ---- 计台 ---- */
function scoreHand(st,s,tiles,self,wt){const ms=st.melds[s],fl=st.flowers[s],sw=seatWind(st,s),pw=st.wind+1;
 const noFlower=st.flowers.every(x=>!x.length);
 if(!ms.length&&isThirteen(tiles))return{items:[['十三幺',5]],raw:5,tai:5};
 if(self&&s===st.dealer&&st.nd.every(x=>!x)&&!st.anyMeld)return{items:[['天胡',5]],raw:5,tai:5};
 if(s!==st.dealer&&!st.nd[s]&&!st.anyMeld)return{items:[['地胡',4]],raw:4,tai:4};
 const common=[];const zh=fl.filter(x=>+x[1]===sw).length;if(zh)common.push(['正花 ×'+zh,zh]);
 if(fl.length>=7)common.push([fl.length+' 张花',4]);else for(const k of'fg')if([1,2,3,4].every(n=>fl.includes(k+n)))common.push([k==='f'?'花暗杠（梅兰菊竹一整套）':'花暗杠（春夏秋冬一整套）',1]);/* 家乡规矩：一整套花 = 花暗杠 1 台（7 张花才满台） */
 if(!self&&st.robWin)common.push(['抢杠胡',1]);if(self&&st.kongDraw)common.push(['杠上开花',1]);else if(self&&st.repDraw)common.push(['补花自摸（杠上开花）',1]);
 if(self&&st.wall.length<=RESERVE)common.push(['海底捞月',1]);
 const all=tiles.concat(...ms.map(m=>m.tiles));const su=new Set(all.filter(t=>t[0]!=='z').map(t=>t[0])),hz=all.some(t=>t[0]==='z');
 const flush=su.size===0?['字一色',4]:su.size===1?(hz?['混一色',1]:['清一色',3]):null;
 const kongs=ms.filter(m=>m.k==='kong'||m.k==='akong').length;let best=null;let twoWay=true;if(!self&&wt){const pre=tiles.slice();rm(pre,wt);twoWay=waitsOf(pre,ms.length).length>=2}
 for(const d of decomps(tiles)){const hs=d.sets,sets=hs.concat(ms.map(m=>({k:m.k==='chow'?'chow':'pung',t:m.tiles[0]})));const it=[];
  const pz=d.pair[0]==='z'?+d.pair[1]:0;let ping=false;
  if(sets.every(x=>x.k==='chow')&&!fl.length&&!(pz&&hval(st,s,pz))){if(self||twoWay){ping=true;it.push(noFlower?['平胡 + 全场无花',4]:['平胡',2.5])}else it.push(['平胡要听两门（单听放枪不算）',0])}
  if(sets.every(x=>x.k==='pung')){const conc=hs.filter(x=>x.k==='pung').length+ms.filter(m=>m.k==='akong').length;if(conc===4&&(self||d.pair===wt))it.push(['四暗刻'+(self?'自摸':'单吊'),4]);else it.push(['对对胡',2])}
  if(kongs===4)it.push(['十八罗汉',4]);
  const hz2=sets.filter(x=>x.k==='pung'&&x.t[0]==='z').map(x=>+x.t[1]),dr=hz2.filter(n=>n>=5),wd=hz2.filter(n=>n<=4);
  if(dr.length===3)it.push(['大三元',4]);else{if(dr.length===2&&pz>=5)it.push(['小三元',3]);dr.forEach(n=>it.push([ZN[n-1]+'刻',1]))}
  if(wd.length===4)it.push(['大四喜',4]);else{if(wd.length===3&&pz&&pz<=4)it.push(['小四喜',4]);wd.forEach(n=>{if(n===sw)it.push(['门风 '+ZN[n-1],1]);if(n===pw)it.push(['圈风 '+ZN[n-1],1])})}
  if(noFlower&&!ping)it.push(['全场无花',1]);
  const items=it.concat(common,flush?[flush]:[]),raw=items.reduce((a,x)=>a+x[1],0);if(!best||raw>best.raw)best={items,raw}}
 if(!best)best={items:common,raw:common.reduce((a,x)=>a+x[1],0)};
 if(!best.items.length)best.items=[['屁胡',0]];return{items:best.items,raw:best.raw,tai:Math.min(4,best.raw)}}
/* ---- 结算 ---- */
function yjOwn(st){const c=[0,0,0,0];for(let s=0;s<4;s++){c[s]+=cnt(st.hands[s],YJ)+st.front[s].length;
 for(const m of st.melds[s]){const n=cnt(m.tiles,YJ);if(!n)continue;if(m.k==='pung'&&m.tiles[0]===YJ&&m.from!=null){c[s]+=2;if(!m.kept)c[m.from]+=1}else c[s]+=m.k==='chow'&&m.kept?n-1:n}}return c}
/* 没胡的人的台从哪里来（给结算画面列出来，大家可以核对） */
function nwTaiWhy(st,s){const sw=seatWind(st,s),out=[];const zh=st.flowers[s].filter(x=>+x[1]===sw).length;if(zh)out.push('正花×'+zh);const c=counts(st.hands[s]);
 const why=n=>{const w=[];if(n>=5)w.push('三元');if(n===sw)w.push('门风');if(n===st.wind+1)w.push('圈风');return w.join('+')};
 for(const k in c)if(k[0]==='z'&&c[k]>=3&&hval(st,s,+k[1]))out.push(tname(k)+'暗刻（'+why(+k[1])+' '+hval(st,s,+k[1])+'台）');
 for(const m of st.melds[s])if(m.k!=='chow'&&m.tiles[0][0]==='z'&&hval(st,s,+m.tiles[0][1]))out.push(tname(m.tiles[0])+(m.k==='pung'?'碰':'杠')+'（'+why(+m.tiles[0][1])+' '+hval(st,s,+m.tiles[0][1])+'台）');return out}
function nwTai(st,s){const sw=seatWind(st,s);let t=st.flowers[s].filter(x=>+x[1]===sw).length;const c=counts(st.hands[s]);
 for(const k in c)if(k[0]==='z'&&c[k]>=3)t+=hval(st,s,+k[1]);for(const m of st.melds[s])if(m.k!=='chow'&&m.tiles[0][0]==='z')t+=hval(st,s,+m.tiles[0][1]);return t}
function flowerKongs(fl){let ak=0,mk=0;const has=t=>fl.includes(t),used={};
 for(const k of'fg')if([1,2,3,4].every(n=>has(k+n))){ak++;[1,2,3,4].forEach(n=>used[k+n]=1)}
 const left=fl.filter(t=>!used[t]);if([1,2,3,4].every(n=>left.some(t=>+t[1]===n)))mk++;return{ak,mk}}
const kongPts=(st,s)=>{const f=flowerKongs(st.flowers[s]);return st.melds[s].reduce((a,m)=>a+(m.k==='akong'?4:m.k==='kong'?2:0),0)+f.ak*4+f.mk*2};
function settle(st){const r=st.result,R={},add=(c,f,t,v)=>{if(!v||f===t)return;R[c]=R[c]||[0,0,0,0];R[c][f]-=v;R[c][t]+=v};
 const W=r.type==='win'?r.winners.map(w=>w.seat):[],non=[0,1,2,3].filter(s=>!W.includes(s));
 if(r.type==='win')for(const w of r.winners){const p=price(w.tai);w.price=p;
  if(r.self){for(let o=0;o<4;o++)add('胡牌',o,w.seat,p)}else{add('胡牌',r.from,w.seat,p);
   /* 另外两家各付一半；如果那家自己也胡了（一炮三响），他那一半由放枪的人包赔 */
   for(let o=0;o<4;o++){if(o===r.from||o===w.seat)continue;add('胡牌',W.includes(o)?r.from:o,w.seat,p/2)}}}
 if(r.type==='zha'){for(let o=0;o<4;o++)if(o!==r.seat)add('诈胡',r.seat,o,r.from==null?32:o===r.from?32:16)}
 if(r.type!=='draw'){const yj=yjOwn(st),tai=[0,1,2,3].map(s=>nwTai(st,s));r.yj=yj;r.nt=tai;r.ntw=[0,1,2,3].map(s=>nwTaiWhy(st,s));
  for(const w of W)for(let o=0;o<4;o++)add('赢家幺鸡',o,w,yj[w]);
  for(const a of non)for(const b of non){add('幺鸡对账',b,a,yj[a]);add('台分',b,a,tai[a])}r.non=non}
 for(let s=0;s<4;s++){const k=kongPts(st,s);for(let o=0;o<4;o++)add('杠',o,s,k)}
 r.rows=R;r.pay=[0,1,2,3].map(s=>Object.values(R).reduce((a,v)=>a+v[s],0));st.scores=st.scores.map((v,i)=>v+r.pay[i]);st.phase='end';
 /* 历史记录：每局结束存一笔（整场的数据），重新开始时清空 */
 st.hist=st.hist||[];st.hist.push({n:(st.handNo|0)-(st.redos|0),w:st.wind|0,d:st.dealer,t:r.type,self:!!r.self,from:r.from==null?null:r.from,zs:r.type==='zha'?r.seat:null,
  win:r.type==='win'?r.winners.map(w=>({s:w.seat,tai:w.tai,raw:w.raw,price:w.price,items:(w.items||[]).map(x=>[x[0],x[1]]),tiles:(w.tiles||[]).slice(),melds:st.melds[w.seat].map(m=>(m.tiles||[]).slice()),fl:st.flowers[w.seat].slice()})):[],
  pay:r.pay.slice(),tot:st.scores.slice(),rows:JSON.parse(JSON.stringify(R))});if(st.hist.length>300)st.hist.shift()}
function finishWin(st,list,self,from,now){st.result={type:'win',winners:list,self,from};settle(st);{const w=list[0].seat;if(st.seats&&st.seats[w]&&st.seats[w].ai&&!st.seats[w].uid)st.chat={s:w,i:self?8:3,id:((st.chat&&st.chat.id)||0)+1}}addLog(st,[list[0].seat,self?'自摸！':'胡牌！'])}
function redoHand(st,tile){st.result={type:'redo',tile,rows:{},pay:[0,0,0,0]};st.claims=null;st.phase='end';addLog(st,[-1,'四家第一张都打 '+tname(tile)+'，这局重来'])}
function exhaust(st){st.result={type:'draw'};settle(st);addLog(st,[-1,'流局'])}
function zha(st,s,from){st.result={type:'zha',seat:s,from};st.hands[s]=sortT(st.hands[s]);settle(st);addLog(st,[s,'诈胡！'])}
function ronWin(st,ws,tile,from,now){const list=ws.map((w,i)=>{const tiles=st.hands[w].concat(tile);if(i===0)st.hands[w]=tiles;return Object.assign({seat:w,tiles},scoreHand(st,w,tiles,false,tile))});finishWin(st,list,false,from,now)}
function takeLast(st){const L=st.last;(L.front?st.front[L.seat]:st.discards[L.seat]).pop()}
function doAddKong(st,s,t,now){const m=st.melds[s].find(m=>m.k==='pung'&&m.tiles[0]===t);if(m.kept){rm(st.front[m.from],YJ);m.kept=false}rm(st.hands[s],t);m.k='kong';m.added=true;m.tiles.push(t);st.anyMeld=true;addLog(st,[s,'加杠 '+tname(t)]);
 const d=drawTile(st,s,true);if(d===null)return exhaust(st);st.stage='discard';st.drawn=d;st.kongDraw=true;st.ts=now;st.deadline=now+TURN_MS;checkEight(st,s,now)}
/* 优先级：胡 > 碰/杠 > 吃。已经有人选了某个动作，而还没决定的人都不可能比他优先，就马上结算，不用等（例如碰的人不用等吃的人） */
const CR={win:3,pung:2,kong:2,chow:1,pass:0};
function claimDecided(c){let best=0;for(const k in c.resp)best=Math.max(best,CR[c.resp[k].k]||0);if(!best)return false;
 for(const k in c.opts){if(c.resp[k])continue;const o=c.opts[k],p=o.win?3:(o.pung||o.kong)?2:o.chows?1:0;if(p>=best)return false}return true}
function resolve(st,now){const{resp}=st.claims,L=st.last,order=[1,2,3].map(i=>(L.seat+i)%4).filter(s=>resp[s]);st.claims=null;
 const ws=order.filter(s=>resp[s].k==='win');if(ws.length){takeLast(st);return ronWin(st,ws.length===3?ws:[ws[0]],L.tile,L.seat,now)}
 let s=order.find(s=>resp[s].k==='pung'||resp[s].k==='kong');
 if(s!==undefined){const k=resp[s].k,n=k==='kong'?3:2,keep=k==='pung'&&L.tile===YJ&&!!L.front;if(!keep)takeLast(st);rm(st.hands[s],L.tile,n);st.melds[s].push({k,tiles:Array(n+1).fill(L.tile),from:L.seat,taken:L.tile,kept:keep});st.anyMeld=true;
  if(k==='pung')st.ban={seat:s,tiles:[L.tile]};addLog(st,[s,(k==='kong'?'杠 ':'碰 ')+tname(L.tile)]);st.turn=s;st.stage='discard';st.ts=now;st.deadline=now+TURN_MS;st.drawn=null;st.kongDraw=false;st.repDraw=false;
  if(k==='kong'){const d=drawTile(st,s,true);if(d===null)return exhaust(st);st.drawn=d;st.kongDraw=true;checkEight(st,s,now)}return}
 s=order.find(s=>resp[s].k==='chow');
 if(s!==undefined){const tl=resp[s].tiles,keep=L.tile===YJ&&!!L.front;if(!keep)takeLast(st);tl.forEach(t=>rm(st.hands[s],t));st.melds[s].push({k:'chow',tiles:sortT(tl.concat(L.tile)),from:L.seat,taken:L.tile,kept:keep});st.anyMeld=true;
  {const t=L.tile,n=+t[1],su=t[0],seq=sortT(tl.concat(t)).map(x=>+x[1]),ban=[t];if(n===seq[0]&&n+3<=9)ban.push(su+(n+3));if(n===seq[2]&&n-3>=1)ban.push(su+(n-3));st.ban={seat:s,tiles:ban}}addLog(st,[s,'吃 '+tname(L.tile)]);st.turn=s;st.stage='discard';st.drawn=null;st.kongDraw=false;st.repDraw=false;st.ts=now;st.deadline=now+TURN_MS;return}
 nextTurn(st,now)}
function resolveRob(st,now){const{resp,rob}=st.claims,ws=[1,2,3].map(i=>(rob.seat+i)%4).filter(s=>resp[s]&&resp[s].k==='win');st.claims=null;
 if(ws.length){rm(st.hands[rob.seat],rob.tile);st.robWin=true;try{return ronWin(st,ws.length===3?ws:[ws[0]],rob.tile,rob.seat,now)}finally{st.robWin=false}}doAddKong(st,rob.seat,rob.tile,now)}
const claimTile=st=>st.stage==='rob'?st.claims.rob.tile:st.last.tile;
function unpause(st,now,fresh){const P=st.pause;if(!P)return;st.pause=null;const dt=Math.max(0,now-P.at);if(fresh)st.deadline=now+TURN_MS;else st.deadline+=dt;st.ts+=dt}
function step(st,seat,a,now,auto){if(!a)return'x';
 if(a.type==='pause'||a.type==='resume'||a.type==='help'){if(st.phase!=='play'||seat<0||seat>3||!st.seats[seat]||st.seats[seat].ai)return'x';const P=st.pause;
  if(a.type==='pause'){if(P)return'x';st.pause={why:'manual',by:seat,seat:-1,at:now};addLog(st,[seat,'按了暂停']);return null}
  if(!P)return'x';
  if(a.type==='resume'){unpause(st,now,P.why==='timeout');addLog(st,[seat,P.why==='timeout'?'按了继续（重新计时 30 秒）':'按了继续']);return null}
  if(P.why!=='timeout'||P.seat<0||P.seat===seat)return'x';const w=P.seat;unpause(st,now,true);addLog(st,[w,'由电脑代打这一张']);return step(st,w,aiTurn(st,w),now,true)}
 if(st.phase!=='play'||seat<0)return'x';
 if(st.pause){if(st.pause.why==='timeout'&&st.pause.seat===seat&&!auto)unpause(st,now,true);else return'x'}
 if(st.stage==='discard'){if(seat!==st.turn)return'x';const h=st.hands[seat];
  if(a.type==='discard'){if(!h.includes(a.tile)||!canDiscard(st,seat,a.tile))return'x';st.ban=null;rm(h,a.tile);const fr=a.tile===YJ;(fr?st.front:st.discards)[seat].push(a.tile);st.nd[seat]++;st.last={seat,tile:a.tile,front:fr};st.kongDraw=false;st.repDraw=false;st.drawn=null;addLog(st,[seat,'打出 '+tname(a.tile)]);
   if(st.first&&st.first[seat]==null){st.first[seat]=a.tile;if(st.first.every(x=>x===a.tile)){redoHand(st,a.tile);return null}}/* 四家打的第一张都一样：这局重来 */
   const opts={};for(let i=1;i<4;i++){const o=(seat+i)%4,r=claimOpts(st,o,a.tile,seat);if(r)opts[o]=r}
   if(Object.keys(opts).length){st.stage='claim';st.claims={opts,resp:{}};st.ts=now;st.deadline=now+CLAIM_MS}else nextTurn(st,now);return null}
  if(a.type==='win'){if(!canDeclareSelf(st,seat))return'x';if(!canWin(h,st.melds[seat].length)){zha(st,seat,null);return null}
   const tiles=h.slice();finishWin(st,[Object.assign({seat,tiles},scoreHand(st,seat,tiles,true,st.drawn))],true,null,now);return null}
  if(a.type==='kong'){const t=a.tile;if(!kongOpts(st,seat).includes(t))return'x';
   if(cnt(h,t)===4){rm(h,t,4);st.melds[seat].push({k:'akong',tiles:[t,t,t,t]});st.anyMeld=true;addLog(st,[seat,'暗杠']);
    const d=drawTile(st,seat,true);if(d===null){exhaust(st);return null}st.drawn=d;st.kongDraw=true;st.ts=now;st.deadline=now+TURN_MS;checkEight(st,seat,now);return null}
   const opts={};for(let i=1;i<4;i++){const o=(seat+i)%4;if(nearWait(st.hands[o],st.melds[o].length,t))opts[o]={win:1}}
   if(Object.keys(opts).length){st.stage='rob';st.claims={opts,resp:{},rob:{seat,tile:t}};st.ts=now;st.deadline=now+CLAIM_MS;addLog(st,[seat,'要加杠 '+tname(t)])}else doAddKong(st,seat,t,now);return null}
  return'x'}
 if(st.stage==='claim'||st.stage==='rob'){const c=st.claims,o=c.opts[seat],rob=st.stage==='rob';if(!o||c.resp[seat])return'x';const k=a.type,tile=claimTile(st);
  if(k==='win'){if(!o.win)return'x';if(!canWin(st.hands[seat].concat(tile),st.melds[seat].length)){zha(st,seat,rob?c.rob.seat:st.last.seat);return null}c.resp[seat]={k}}
  else if(k==='pass')c.resp[seat]={k};
  else if(!rob&&((k==='pung'&&o.pung)||(k==='kong'&&o.kong)))c.resp[seat]={k};
  else if(!rob&&k==='chow'&&o.chows){const ch=o.chows.find(x=>Array.isArray(a.tiles)&&x[0]===a.tiles[0]&&x[1]===a.tiles[1]);if(!ch)return'x';c.resp[seat]={k,tiles:ch}}
  else return'x';
  if(Object.keys(c.opts).every(s=>c.resp[s])||(!rob&&claimDecided(c)))(rob?resolveRob:resolve)(st,now);return null}
 return'x'}
/* ---- 电脑 ---- */
function keepVal(h,t,st,s){let v=(cnt(h,t)-1)*4;if(t===YJ)v+=1.5;if(t[0]==='z'){if(hval(st,s,+t[1]))v+=1;return v}
 const n=+t[1];for(const d of[-2,-1,1,2])if(h.includes(t[0]+(n+d)))v+=Math.abs(d)===1?3:1.5;if(n===1||n===9)v-=.5;else if(n>=3&&n<=7)v+=.5;return v}
function aiTurn(st,s){const h=st.hands[s];if(canDeclareSelf(st,s)&&canWin(h,st.melds[s].length))return{type:'win'};const k=kongOpts(st,s);if(k.length)return{type:'kong',tile:k[0]};
 let best=h.find(t=>canDiscard(st,s,t))||h[0],bv=1e9;for(const t of new Set(h)){if(!canDiscard(st,s,t))continue;const v=keepVal(h,t,st,s)+Math.random()*.2;if(v<bv){bv=v;best=t}}return{type:'discard',tile:best}}
function aiClaim(st,s,o){const t=claimTile(st);if(o.win&&canWin(st.hands[s].concat(t),st.melds[s].length))return{type:'win'};if(st.stage==='rob')return{type:'pass'};
 if(o.kong)return{type:'kong'};if(o.pung&&(t[0]==='z'||t===YJ||Math.random()<.6))return{type:'pung'};if(o.chows&&Math.random()<.35)return{type:'chow',tiles:o.chows[0]};return{type:'pass'}}
function hostTick(st,now){if(st.phase==='pick')return pickTick(st,now);if(st.phase!=='play')return false;const seats=st.seats,bot=k=>seats[k].ai;if(st.pause)return false;
 if(st.stage==='claim'||st.stage==='rob'){for(const k of Object.keys(st.claims.opts)){if(!st.claims.resp[k]&&bot(k)&&now-st.ts>600){step(st,+k,aiClaim(st,+k,st.claims.opts[k]),now,true);return true}}
  if(now>st.deadline){for(const k of Object.keys(st.claims.opts))if(!st.claims.resp[k])st.claims.resp[k]={k:'pass'};(st.stage==='rob'?resolveRob:resolve)(st,now);return true}return false}
 const s=st.turn;if(bot(s)){if(now-st.ts>900){step(st,s,aiTurn(st,s),now,true);return true}return false}
 if(now>st.deadline-6000&&now<st.deadline&&st.taunt!==st.handNo+':'+st.nd.join()&&Math.random()<.5){st.taunt=st.handNo+':'+st.nd.join();const ais=[0,1,2,3].filter(x=>x!==s&&seats[x].ai&&!seats[x].uid);if(ais.length){st.chat={s:ais[Math.floor(Math.random()*ais.length)],i:Math.random()<.6?0:1,id:((st.chat&&st.chat.id)||0)+1};return true}}
 if(now>st.deadline){/* 超过出牌时间：整局暂停，等他回来出牌或有人按继续 */st.pause={why:'timeout',seat:s,by:-1,at:now};addLog(st,[s,'30 秒没出牌，暂停']);return true}
 return false}
/* ---------- 抓位子：每人掷骰子，点数大的先抽东南西北，抽到东的坐东做庄 ---------- */
const PICK_MS=15000;const d6=()=>1+Math.floor(Math.random()*6);
function startPick(st,now){Object.assign(st,{hist:[],phase:'pick',scores:[0,0,0,0],dealer:0,wind:0,moves:0,handNo:0,redos:0,redoPrev:null,pause:null,result:null,chat:null,wall:null,hands:null,claims:null});
 st.pick={stage:'roll',rolls:[[],[],[],[]],dice:[null,null,null,null],need:[0,1,2,3],cur:[false,false,false,false],round:1,tie:[],order:null,tiles:null,taken:[null,null,null,null],turn:0,ts:now,deadline:now+PICK_MS}}
function cmpRolls(a,b){for(let i=0;i<Math.max(a.length,b.length);i++){const x=a[i]|0,y=b[i]|0;if(x!==y)return y-x}return 0}
function pickRoll(st,s,now){const p=st.pick;if(!p||p.stage!=='roll'||!p.need.includes(s)||p.cur[s])return false;
 const d=[d6(),d6()];p.dice[s]=d;p.rolls[s].push(d[0]+d[1]);p.cur[s]=true;
 if(p.need.every(x=>p.cur[x])){const tied=[];for(const a of[0,1,2,3])if([0,1,2,3].some(b=>b!==a&&cmpRolls(p.rolls[a],p.rolls[b])===0))tied.push(a);
  if(tied.length){p.need=tied;p.tie=tied;p.cur=[0,1,2,3].map(x=>!tied.includes(x));p.round++;p.ts=now;p.deadline=now+PICK_MS}
  else{p.order=[0,1,2,3].sort((a,b)=>cmpRolls(p.rolls[a],p.rolls[b]));p.tie=[];p.need=[];const t=['z1','z2','z3','z4'];for(let i=3;i>0;i--){const j=Math.floor(Math.random()*(i+1));[t[i],t[j]]=[t[j],t[i]]}
   p.tiles=t;p.stage='choose';p.turn=0;p.ts=now+1200;p.deadline=now+1200+PICK_MS}}
 return true}
function pickGrab(st,s,k,now){const p=st.pick;if(!p||p.stage!=='choose'||now<p.ts||p.order[p.turn]!==s||!(k>=0&&k<4)||p.taken[k]!==null)return false;
 p.taken[k]=s;p.turn++;if(p.turn===3){const last=p.taken.indexOf(null);p.taken[last]=p.order[3];p.turn=4}
 if(p.turn>=4){p.stage='done';p.ts=now;p.deadline=now+4500}else{p.ts=now;p.deadline=now+PICK_MS}return true}
function pickTick(st,now){const p=st.pick,seats=st.seats;if(!p)return false;
 if(p.stage==='roll'){for(const s of p.need)if(!p.cur[s]&&((seats[s].ai&&now-p.ts>700+s*450)||now>p.deadline))return pickRoll(st,s,now);return false}
 if(p.stage==='choose'){if(now<p.ts)return false;const s=p.order[p.turn];if((seats[s].ai&&now-p.ts>1100)||now>p.deadline){const free=[0,1,2,3].filter(k=>p.taken[k]===null);return pickGrab(st,s,free[Math.floor(Math.random()*free.length)],now)}return false}
 if(p.stage==='done'&&now>p.deadline){const ns=[null,null,null,null];for(let k=0;k<4;k++)ns[+p.tiles[k][1]-1]=seats[p.taken[k]];st.seats=ns;st.pick=null;startHand(st,now);return true}
 return false}
function pickView(p){if(!p||p.stage==='done'||!p.tiles)return p;return Object.assign({},p,{tiles:p.tiles.map((t,k)=>p.taken[k]!==null?t:'?')})}
function newGame(seats){return{phase:'lobby',seats,scores:[0,0,0,0],dealer:0,wind:0,moves:0,handNo:0,seqs:{},log:[]}}
function nextHand(st,now){const r=st.result;if(r&&r.type==='redo'){st.redos=(st.redos||0)+1;st.redoPrev=r.tile}else st.redoPrev=null;const stay=!r||r.type!=='win'||r.winners.length===3||r.winners.some(w=>w.seat===st.dealer);
 if(!stay){st.dealer=(st.dealer+1)%4;st.moves=(st.moves||0)+1;if(st.moves%4===0)st.wind++}
 if(st.wind>=4){st.phase='over';return}startHand(st,now)}
function lobbyStep(st,uid,isHost,a,now){const seats=st.seats,mine=seats.findIndex(x=>x&&x.uid===uid),i=a.seat;
 switch(a.type){
  case'sit':if(st.phase==='lobby'&&i>=0&&i<4&&!seats[i]&&mine<0){seats[i]={uid,ai:false};return true}return false;
  case'stand':if(st.phase==='lobby'&&mine>=0){seats[mine]=null;return true}return false;
  case'addAI':if(isHost&&st.phase==='lobby'&&i>=0&&i<4&&!seats[i]){seats[i]={ai:true,n:i};return true}return false;
  case'clear':if(isHost&&st.phase==='lobby'&&seats[i]&&seats[i].uid!==uid){seats[i]=null;return true}return false;
  case'start':if(isHost&&st.phase==='lobby'&&seats.every(Boolean)){startPick(st,now);return true}return false;
  case'roll':return st.phase==='pick'&&mine>=0&&pickRoll(st,mine,now);
  case'grab':return st.phase==='pick'&&mine>=0&&Number.isInteger(a.k)&&pickGrab(st,mine,a.k,now);
  case'next':if(isHost&&st.phase==='end'){nextHand(st,now);return true}return false;
  case'chat':{const n=a.i;if(mine<0||!Number.isInteger(n)||n<0||n>9)return false;st.chatTs=st.chatTs||{};if(now-(st.chatTs[mine]||0)<1800)return false;st.chatTs[mine]=now;st.chat={s:mine,i:n,id:((st.chat&&st.chat.id)||0)+1};return true}
  case'restart':if(isHost&&st.phase==='over'){startPick(st,now);return true}return false}
 return false}
/*END*/
if(typeof module!=='undefined')module.exports={drawTile,addFlower,pickView,startPick,pickRoll,pickGrab,pickTick,newGame,lobbyStep,step,hostTick,nextHand,startHand,canWin,scoreHand,settle,yjOwn,price,flowerKongs,nearWait};
