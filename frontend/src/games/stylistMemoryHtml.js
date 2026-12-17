// Self-contained "iStylist Memory Match" game (canvas): peek at the cards, they flip over, find every pair. 50 levels with a new twist every 5.
// Same HTML is used by the mobile app inside a WebView (keep stylistMemoryHtml.ts in the mobile repo in sync).
// Written as a raw template string so the game code stays readable: no backticks or dollar-braces allowed inside.
export const STYLIST_MEMORY_HTML = String.raw`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<style>html,body{margin:0;height:100%;overflow:hidden;background:#F3E8FF;touch-action:none;-webkit-user-select:none;user-select:none;font-family:system-ui,sans-serif}canvas{display:block;width:100%;height:100%}</style></head><body><canvas id="c"></canvas><script>
(function(){
var LOGO=new Image();LOGO.src='data:image/png;base64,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';
function emit(o){try{o.type='istylist-game';if(window.ReactNativeWebView)window.ReactNativeWebView.postMessage(JSON.stringify(o));else if(window.parent&&window.parent!==window)window.parent.postMessage(o,'*');}catch(e){}}

/* ---------- settings & saved progress ---------- */
var DIFFS={easy:{n:'Easy',mv:4,t:1.3,p:1.4,mult:1,h:3,hc:0,ah:99},medium:{n:'Medium',mv:0,t:1,p:1,mult:1.5,h:99,hc:1,ah:2},hard:{n:'Hard',mv:-3,t:0.8,p:0.7,mult:2,h:99,hc:2,ah:0}};
var diff='medium';try{diff=localStorage.getItem('istylist_memory_diff')||'medium';}catch(e){}
if(!DIFFS[diff])diff='medium';
var D=DIFFS[diff],total=0,MAXL=50,unlocked=1,stars={},lastStars=0,startMoves=1;
try{
 total=+localStorage.getItem('istylist_memory_total')||0;
 unlocked=Math.min(MAXL,Math.max(1,+localStorage.getItem('istylist_memory_unlocked')||1));
 stars=JSON.parse(localStorage.getItem('istylist_memory_stars')||'{}')||{};
}catch(e){}
function starsOf(l){return stars[l]||(l<unlocked?1:0);}
function curLevel(){return (unlocked>=MAXL&&stars[MAXL])?0:unlocked;}
function saveProg(){try{
 localStorage.setItem('istylist_memory_unlocked',String(unlocked));
 localStorage.setItem('istylist_memory_stars',JSON.stringify(stars));
 localStorage.setItem('istylist_memory_total',String(total));
}catch(e){}}

/* ---------- theme ---------- */
var DARK=!!window.__DARK,T1=DARK?'#F5D0FE':'#4C1D95',T2=DARK?'#D8B4FE':'#6B21A8',CHIP=DARK?'#3B2F6B':'#EDE9FE',CHIPT=DARK?'#E9D5FF':'#6D28D9',ACC=DARK?'#F9A8D4':'#9D174D',PANEL=DARK?'#2A2150':'rgba(255,255,255,0.92)';
if(DARK)document.body.style.background='#0B1026';
var cv=document.getElementById('c'),ctx=cv.getContext('2d'),W=0,H=0,DPR=Math.min(window.devicePixelRatio||1,2);
function resize(){W=cv.clientWidth;H=cv.clientHeight;cv.width=W*DPR;cv.height=H*DPR;ctx.setTransform(DPR,0,0,DPR,0,0);if(typeof relayout==='function')relayout(true);}

/* ---------- content ---------- */
var ITEMS=['💄','✂️','💅','🧴','🌸','🪞','👠','👜','💍','🧼','🪮','💋','👑','🌹','🎀','💎','🧖‍♀️','🪥','🌺','🍑'];
var PAL=[['#F472B6','#DB2777'],['#60A5FA','#2563EB'],['#C084FC','#7C3AED'],['#2DD4BF','#0D9488'],['#FB923C','#EA580C'],['#FACC15','#CA8A04'],['#34D399','#059669'],['#F87171','#DC2626']];
/* a new twist every five levels (10 chapters x 5 levels = 50 levels) */
var TIER_PAIRS=[3,4,5,6,8,9,10,12,15,17];
var TW=[{},{timer:1},{bomb:1},{shuffle:4},{timer:1,bomb:1},{wild:1},{timer:1,shuffle:3},{bomb:2,wild:1},{timer:1,bomb:1,shuffle:3},{timer:1,bomb:2,shuffle:3,wild:1}];
var TWN=['Classic','Beat the Clock','Bomb Cards','Shuffle','Clock + Bombs','Wild Card','Clock + Shuffle','Bombs + Wild','Triple Threat','Grand Finale'];
var TCOL=['#EC4899','#8B5CF6','#EF4444','#0EA5E9','#F97316','#F59E0B','#10B981','#6366F1','#D946EF','#DC2626'];
function tierOf(l){return Math.floor((l-1)/5);}
function cfgOf(l){
 var tier=tierOf(l),k=(l-1)%5,tw=TW[tier],pairs=TIER_PAIRS[tier]+(k>=3?1:0),bombs=tw.bomb||0,wilds=tw.wild||0,cards=pairs*2+bombs+wilds;
 var mv=Math.max(pairs+2,Math.round(pairs*(2.3-0.08*tier-0.06*k))+2+D.mv);
 var time=tw.timer?Math.max(25,Math.round((pairs*6.5+12-tier*0.8-k*1.5)*D.t)):0;
 var peek=Math.max(1.6,Math.min(7,1.5+cards*0.16)*(1-tier*0.03)*D.p);
 return {tier:tier,k:k,pairs:pairs,bombs:bombs,wilds:wilds,cards:cards,moves:mv,time:time,peek:peek,shuffle:tw.shuffle||0,peeks:diff==='easy'?2:1};
}

/* ---------- game state ---------- */
var state='map',paused=false,level=1,cfg=cfgOf(1),cards=[],first=[],pend=null,pk=0,peekLeft=0,timeLeft=0,moves=0,score=0,combo=0,miss=0,pairsDone=0,peeksLeft=1,hintsLeft=2,hintCards=[],hintT=0,idleT=0,autoUsed=0;
var pops=[],floaters=[],confetti=[],shake=0,t=0,btns=[],lay={cols:2,rows:2,cs:60,x0:0,y0:0},BOARD_TOP=132,BOTTOM=72,GAP=8;
function rnd(n){return Math.floor(Math.random()*n);}
function shuffled(a){for(var i=a.length-1;i>0;i--){var j=rnd(i+1),x=a[i];a[i]=a[j];a[j]=x;}return a;}

/* ---------- layout ---------- */
function computeLayout(n){
 var bw=W-24,bh=H-BOARD_TOP-BOTTOM,best=null;
 for(var cols=n>4?3:2;cols<=8;cols++){
  var rows=Math.ceil(n/cols),cs=Math.min((bw-(cols-1)*GAP)/cols,(bh-(rows-1)*GAP)/rows,84);
  if(!best||cs>best.cs+0.5||(Math.abs(cs-best.cs)<=0.5&&rows*cols-n<best.rows*best.cols-n))best={cols:cols,rows:rows,cs:cs};
 }
 best.cs=Math.floor(best.cs);
 best.x0=(W-(best.cols*best.cs+(best.cols-1)*GAP))/2;
 best.y0=BOARD_TOP+(bh-(best.rows*best.cs+(best.rows-1)*GAP))/2;
 return best;
}
function slotPos(slot){
 var r=Math.floor(slot/lay.cols),c=slot%lay.cols,inRow=Math.min(lay.cols,cards.length-r*lay.cols),off=(lay.cols-inRow)*(lay.cs+GAP)/2;
 return {x:lay.x0+off+c*(lay.cs+GAP)+lay.cs/2,y:lay.y0+r*(lay.cs+GAP)+lay.cs/2};
}
function relayout(snap){
 if(!cards.length)return;
 lay=computeLayout(cards.length);
 cards.forEach(function(c){var p=slotPos(c.slot);c.tx=p.x;c.ty=p.y;if(snap||c.x===undefined){c.x=p.x;c.y=p.y;}});
}

/* ---------- level setup ---------- */
function openLevel(l){
 level=Math.max(1,Math.min(MAXL,l));D=DIFFS[diff];cfg=cfgOf(level);
 var ids=[];for(var p=0;p<cfg.pairs;p++){ids.push(p,p);}for(var b=0;b<cfg.bombs;b++)ids.push(-1);for(var w=0;w<cfg.wilds;w++)ids.push(-2);
 shuffled(ids);
 var order=shuffled(ITEMS.map(function(_,i){return i;}));
 cards=ids.map(function(id,i){return {id:id,item:id>=0?order[id]:-1,slot:i,face:0,target:0,delay:0,matched:false,dead:false};});
 first=[];pend=null;pk=0;moves=cfg.moves;startMoves=moves;timeLeft=cfg.time;score=0;combo=0;miss=0;pairsDone=0;peeksLeft=cfg.peeks;hintsLeft=D.h;hintCards=[];hintT=0;idleT=0;autoUsed=0;
 pops=[];floaters=[];confetti=[];paused=false;peekLeft=0;
 relayout(true);state='ready';
}
function startLevel(){
 // show every card for a moment, then they flip closed
 cards.forEach(function(c){c.target=1;c.delay=0;});
 peekLeft=cfg.peek;state='peek';paused=false;
}
function hideAll(){
 cards.forEach(function(c,i){c.target=0;c.delay=i*0.035;});
 state='play';
 say('Go!');
}
function say(s,x,y){floaters.push({x:x||W/2,y:y||BOARD_TOP-8,t:0,s:s});}

/* ---------- play ---------- */
function flip(c){
 if(state!=='play'||paused||pend||pk>0)return false;
 if(c.matched||c.target===1)return false;
 idleT=0;c.target=1;c.delay=0;
 if(c.id===-1){moves=Math.max(0,moves-2);combo=0;shake=0.4;pend={t:0.9,k:'bomb',a:c};say('Bomb card! -2 moves');return true;}
 if(c.id===-2){pend={t:0.6,k:'wild',a:c};say('Wild card!');return true;}
 first.push(c);
 if(first.length===2){
  moves--;var a=first[0],b=first[1];first=[];
  if(a.id===b.id)pend={t:0.45,k:'match',a:a,b:b};
  else{pend={t:0.85,k:'miss',a:a,b:b};combo=0;miss++;}
 }
 return true;
}
function burst(c,col){for(var i=0;i<10;i++){var an=i*0.628+Math.random();pops.push({x:c.x,y:c.y,vx:Math.cos(an)*(80+Math.random()*80),vy:Math.sin(an)*(80+Math.random()*80),t:0,col:col});}}
function resolvePend(){
 var p=pend;pend=null;
 if(p.k==='match'){
  p.a.matched=p.b.matched=true;pairsDone++;combo=Math.min(combo+1,6);var gain=100*combo;score+=gain;
  burst(p.a,'#FDE047');burst(p.b,'#F472B6');say('+'+gain+(combo>1?'  Combo x'+combo:''),W/2,BOARD_TOP-8);
 }
 else if(p.k==='miss'){
  p.a.target=0;p.b.target=0;
  if(cfg.shuffle&&miss%cfg.shuffle===0){shuffleUnmatched();say('Shuffle!');}
 }
 else if(p.k==='bomb'){p.a.matched=true;p.a.dead=true;}
 else if(p.k==='wild'){
  p.a.matched=true;
  var x=null,y=null;
  if(first.length===1){var f=first[0];for(var i=0;i<cards.length;i++){var q=cards[i];if(q!==f&&!q.matched&&q.id===f.id){x=f;y=q;break;}}first=[];}
  if(!x){var open=cards.filter(function(q){return !q.matched&&q.id>=0&&first.indexOf(q)<0;}),groups={};open.forEach(function(q){(groups[q.id]=groups[q.id]||[]).push(q);});
   var ks=Object.keys(groups).filter(function(k){return groups[k].length===2;});
   if(ks.length){var g=groups[ks[rnd(ks.length)]];x=g[0];y=g[1];}}
  if(x&&y){x.target=1;y.target=1;x.delay=0;y.delay=0.15;pend={t:0.6,k:'match',a:x,b:y};return;}
 }
 afterResolve();
}
function afterResolve(){
 if(pairsDone>=cfg.pairs){win();return;}
 if(moves<=0&&!pend){lose('Out of moves');}
}
function shuffleUnmatched(){
 var un=cards.filter(function(c){return !c.matched;}),slots=shuffled(un.map(function(c){return c.slot;}));
 un.forEach(function(c,i){c.slot=slots[i];var p=slotPos(c.slot);c.tx=p.x;c.ty=p.y;});
}
function usePeek(){
 if(state!=='play'||paused||pend||pk>0||first.length||peeksLeft<=0)return;
 peeksLeft--;score=Math.max(0,score-50);pk=1.3;
 cards.forEach(function(c){if(!c.matched){c.target=1;c.delay=0;}});
 say('Peek! -50');
}
/* light up one pair: the partner of the card you already flipped, otherwise any pair that is still hidden */
/* easy: a few hints for 30 points; medium: costs 1 move; hard: costs 2 moves (never your last move) */
function useHint(auto){
 if(state!=='play'||paused||pend||pk>0)return false;
 if(!auto){if(D.hc>0){if(moves<=D.hc)return false;}else if(hintsLeft<=0)return false;}
 var a=null,b=null;
 if(first.length===1){a=first[0];b=cards.filter(function(q){return q!==a&&!q.matched&&q.id===a.id;})[0];}
 if(!b){var groups={};cards.forEach(function(q){if(!q.matched&&q.id>=0&&first.indexOf(q)<0)(groups[q.id]=groups[q.id]||[]).push(q);});
  var ks=Object.keys(groups).filter(function(k){return groups[k].length===2;});if(!ks.length)return false;var g=groups[ks[rnd(ks.length)]];a=g[0];b=g[1];}
 if(!auto){if(D.hc>0){moves-=D.hc;say('Hint! -'+D.hc+' move'+(D.hc>1?'s':''));}else{hintsLeft--;score=Math.max(0,score-30);say('Hint! -30');}}else say('Need a hint?');
 hintCards=[a,b];hintT=2.2;idleT=0;return true;
}
function win(){
 state='won';
 var ratio=moves/Math.max(1,startMoves);lastStars=ratio>=0.35?3:ratio>=0.15?2:1;
 var gain=Math.round((score+moves*30+Math.round(timeLeft)*5)*D.mult);total+=gain;score=gain;
 stars[level]=Math.max(stars[level]||0,lastStars);
 if(level>=unlocked&&level<MAXL)unlocked=level+1;
 saveProg();emit({game:'memory',score:total});
 for(var i=0;i<70;i++)confetti.push({x:W/2,y:H*0.35,vx:(Math.random()-0.5)*420,vy:-Math.random()*380,t:0,c:PAL[i%8][0],r:2+Math.random()*3});
}
var lostMsg='Out of moves';
function lose(msg){state='lost';lostMsg=msg;shake=0.3;}

function step(dt){
 if(paused)return;
 t+=dt;
 cards.forEach(function(c){
  if(c.tx!==undefined){c.x+=(c.tx-c.x)*Math.min(1,dt*10);c.y+=(c.ty-c.y)*Math.min(1,dt*10);}
  if(c.delay>0){c.delay-=dt;return;}
  var d=c.target-c.face;if(d!==0){var s=dt*7;c.face=Math.abs(d)<=s?c.target:c.face+(d>0?s:-s);}
 });
 for(var i=pops.length-1;i>=0;i--){var p=pops[i];p.t+=dt;p.x+=p.vx*dt;p.y+=p.vy*dt;p.vy+=240*dt;if(p.t>0.6)pops.splice(i,1);}
 for(var j=floaters.length-1;j>=0;j--){floaters[j].t+=dt;if(floaters[j].t>1)floaters.splice(j,1);}
 for(var q=confetti.length-1;q>=0;q--){var f=confetti[q];f.t+=dt;f.x+=f.vx*dt;f.y+=f.vy*dt;f.vy+=520*dt;if(f.t>2.4)confetti.splice(q,1);}
 if(shake>0)shake-=dt;
 if(hintT>0){hintT-=dt;if(hintT<=0)hintCards=[];}
 if(state==='peek'){peekLeft-=dt;if(peekLeft<=0)hideAll();}
 else if(state==='play'){
  if(cfg.time){timeLeft-=dt;if(timeLeft<=0){timeLeft=0;lose("Time's up!");return;}}
  if(!pend&&pk<=0&&!hintCards.length){idleT+=dt;if(idleT>15&&autoUsed<D.ah){idleT=0;if(useHint(true))autoUsed++;}}else idleT=0;
  if(pk>0){pk-=dt;if(pk<=0){cards.forEach(function(c){if(!c.matched&&first.indexOf(c)<0){c.target=0;c.delay=0;}});}}
  if(pend){pend.t-=dt;if(pend.t<=0)resolvePend();}
 }
}

/* ---------- drawing ---------- */
function rr(x,y,w,h,r){ctx.beginPath();if(ctx.roundRect)ctx.roundRect(x,y,w,h,r);else ctx.rect(x,y,w,h);}
function starPath(cx,cy,R,r,rot){ctx.beginPath();for(var i=0;i<10;i++){var an=-Math.PI/2+rot+i*Math.PI/5,rad=i%2?r:R;if(i===0)ctx.moveTo(cx+Math.cos(an)*rad,cy+Math.sin(an)*rad);else ctx.lineTo(cx+Math.cos(an)*rad,cy+Math.sin(an)*rad);}ctx.closePath();}
function smallStar(cx,cy,R,filled){starPath(cx,cy,R,R*0.45,0);if(filled){ctx.fillStyle='#FBBF24';ctx.fill();ctx.strokeStyle='#B45309';ctx.lineWidth=1.2;ctx.stroke();}else{ctx.fillStyle=DARK?'rgba(255,255,255,0.12)':'rgba(120,100,160,0.18)';ctx.fill();ctx.strokeStyle=DARK?'rgba(255,255,255,0.25)':'rgba(120,100,160,0.45)';ctx.lineWidth=1.2;ctx.stroke();}}
function padlock(cx,cy,s,col){ctx.strokeStyle=col;ctx.lineWidth=s*0.28;ctx.lineCap='round';ctx.beginPath();ctx.arc(cx,cy-s*0.1,s*0.42,Math.PI,0);ctx.stroke();ctx.fillStyle=col;rr(cx-s*0.68,cy-s*0.1,s*1.36,s*1.05,s*0.2);ctx.fill();ctx.fillStyle='rgba(0,0,0,0.35)';ctx.beginPath();ctx.arc(cx,cy+s*0.35,s*0.14,0,7);ctx.fill();}
function mascot(x,y,s){ctx.save();ctx.translate(x,y);ctx.fillStyle='#3B1D6E';ctx.beginPath();ctx.arc(0,-6*s,17*s,0,7);ctx.arc(-11*s,-18*s,8*s,0,7);ctx.arc(11*s,-18*s,8*s,0,7);ctx.arc(0,-23*s,9*s,0,7);ctx.fill();ctx.fillStyle='#A0693F';ctx.beginPath();ctx.arc(0,0,13.5*s,0,7);ctx.fill();ctx.fillStyle='#3B1D6E';ctx.beginPath();ctx.arc(0,-4*s,14*s,Math.PI*1.05,Math.PI*1.95);ctx.fill();ctx.fillStyle='#fff';ctx.beginPath();ctx.ellipse(-5*s,0,3.4*s,4*s,0,0,7);ctx.ellipse(5*s,0,3.4*s,4*s,0,0,7);ctx.fill();ctx.fillStyle='#2A1250';ctx.beginPath();ctx.arc(-4.2*s,.5*s,2*s,0,7);ctx.arc(5.8*s,.5*s,2*s,0,7);ctx.fill();ctx.fillStyle='rgba(244,114,182,0.5)';ctx.beginPath();ctx.arc(-8.5*s,5.5*s,2.6*s,0,7);ctx.arc(8.5*s,5.5*s,2.6*s,0,7);ctx.fill();ctx.strokeStyle='#BE185D';ctx.lineWidth=1.8*s;ctx.beginPath();ctx.arc(0,5.5*s,4*s,0.15*Math.PI,0.85*Math.PI);ctx.stroke();ctx.restore();}
function pill(x,y,w,h,fill,txt,tc,font){ctx.fillStyle=fill;rr(x,y,w,h,h/2);ctx.fill();ctx.fillStyle=tc;ctx.font=font||'bold 13px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(txt,x+w/2,y+h/2+1);ctx.textBaseline='alphabetic';}
function button(id,x,y,w,h,fill,txt,tc,font){btns.push({id:id,x:x,y:y,w:w,h:h});pill(x,y,w,h,fill,txt,tc,font);}

function drawCard(c){
 var cs=lay.cs,k=Math.abs(1-2*c.face),open=c.face>0.5,x=c.x,y=c.y;
 var lift=(!c.matched&&open&&state==='play')?-3:0;
 ctx.save();ctx.translate(x,y+lift);
 var pulse=c.matched&&!c.dead?1+0.03*Math.sin(t*5+c.slot):1;ctx.scale(Math.max(0.02,k)*pulse,pulse);
 var hs=cs/2;
 if(!open){
  var g=ctx.createLinearGradient(0,-hs,0,hs);g.addColorStop(0,'#A78BFA');g.addColorStop(1,'#6D28D9');ctx.fillStyle=g;rr(-hs,-hs,cs,cs,cs*0.18);ctx.fill();
  ctx.strokeStyle='rgba(255,255,255,0.85)';ctx.lineWidth=2;ctx.stroke();
  ctx.setLineDash([3,4]);ctx.strokeStyle='rgba(255,255,255,0.55)';ctx.lineWidth=1.5;rr(-hs+5,-hs+5,cs-10,cs-10,cs*0.12);ctx.stroke();ctx.setLineDash([]);
  starPath(0,-cs*0.12,cs*0.16,cs*0.07,0);ctx.fillStyle='#fff';ctx.fill();
  ctx.fillStyle='#fff';ctx.font='italic 800 '+Math.max(9,Math.floor(cs*0.2))+'px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText('iStylist',0,cs*0.16);ctx.textBaseline='alphabetic';
 } else {
  if(c.id===-1){var bg=ctx.createLinearGradient(0,-hs,0,hs);bg.addColorStop(0,'#3B1D6E');bg.addColorStop(1,'#1F1235');ctx.fillStyle=bg;rr(-hs,-hs,cs,cs,cs*0.18);ctx.fill();ctx.strokeStyle=c.dead?'#6B7280':'#EF4444';ctx.lineWidth=3;ctx.stroke();
   if(LOGO.complete&&LOGO.naturalWidth)ctx.drawImage(LOGO,-cs*0.3,-cs*0.3,cs*0.6,cs*0.6);ctx.font=Math.floor(cs*0.38)+'px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText('💥',cs*0.2,-cs*0.2);ctx.textBaseline='alphabetic';}
  else {
   var pal=c.id===-2?['#FDE68A','#F59E0B']:PAL[c.item%8];
   ctx.fillStyle=DARK?'#2F2552':'#FFF1F7';rr(-hs,-hs,cs,cs,cs*0.18);ctx.fill();
   var gl=ctx.createLinearGradient(0,-hs,0,hs);gl.addColorStop(0,pal[0]);gl.addColorStop(1,pal[1]);
   ctx.strokeStyle=c.matched?'#FDE047':gl;ctx.lineWidth=c.matched?4:3;rr(-hs+1.5,-hs+1.5,cs-3,cs-3,cs*0.17);ctx.stroke();
   ctx.fillStyle='rgba('+(c.matched?'253,224,71':'244,114,182')+',0.18)';rr(-hs+4,-hs+4,cs-8,cs*0.4,cs*0.12);ctx.fill();
   ctx.font=Math.floor(cs*0.52)+'px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle='#000';ctx.fillText(c.id===-2?'⭐':ITEMS[c.item],0,cs*0.03);ctx.textBaseline='alphabetic';
   if(c.matched){ctx.fillStyle='#FDE047';var sx=hs-8,sy=-hs+8;starPath(sx,sy,6,2.8,t);ctx.fill();}
  }
  if(c.dead){ctx.fillStyle='rgba(0,0,0,0.35)';rr(-hs,-hs,cs,cs,cs*0.18);ctx.fill();}
 }
 if(hintCards.indexOf(c)>=0&&!c.matched){var hp=0.5+0.5*Math.sin(t*10);ctx.strokeStyle='rgba(253,224,71,'+(0.6+0.4*hp)+')';ctx.lineWidth=5;rr(-hs-1,-hs-1,cs+2,cs+2,cs*0.2);ctx.stroke();ctx.fillStyle='rgba(253,224,71,'+(0.12+0.18*hp)+')';rr(-hs,-hs,cs,cs,cs*0.18);ctx.fill();}
 ctx.restore();
}

function header(){
 btns=[];
 // top row
 button('back',12,8,62,30,CHIP,'\u2039 Map',CHIPT,'bold 13px system-ui');
 mascot(98,38,0.7);
 ctx.textAlign='center';ctx.fillStyle=T1;ctx.font='italic 800 17px system-ui';ctx.fillText('iStylist',W/2+6,24);ctx.fillStyle=ACC;ctx.font='italic 800 14px system-ui';ctx.fillText('Memory Match',W/2+6,40);
 if(state==='peek'||state==='play'){button('pause',W-52,8,40,30,CHIP,'',CHIPT);ctx.fillStyle=CHIPT;ctx.fillRect(W-39,16,4,14);ctx.fillRect(W-31,16,4,14);}
 // stat pills
 var pw=(W-24-16)/3,py=48;
 [['Score',score,'🏆'],['Moves',moves,'👣'],[cfg.time?'Time':'Combo',cfg.time?Math.ceil(timeLeft)+'s':'x'+Math.max(1,combo),cfg.time?'⏱':'🔥']].forEach(function(s,i){
  var x=12+i*(pw+8);ctx.fillStyle=PANEL;rr(x,py,pw,38,14);ctx.fill();
  ctx.font='16px sans-serif';ctx.textAlign='left';ctx.textBaseline='middle';ctx.fillStyle='#000';ctx.fillText(s[2],x+8,py+20);
  ctx.textBaseline='alphabetic';ctx.fillStyle=T2;ctx.font='11px system-ui';ctx.fillText(s[0],x+32,py+15);
  ctx.fillStyle=(s[0]==='Moves'&&moves<=3)||(s[0]==='Time'&&timeLeft<=8)?'#DC2626':T1;ctx.font='bold 16px system-ui';ctx.fillText(s[1],x+32,py+32);
 });
 // banner
 var by=94,col=TCOL[cfg.tier];
 ctx.fillStyle=DARK?'rgba(139,92,246,0.28)':'rgba(196,181,253,0.55)';rr(12,by,W-24,26,13);ctx.fill();
 ctx.fillStyle=T1;ctx.font='bold 13px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';
 var msg=state==='peek'?'Memorize the cards!':state==='play'?(pk>0?'Peeking...':'Find the matching pairs!'):'Level '+level;
 ctx.fillText(msg,W/2-18,by+14);ctx.textBaseline='alphabetic';
 ctx.fillStyle=col;rr(W-92,by+2,76,22,11);ctx.fill();ctx.fillStyle='#fff';ctx.font='bold 12px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText('Level '+level,W-54,by+14);ctx.textBaseline='alphabetic';
 if(state==='peek'){var k=Math.max(0,peekLeft/cfg.peek);ctx.fillStyle='rgba(255,255,255,0.7)';rr(12,by+28,W-24,6,3);ctx.fill();ctx.fillStyle=col;rr(12,by+28,(W-24)*k,6,3);ctx.fill();}
}
function footer(){
 var y=H-BOTTOM+8;
 ctx.fillStyle=PANEL;rr(12,y,W-24,52,16);ctx.fill();
 ctx.fillStyle=T1;ctx.font='bold 13px system-ui';ctx.textAlign='left';ctx.fillText('Pairs '+pairsDone+'/'+cfg.pairs,24,y+22);
 ctx.fillStyle=T2;ctx.font='11px system-ui';ctx.fillText(TWN[cfg.tier],24,y+40);
 if(state==='peek')button('skip',W-150,y+8,126,36,'#EC4899','Hide now',"#fff",'bold 14px system-ui');
 else if(state==='play'){var can=peeksLeft>0&&!pend&&pk<=0&&!first.length,canH=(D.hc>0?moves>D.hc:hintsLeft>0)&&!pend&&pk<=0;button('peek',W-96,y+8,84,36,can?'#8B5CF6':CHIP,'👁 Peek '+peeksLeft,can?'#fff':CHIPT,'bold 13px system-ui');button('hint',W-188,y+8,84,36,canH?'#F59E0B':CHIP,(D.hc>0?'💡 Hint -'+D.hc:'💡 Hint '+hintsLeft),canH?'#fff':CHIPT,'bold 13px system-ui');}
}
function drawPlay(){
 header();
 ctx.save();if(shake>0)ctx.translate((Math.random()-0.5)*6,0);
 cards.forEach(function(c){if(!c.matched)drawCard(c);});
 cards.forEach(function(c){if(c.matched)drawCard(c);});
 pops.forEach(function(p){ctx.globalAlpha=Math.max(0,1-p.t/0.6);ctx.fillStyle=p.col;ctx.beginPath();ctx.arc(p.x,p.y,3.5,0,7);ctx.fill();ctx.globalAlpha=1;});
 ctx.restore();
 floaters.forEach(function(f){ctx.globalAlpha=Math.max(0,1-f.t);ctx.font='bold 17px system-ui';ctx.textAlign='center';ctx.lineWidth=4;ctx.strokeStyle='rgba(255,255,255,0.95)';ctx.strokeText(f.s,f.x,f.y+14-f.t*26);ctx.fillStyle='#BE185D';ctx.fillText(f.s,f.x,f.y+14-f.t*26);ctx.globalAlpha=1;});
 footer();
}
function dim(){ctx.fillStyle='rgba(76,29,149,0.5)';ctx.fillRect(0,0,W,H);}
function cardBox(h){var bw=Math.min(W-30,320),bx=(W-bw)/2,by=Math.max(14,Math.min(H*0.18,H-h-14));ctx.fillStyle=DARK?'#241B45':'#fff';rr(bx,by,bw,h,22);ctx.fill();return {bw:bw,bx:bx,by:by};}
function diffChips(bx,bw,y){var cw=(bw-40-16)/3,k=0;for(var key in DIFFS){var x=bx+20+k*(cw+8);btns.push({id:'d:'+key,x:x,y:y,w:cw,h:34});pill(x,y,cw,34,key===diff?'#7C3AED':CHIP,DIFFS[key].n,key===diff?'#fff':CHIPT);k++;}}
function drawReady(){
 dim();var b=cardBox(344);ctx.textAlign='center';ctx.fillStyle=T1;ctx.font='bold 22px system-ui';ctx.fillText('Level '+level,W/2,b.by+34);
 var lines=[],tw=TW[cfg.tier];
 if(cfg.k===0&&cfg.tier>0){ctx.fillStyle='#F59E0B';rr(W/2-62,b.by+44,124,22,11);ctx.fill();ctx.fillStyle='#fff';ctx.font='bold 12px system-ui';ctx.fillText('\u2605 NEW TWIST',W/2,b.by+59);}
 ctx.fillStyle=TCOL[cfg.tier];ctx.font='bold 15px system-ui';ctx.fillText(TWN[cfg.tier],W/2,b.by+(cfg.k===0&&cfg.tier>0?84:62));
 lines.push('Memorize '+cfg.pairs+' pairs, then they flip over!');
 if(tw.timer)lines.push('\u23f1 Beat the clock: '+cfg.time+'s');
 if(tw.bomb)lines.push('💣 '+tw.bomb+' bomb card'+(tw.bomb>1?'s':'')+': flipping one costs 2 moves');
 if(tw.shuffle)lines.push('🔀 Cards shuffle every '+tw.shuffle+' misses');
 if(tw.wild)lines.push('\u2b50 Wild card matches a pair for you');
 ctx.fillStyle=T2;ctx.font='12px system-ui';var ly=b.by+(cfg.k===0&&cfg.tier>0?104:84);
 lines.slice(0,3).forEach(function(s,i){ctx.fillText(s,W/2,ly+i*17);});
 diffChips(b.bx,b.bw,b.by+170);
 ctx.fillStyle=ACC;ctx.font='12px system-ui';ctx.fillText('Points x'+D.mult+' \u00b7 '+cfg.moves+' moves \u00b7 peek '+cfg.peek.toFixed(1)+'s',W/2,b.by+226);
 button('start',W/2-80,b.by+240,160,46,'#EC4899','Start level '+level,'#fff','bold 17px system-ui');
 button('map',W/2-70,b.by+294,140,34,CHIP,'Level map',CHIPT,'bold 14px system-ui');
}
function drawEnd(){
 dim();var won=state==='won',last=won&&level>=MAXL,b=cardBox(won?306:282);ctx.textAlign='center';ctx.fillStyle=T1;ctx.font='bold 22px system-ui';
 ctx.fillText(won?'Level complete!':lostMsg,W/2,b.by+36);
 if(won){ctx.font='13px system-ui';ctx.fillStyle=T2;ctx.fillText('+'+score+' points  \u00b7  Total '+total,W/2,b.by+62);for(var i=0;i<3;i++)smallStar(W/2+(i-1)*40,b.by+92+(i===1?-6:0),i===1?19:15,i<lastStars);}
 else{ctx.font='13px system-ui';ctx.fillStyle=T2;ctx.fillText('Pairs found '+pairsDone+' / '+cfg.pairs+'. Try again!',W/2,b.by+64);}
 var cy=b.by+(won?124:84);diffChips(b.bx,b.bw,cy);
 button('go',W/2-80,cy+50,160,46,'#EC4899',won?(last?'Level map':'Next level'):'Try again','#fff','bold 17px system-ui');
 if(!last)button('map',W/2-70,cy+104,140,34,CHIP,'Level map',CHIPT,'bold 14px system-ui');
}
function drawPause(){
 dim();var b=cardBox(272);ctx.textAlign='center';ctx.fillStyle=T1;ctx.font='bold 24px system-ui';ctx.fillText('Paused',W/2,b.by+40);
 ctx.font='13px system-ui';ctx.fillStyle=T2;ctx.fillText('Cards stay hidden while you rest.',W/2,b.by+64);
 button('resume',W/2-90,b.by+84,180,48,'#EC4899','\u25b6  Continue','#fff','bold 18px system-ui');
 button('restart',W/2-90,b.by+146,180,40,CHIP,'Restart level',CHIPT,'bold 14px system-ui');
 button('map',W/2-90,b.by+198,180,40,CHIP,'Level map',CHIPT,'bold 14px system-ui');
}

/* ---------- level map ---------- */
var DY=104,mapScroll=0,mdrag=null,mapToast=null;
function maxScroll(){return Math.max(0,(MAXL-1)*DY+120+110-H);}
function clampS(s){return Math.max(0,Math.min(maxScroll(),s));}
function nodePos(l){var amp=Math.min(W*0.28,120);return {x:W/2+Math.sin((l-1)*0.95)*amp,y:H-120-(l-1)*DY+mapScroll};}
function centerOn(l){if(l<1)l=MAXL;mapScroll=clampS((l-1)*DY+120-0.45*H);}
function isNew(l){return (l-1)%5===0;}
function nodeR(l){return l===curLevel()?34:isNew(l)&&l>1?30:26;}
function burstShape(cx,cy,R,pts){ctx.beginPath();for(var i=0;i<pts*2;i++){var an=i*Math.PI/pts-Math.PI/2,rad=i%2?R*0.86:R;if(i===0)ctx.moveTo(cx+Math.cos(an)*rad,cy+Math.sin(an)*rad);else ctx.lineTo(cx+Math.cos(an)*rad,cy+Math.sin(an)*rad);}ctx.closePath();}
function drawNode(l,cur){
 var p=nodePos(l),R=nodeR(l),ch=isNew(l)&&l>1,locked=l>unlocked,done=starsOf(l)>0,isCur=l===cur;
 if(p.y<-70||p.y>H+70)return;
 ctx.save();
 if(isCur){var pu=0.5+0.5*Math.sin(t*4);ctx.fillStyle='rgba(244,114,182,'+(0.18+0.22*pu)+')';ctx.beginPath();ctx.arc(p.x,p.y,R+12+pu*8,0,7);ctx.fill();ctx.strokeStyle='rgba(255,255,255,0.9)';ctx.lineWidth=5;ctx.beginPath();ctx.arc(p.x,p.y,R+5,0,7);ctx.stroke();}
 var g=ctx.createLinearGradient(0,p.y-R,0,p.y+R);
 if(locked){g.addColorStop(0,DARK?'#4B4580':'#DDD6FE');g.addColorStop(1,DARK?'#2E2960':'#B8A9E8');}
 else if(isCur){g.addColorStop(0,'#F472B6');g.addColorStop(1,'#7C3AED');}
 else{g.addColorStop(0,'#F9A8D4');g.addColorStop(1,'#DB2777');}
 ctx.fillStyle=g;if(ch)burstShape(p.x,p.y,R+2,10);else{ctx.beginPath();ctx.arc(p.x,p.y,R,0,7);}
 ctx.fill();ctx.lineWidth=3.5;ctx.strokeStyle=ch?(locked?'#C4B5FD':'#FBBF24'):(locked?(DARK?'#6D64A8':'#C4B5FD'):'#fff');ctx.stroke();
 ctx.fillStyle='rgba(255,255,255,0.25)';ctx.beginPath();ctx.ellipse(p.x-R*0.2,p.y-R*0.5,R*0.5,R*0.2,0,0,7);ctx.fill();
 if(locked)padlock(p.x,p.y-4,R*0.42,DARK?'#A5A0D6':'#7C6FB0');
 else{ctx.fillStyle='#fff';ctx.font='bold '+(isCur?26:21)+'px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(l,p.x,p.y+1);}
 if(done){var sc=starsOf(l);for(var i=0;i<3;i++)smallStar(p.x+(i-1)*19,p.y+R+13+(i===1?-3:0),i===1?10:8.5,i<sc);}
 if(isNew(l)){var lab=locked?'Chapter '+(tierOf(l)+1):TWN[tierOf(l)];ctx.font='bold 11px system-ui';var tw=ctx.measureText(lab).width+18,ly=p.y-R-14;ctx.fillStyle=locked?(DARK?'#3B3560':'#E9E3FF'):TCOL[tierOf(l)];rr(p.x-tw/2,ly-10,tw,20,10);ctx.fill();ctx.fillStyle=locked?(DARK?'#B7B0E8':'#7C6FB0'):'#fff';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(lab,p.x,ly);}
 if(isCur){var by=p.y-R-(isNew(l)?44:22)+Math.sin(t*5)*3;ctx.fillStyle='#EC4899';rr(p.x-28,by-13,56,26,13);ctx.fill();ctx.beginPath();ctx.moveTo(p.x-6,by+12);ctx.lineTo(p.x+6,by+12);ctx.lineTo(p.x,by+19);ctx.fill();ctx.fillStyle='#fff';ctx.font='bold 13px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText('PLAY',p.x,by);var sd=p.x<W/2?1:-1;mascot(p.x+sd*(R+34),p.y+4,0.85);}
 ctx.restore();
}
function drawMap(){
 mapScroll=clampS(mapScroll);var cur=curLevel(),l;btns=[];
 ctx.lineCap='round';ctx.lineJoin='round';
 for(l=1;l<MAXL;l++){
  var p1=nodePos(l),p2=nodePos(l+1);if(p1.y<-80&&p2.y<-80)continue;if(p1.y>H+80&&p2.y>H+80)continue;
  var my=(p1.y+p2.y)/2;
  ctx.beginPath();ctx.moveTo(p1.x,p1.y);ctx.bezierCurveTo(p1.x,my,p2.x,my,p2.x,p2.y);ctx.setLineDash([]);ctx.strokeStyle=DARK?'rgba(255,255,255,0.14)':'rgba(255,255,255,0.75)';ctx.lineWidth=18;ctx.stroke();
  ctx.beginPath();ctx.moveTo(p1.x,p1.y);ctx.bezierCurveTo(p1.x,my,p2.x,my,p2.x,p2.y);
  if(l<unlocked){ctx.strokeStyle='#F472B6';ctx.lineWidth=9;ctx.stroke();}
  else{ctx.setLineDash([2,12]);ctx.strokeStyle=DARK?'rgba(196,181,253,0.6)':'rgba(124,58,237,0.35)';ctx.lineWidth=5;ctx.stroke();ctx.setLineDash([]);}
 }
 for(l=MAXL;l>=1;l--)drawNode(l,cur);
 ctx.textBaseline='alphabetic';
 var sum=0;for(var q=1;q<=MAXL;q++)sum+=starsOf(q);
 ctx.fillStyle=DARK?'#2A2150':'rgba(255,255,255,0.95)';rr(10,10,W-20,54,16);ctx.fill();
 ctx.fillStyle=T1;ctx.font='italic 800 18px system-ui';ctx.textAlign='left';ctx.fillText('iStylist Memory Match',24,32);ctx.font='12px system-ui';ctx.fillStyle=T2;ctx.fillText('50 levels \u00b7 a new twist every 5',24,52);
 ctx.textAlign='right';ctx.fillStyle=T1;ctx.font='bold 14px system-ui';ctx.fillText('\u2605 '+sum+'/'+MAXL*3,W-22,32);ctx.font='12px system-ui';ctx.fillStyle=T2;ctx.fillText(total+' pts',W-22,52);
 if(mapToast){ctx.globalAlpha=Math.max(0,1-mapToast.t/1.6);ctx.fillStyle='rgba(76,29,149,0.92)';var tw2=Math.min(W-40,260);rr(W/2-tw2/2,H-70,tw2,36,18);ctx.fill();ctx.fillStyle='#fff';ctx.font='bold 13px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(mapToast.s,W/2,H-52);ctx.globalAlpha=1;ctx.textBaseline='alphabetic';mapToast.t+=0.016;if(mapToast.t>1.6)mapToast=null;}
}
function mapTap(x,y){
 for(var l=1;l<=MAXL;l++){var p=nodePos(l),R=nodeR(l)+10;if(Math.hypot(p.x-x,p.y-y)<=R){
  if(l>unlocked){mapToast={s:'Finish level '+unlocked+' to unlock this',t:0};return;}
  openLevel(l);return;}}
}

function draw(){
 var gr=ctx.createLinearGradient(0,0,0,H);gr.addColorStop(0,DARK?'#1E1B3A':'#DBEAFE');gr.addColorStop(0.5,DARK?'#2E1065':'#F3E8FF');gr.addColorStop(1,DARK?'#1E1B3A':'#FDF2F8');ctx.fillStyle=gr;ctx.fillRect(0,0,W,H);
 for(var b=0;b<6;b++){ctx.fillStyle=DARK?'rgba(255,255,255,0.07)':'rgba(255,255,255,0.5)';ctx.beginPath();ctx.arc((b*83+t*8)%(W+60)-30,90+(b*47)%(H*0.5),10+b*3,0,7);ctx.fill();}
 ctx.textBaseline='alphabetic';btns=[];
 if(state==='map'){drawMap();return;}
 drawPlay();
 confetti.forEach(function(f){ctx.globalAlpha=Math.max(0,1-f.t/2.4);ctx.fillStyle=f.c;ctx.fillRect(f.x,f.y,f.r*2,f.r*1.2);ctx.globalAlpha=1;});
 if(state==='ready')drawReady();else if(state==='won'||state==='lost')drawEnd();else if(paused)drawPause();
}

/* ---------- input ---------- */
function hit(b,x,y){return b&&x>=b.x&&x<=b.x+b.w&&y>=b.y&&y<=b.y+b.h;}
function goMap(){paused=false;state='map';centerOn(curLevel()||level);}
function setPaused(v){if(v&&state!=='play'&&state!=='peek')return;paused=v;}
function onButton(id){
 if(id==='back'||id==='map'){goMap();return;}
 if(id==='pause'){setPaused(true);return;}
 if(id==='resume'){paused=false;return;}
 if(id==='restart'){openLevel(level);startLevel();return;}
 if(id==='start'){startLevel();return;}
 if(id==='skip'){peekLeft=0;return;}
 if(id==='peek'){usePeek();return;}
 if(id==='hint'){useHint(false);return;}
 if(id==='go'){
  if(state==='won'){if(level>=MAXL){goMap();return;}openLevel(level+1);if(tierOf(level)>tierOf(level-1))return;startLevel();return;}
  openLevel(level);startLevel();return;
 }
 if(id.indexOf('d:')===0){diff=id.slice(2);D=DIFFS[diff];try{localStorage.setItem('istylist_memory_diff',diff);}catch(e){}if(state==='ready')openLevel(level);return;}
}
function press(e){
 e.preventDefault();var rect=cv.getBoundingClientRect(),x=e.clientX-rect.left,y=e.clientY-rect.top;
 if(state==='map'){mdrag={x:x,y:y,s:mapScroll,moved:false};return;}
 for(var i=0;i<btns.length;i++){if(hit(btns[i],x,y)){onButton(btns[i].id);return;}}
 if(state!=='play'||paused)return;
 for(var j=0;j<cards.length;j++){var c=cards[j];if(Math.abs(c.x-x)<=lay.cs/2&&Math.abs(c.y-y)<=lay.cs/2){flip(c);return;}}
}
cv.addEventListener('pointerdown',press);
cv.addEventListener('pointermove',function(e){if(!mdrag)return;var rect=cv.getBoundingClientRect(),dy=e.clientY-rect.top-mdrag.y;if(Math.abs(dy)>6)mdrag.moved=true;if(mdrag.moved)mapScroll=clampS(mdrag.s+dy);});
window.addEventListener('pointerup',function(){if(mdrag){var m=mdrag;mdrag=null;if(!m.moved&&state==='map')mapTap(m.x,m.y);}});
window.addEventListener('pointercancel',function(){mdrag=null;});
cv.addEventListener('wheel',function(e){if(state==='map'){mapScroll=clampS(mapScroll-e.deltaY);e.preventDefault();}},{passive:false});
window.__pause=function(){setPaused(true);};
window.__hint=function(){return useHint(false);};
window.addEventListener('message',function(e){if(e.data&&e.data.type==='istylist-pause')setPaused(true);});
document.addEventListener('visibilitychange',function(){if(document.hidden)setPaused(true);});
window.addEventListener('keydown',function(e){if((e.key==='Escape'||e.key==='p')&&(state==='play'||state==='peek'))setPaused(!paused);});
window.addEventListener('resize',resize);

/* ---------- boot ---------- */
resize();openLevel(1);goMap();
var last=performance.now();function loop(n){var dt=Math.min(0.033,(n-last)/1000);last=n;step(dt);draw();requestAnimationFrame(loop);}requestAnimationFrame(loop);
window.__m={
 get state(){return state},get cards(){return cards},get moves(){return moves},get score(){return score},get level(){return level},get unlocked(){return unlocked},get stars(){return stars},get cfg(){return cfg},get paused(){return paused},get pairsDone(){return pairsDone},get timeLeft(){return timeLeft},get lay(){return lay},get peeksLeft(){return peeksLeft},get combo(){return combo},
 get hintsLeft(){return hintsLeft},get autoUsed(){return autoUsed},setDiff:function(k){diff=k;D=DIFFS[k];},setMoves:function(v){moves=v;},get hintCards(){return hintCards},useHint:useHint,openLevel:openLevel,startLevel:startLevel,flip:flip,step:step,setPaused:setPaused,usePeek:usePeek,cfgOf:cfgOf,computeLayout:computeLayout,tierOf:tierOf,TIER_PAIRS:TIER_PAIRS,TW:TW,mapTap:mapTap,nodePos:nodePos,goMap:goMap,
 setSize:function(w,h){W=w;H=h;relayout(true);},get total(){return total}
};
})();

</script></body></html>
`;
