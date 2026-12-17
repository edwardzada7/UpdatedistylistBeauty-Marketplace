// Self-contained "iStylist Match" game (canvas, match-3) with a level map, special pieces and a new challenge every 5 levels.
// Same HTML is used by the mobile app inside a WebView (keep stylistMatchHtml.ts in the mobile repo in sync).
// Written as a raw template string so the game code stays readable: no backticks or dollar-braces allowed inside.
export const STYLIST_MATCH_HTML = String.raw`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<style>html,body{margin:0;height:100%;overflow:hidden;background:#F3E8FF;touch-action:none;-webkit-user-select:none;user-select:none;font-family:system-ui,sans-serif}canvas{display:block;width:100%;height:100%}</style></head><body><canvas id="c"></canvas><script>
(function(){
var LOGO=new Image();LOGO.src='data:image/png;base64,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';
function emit(o){try{o.type='istylist-game';if(window.ReactNativeWebView)window.ReactNativeWebView.postMessage(JSON.stringify(o));else if(window.parent&&window.parent!==window)window.parent.postMessage(o,'*');}catch(e){}}

/* ---------- settings & saved progress ---------- */
var DIFFS={easy:{n:'Easy',mv:6,g:0.8,bt:10,mult:1,from:8,h:4,hc:0,ah:99},medium:{n:'Medium',mv:0,g:1,bt:8,mult:1.5,from:4,h:99,hc:1,ah:2},hard:{n:'Hard',mv:-4,g:1.2,bt:6,mult:2,from:2,h:99,hc:2,ah:0}};
var diff='medium';try{diff=localStorage.getItem('istylist_match_diff')||'medium';}catch(e){}
if(!DIFFS[diff])diff='medium';
var D=DIFFS[diff],chips=[],startBtn=null,mapBtn=null,backBtn=null,total=0,lostMsg='Out of moves';
try{total=+localStorage.getItem('istylist_match_total')||0;}catch(e){}
var MAXL=30,unlocked=1,stars={},lastStars=0,startMoves=1;
try{
 unlocked=Math.min(MAXL,Math.max(1,+localStorage.getItem('istylist_match_unlocked')||0,+localStorage.getItem('istylist_match_level')||1));
 stars=JSON.parse(localStorage.getItem('istylist_match_stars')||'{}')||{};
}catch(e){}
function starsOf(l){return stars[l]||(l<unlocked?1:0);}
function curLevel(){return (unlocked>=MAXL&&stars[MAXL])?0:unlocked;}
function saveProg(){try{
 localStorage.setItem('istylist_match_unlocked',String(unlocked));
 localStorage.setItem('istylist_match_level',String(unlocked));
 localStorage.setItem('istylist_match_stars',JSON.stringify(stars));
 localStorage.setItem('istylist_match_total',String(total));
}catch(e){}}

/* a new challenge is introduced every five levels */
var CH={
 5:{n:'Frosted Glass',d:'Match on the glass tiles to break them.'},
 10:{n:'Locked Boxes',d:'Match beside a box to unlock it.'},
 15:{n:'Special Delivery',d:'Make special pieces to finish the level.'},
 20:{n:'Glass & Locks',d:'Glass and boxes together!'},
 25:{n:'Bomb Squad',d:'Defuse every logo bomb before time runs out.'},
 30:{n:'Grand Finale',d:'Everything at once. You can do this!'}
};

/* every five levels is a new world with its own board shape */
var WORLDS=[
 {n:'Square',c:'#EC4899',m:['#######','#######','#######','#######','#######','#######','#######']},
 {n:'Diamond',c:'#8B5CF6',m:['...#...','..###..','.#####.','#######','.#####.','..###..','...#...']},
 {n:'Hourglass',c:'#0EA5E9',m:['#######','.#####.','..###..','..###..','..###..','.#####.','#######']},
 {n:'Plus',c:'#10B981',m:['..###..','..###..','#######','#######','#######','..###..','..###..']},
 {n:'Heart',c:'#F43F5E',m:['.##.##.','#######','#######','#######','.#####.','..###..','...#...']},
 {n:'Ring',c:'#F59E0B',m:['#######','#######','##...##','##...##','##...##','#######','#######']}
];
function worldOf(l){return Math.min(WORLDS.length-1,Math.floor((l-1)/5));}
var mask=[];
function setMask(l){mask=WORLDS[worldOf(l)].m.map(function(row){return row.split('').map(function(ch){return ch==='#';});});}
function mkHole(){return {t:-9,hole:1,oy:0,s:1};}

/* ---------- theme ---------- */
var DARK=!!window.__DARK,CARD=DARK?'rgba(36,27,69,0.97)':'rgba(255,255,255,0.94)',T1=DARK?'#F5D0FE':'#4C1D95',T2=DARK?'#D8B4FE':'#6B21A8',CHIP=DARK?'#3B2F6B':'#EDE9FE',CHIPT=DARK?'#E9D5FF':'#6D28D9',ACC=DARK?'#F9A8D4':'#9D174D';
if(DARK)document.body.style.background='#0B1026';
var cv=document.getElementById('c'),ctx=cv.getContext('2d'),W=0,H=0,DPR=Math.min(window.devicePixelRatio||1,2);
var N=7,cs=40,ox=0,oy=0;
function resize(){W=cv.clientWidth;H=cv.clientHeight;cv.width=W*DPR;cv.height=H*DPR;ctx.setTransform(DPR,0,0,DPR,0,0);cs=Math.floor(Math.min((W-20)/N,(H-190)/N));ox=Math.floor((W-cs*N)/2);oy=Math.floor(110+(H-110-cs*N)/2);}
window.addEventListener('resize',resize);resize();

var EM=['💄','✂️','💅','🧴','🌸'],COL=[['#F472B6','#DB2777'],['#60A5FA','#2563EB'],['#C084FC','#7C3AED'],['#2DD4BF','#0D9488'],['#FB923C','#EA580C']];
var autoUsed=0,hintsLeft=3,hintPair=null,hintT=0,idleT=0,hintBtn=null,paused=false,pauseBtns=null,pauseBtn=null,level=1,grid=[],glass=[],moves=0,goals=[],score=0,state='map',sel=null,phase='idle',phT=0,swapA=null,swapB=null,swapBack=false,pops=[],floaters=[],fx=[],shake=0,drag=null,t=0;
function rnd(n){return Math.floor(Math.random()*n);}
function key(r,c){return r+','+c;}
function inb(r,c){return r>=0&&c>=0&&r<N&&c<N;}

/* ---------- level setup ---------- */
function levelCfg(l){
 var cfg={glass:0,box:0,bombs:l>=D.from?1:0,spec:0,extra:0,bombGoal:false,tile:true};
 if(l===5){cfg.glass=9;cfg.extra=3;cfg.bombs=0;}
 else if(l===10){cfg.box=5;cfg.extra=3;cfg.bombs=0;}
 else if(l===15){cfg.spec=4;cfg.extra=4;cfg.bombs=0;}
 else if(l===20){cfg.glass=8;cfg.box=5;cfg.extra=4;}
 else if(l===25){cfg.glass=6;cfg.bombs=3;cfg.bombGoal=true;cfg.extra=4;}
 else if(l===30){cfg.glass=8;cfg.box=5;cfg.spec=3;cfg.extra=6;cfg.tile=false;}
 else{if(l>5&&l%5>=3)cfg.glass=3+Math.floor(l/6);if(l>10&&l%5===4)cfg.box=2;}
 return cfg;
}
function shuffled(list){for(var i=list.length-1;i>0;i--){var j=rnd(i+1),x=list[i];list[i]=list[j];list[j]=x;}return list;}
function setupLevel(){
 D=DIFFS[diff];var ch=CH[level],cfg=levelCfg(level);
 function gn(n){return Math.max(4,Math.round(n*D.g));}
 var a=(level-1)%5,b=(a+2)%5;goals=[];
 if(cfg.tile){
  var sc=ch?0.6:1;
  goals.push({t:a,n:Math.max(4,Math.round(gn(8+Math.floor(level*0.8))*sc)),have:0});
  if(level>=8&&!ch)goals.push({t:b,n:gn(6+Math.floor(level*0.5)),have:0});
  if(level>=20&&!ch)goals.push({t:(a+4)%5,n:gn(6+Math.floor(level*0.4)),have:0});
 }
 if(ch&&cfg.glass)goals.push({k:'glass',n:cfg.glass,have:0});
 if(ch&&cfg.box)goals.push({k:'box',n:cfg.box,have:0});
 if(cfg.spec)goals.push({k:'spec',n:cfg.spec,have:0});
 if(cfg.bombGoal)goals.push({k:'bomb',n:cfg.bombs,have:0});
 moves=Math.max(12,22+Math.floor(goals.length*4)-Math.floor(level/6)+D.mv)+cfg.extra;
 startMoves=moves;score=0;lostMsg='Out of moves';
 var tries=0;
 do{
  grid=[];glass=[];setMask(level);
  for(var r=0;r<N;r++){grid.push([]);glass.push([]);for(var c=0;c<N;c++){if(!mask[r][c]){grid[r].push(mkHole());glass[r].push(0);continue;}var ty;do{ty=rnd(5);}while((c>=2&&grid[r][c-1].t===ty&&grid[r][c-2].t===ty)||(r>=2&&grid[r-1][c].t===ty&&grid[r-2][c].t===ty));grid[r].push({t:ty,oy:0,s:1});glass[r].push(0);}}
  var cells=[];for(var rr1=0;rr1<N;rr1++)for(var cc1=0;cc1<N;cc1++)if(mask[rr1][cc1])cells.push([rr1,cc1]);shuffled(cells);
  var used={};
  function take(pred){for(var i=0;i<cells.length;i++){var p=cells[i];if(!used[key(p[0],p[1])]&&(!pred||pred(p))){used[key(p[0],p[1])]=1;return p;}}return null;}
  var bt=cfg.bombs>=3?D.bt+2:D.bt;
  for(var bi=0;bi<cfg.bombs;bi++){var bp=take(function(p){return p[0]>=1&&p[0]<=N-2;});if(bp)grid[bp[0]][bp[1]]={t:-1,oy:0,s:1,timer:bt};}
  for(var xi=0;xi<cfg.box;xi++){var xp=take();if(xp)grid[xp[0]][xp[1]]={t:-2,oy:0,s:1};}
  for(var gi=0;gi<cfg.glass;gi++){var gp=take();if(gp)glass[gp[0]][gp[1]]=1;}
  tries++;
 }while(!hasMove()&&tries<40);
 sel=null;phase='idle';state='play';pops=[];floaters=[];fx=[];paused=false;hintsLeft=D.h;hintPair=null;hintT=0;idleT=0;autoUsed=0;
}
function openLevel(l){level=Math.max(1,Math.min(MAXL,l));setupLevel();state='ready';}

/* ---------- match analysis (pure) ---------- */
function same(r1,c1,r2,c2){var a=grid[r1][c1],b=grid[r2][c2];return !!a&&!!b&&a.t>=0&&a.t===b.t;}
function analyze(swp){
 var Hs=[],Vs=[],r,c,s;
 for(r=0;r<N;r++){s=0;for(c=1;c<=N;c++){if(c<N&&same(r,c,r,s))continue;if(c-s>=3)Hs.push({r:r,c:s,len:c-s,t:grid[r][s].t,h:true});s=c;}}
 for(c=0;c<N;c++){s=0;for(r=1;r<=N;r++){if(r<N&&same(r,c,s,c))continue;if(r-s>=3)Vs.push({r:s,c:c,len:r-s,t:grid[s][c].t,h:false});s=r;}}
 if(!Hs.length&&!Vs.length)return null;
 function lst(run){var o=[];for(var k=0;k<run.len;k++)o.push(run.h?[run.r,run.c+k]:[run.r+k,run.c]);return o;}
 function pref(list){
  if(swp)for(var i=0;i<list.length;i++)for(var j=0;j<swp.length;j++)if(list[i][0]===swp[j][0]&&list[i][1]===swp[j][1])return list[i];
  return list[Math.floor(list.length/2)];
 }
 var cells={},all=Hs.concat(Vs);
 all.forEach(function(run){lst(run).forEach(function(p){cells[key(p[0],p[1])]=1;});});
 var inter={},consumed=[];
 Hs.forEach(function(hr,hi){lst(hr).forEach(function(p){Vs.forEach(function(vr,vi){if(vr.t===hr.t&&p[1]===vr.c&&p[0]>=vr.r&&p[0]<vr.r+vr.len){inter[key(p[0],p[1])]=hr.t;consumed[hi]=1;consumed[Hs.length+vi]=1;}});});});
 var creates=[],used={};
 all.forEach(function(run,i){if(run.len>=5){var p=pref(lst(run));if(!used[key(p[0],p[1])]){used[key(p[0],p[1])]=1;creates.push({r:p[0],c:p[1],sp:'star',t:-3});}consumed[i]=1;}});
 for(var ik in inter){if(!used[ik]){var q=ik.split(',');used[ik]=1;creates.push({r:+q[0],c:+q[1],sp:'bomb',t:inter[ik]});}}
 all.forEach(function(run,i){if(run.len===4&&!consumed[i]){var p=pref(lst(run));if(!used[key(p[0],p[1])]){used[key(p[0],p[1])]=1;creates.push({r:p[0],c:p[1],sp:'brush',t:run.t,dir:run.h?'h':'v'});}}});
 return {cells:cells,creates:creates};
}
function comboAt(a,b){
 var x=grid[a[0]][a[1]],y=grid[b[0]][b[1]];if(!x||!y)return null;
 if(x.sp==='star'&&y.sp==='star')return {k:'all',a:a,b:b};
 if(x.sp==='star'||y.sp==='star'){var o=x.sp==='star'?y:x;if(o.t<0)return null;return {k:'star',color:o.t,osp:o.sp||null,a:a,b:b};}
 if(x.sp&&y.sp){if(x.sp==='brush'&&y.sp==='brush')return {k:'bb',a:a,b:b};if(x.sp==='bomb'&&y.sp==='bomb')return {k:'oo',a:a,b:b};return {k:'bo',a:a,b:b};}
 return null;
}
function sw(r1,c1,r2,c2){var x=grid[r1][c1];grid[r1][c1]=grid[r2][c2];grid[r2][c2]=x;}
function swapOk(r,c,r2,c2){
 var x=grid[r][c],y=grid[r2][c2];if(!x||!y||x.t===-2||y.t===-2||x.hole||y.hole)return false;
 sw(r,c,r2,c2);var ok=!!comboAt([r,c],[r2,c2])||!!analyze(null);sw(r,c,r2,c2);return ok;
}
/* best available swap: specials and combos first, then the biggest match */
function findHint(){
 var best=null,bv=-1;
 for(var r=0;r<N;r++)for(var c=0;c<N;c++)for(var d=0;d<2;d++){
  var r2=r+(d?1:0),c2=c+(d?0:1);if(r2>=N||c2>=N||!swapOk(r,c,r2,c2))continue;
  sw(r,c,r2,c2);var cb=comboAt([r,c],[r2,c2]),an=cb?null:analyze([[r,c],[r2,c2]]);sw(r,c,r2,c2);
  var v=cb?200:an?an.creates.length*40+Object.keys(an.cells).length:0;
  if(v>bv){bv=v;best=[[r,c],[r2,c2]];}
 }
 return best;
}
/* easy: a few free hints; medium: costs 1 move; hard: costs 2 moves (never takes your last move) */
function useHint(auto){
 if(state!=='play'||paused||phase!=='idle')return false;
 if(!auto){if(D.hc>0){if(moves<=D.hc)return false;}else if(hintsLeft<=0)return false;}
 var h=findHint();if(!h)return false;
 if(!auto){if(D.hc>0){moves-=D.hc;say('Hint! -'+D.hc+' move'+(D.hc>1?'s':''));}else hintsLeft--;}
 hintPair=h;hintT=3;return true;
}
function hasMove(){for(var r=0;r<N;r++)for(var c=0;c<N;c++){if(c+1<N&&swapOk(r,c,r,c+1))return true;if(r+1<N&&swapOk(r,c,r+1,c))return true;}return false;}

/* ---------- special piece effects ---------- */
function dominantColor(){var cnt=[0,0,0,0,0],best=0;for(var r=0;r<N;r++)for(var c=0;c<N;c++){var g=grid[r][c];if(g&&g.t>=0)cnt[g.t]++;}for(var i=1;i<5;i++)if(cnt[i]>cnt[best])best=i;return best;}
function effectCells(r,c,tl){
 var out=[],k,dr,dc;
 if(tl.sp==='brush'){if(tl.dir==='h')for(k=0;k<N;k++)out.push([r,k]);else for(k=0;k<N;k++)out.push([k,c]);}
 else if(tl.sp==='bomb'){for(dr=-2;dr<=2;dr++)for(dc=-2;dc<=2;dc++)if(Math.abs(dr)+Math.abs(dc)<=2&&inb(r+dr,c+dc))out.push([r+dr,c+dc]);}
 else if(tl.sp==='star'){var col=dominantColor();for(var rr2=0;rr2<N;rr2++)for(var cc2=0;cc2<N;cc2++){var g=grid[rr2][cc2];if(g&&g.t===col)out.push([rr2,cc2]);}}
 return out;
}
function expand(kill,acts){
 var q=Object.keys(kill),done={};
 while(q.length){
  var k=q.pop();if(done[k])continue;done[k]=1;
  var p=k.split(','),r=+p[0],c=+p[1],tl=grid[r][c];
  if(!tl||!tl.sp)continue;
  acts.push({r:r,c:c,sp:tl.sp,dir:tl.dir});
  effectCells(r,c,tl).forEach(function(pp){var kk=key(pp[0],pp[1]);if(!kill[kk]&&grid[pp[0]][pp[1]]&&!grid[pp[0]][pp[1]].hole){kill[kk]=1;q.push(kk);}});
 }
}
function addFx(acts){
 acts.forEach(function(a){
  if(a.sp==='brush')fx.push({k:'beam',h:a.dir==='h',r:a.r,c:a.c,t:0});
  else if(a.sp==='bomb')fx.push({k:'ring',r:a.r,c:a.c,t:0});
  else if(a.sp==='star'){fx.push({k:'flash',t:0});shake=Math.max(shake,0.25);}
  else if(a.sp==='combo'){fx.push({k:'flash',t:0});fx.push({k:'ring',r:a.r,c:a.c,t:0});shake=Math.max(shake,0.35);}
 });
}
function bumpGoal(kind){for(var i=0;i<goals.length;i++)if(goals[i].k===kind&&goals[i].have<goals[i].n)goals[i].have++;}
function say(s){floaters.push({x:W/2,y:oy-10+floaters.length*22,t:0,s:s});}

/* clears the cells in kill, builds the specials in creates; base = matched cells (for defusing neighbours) */
function applyKill(kill,base,creates,extraActs,bonus){
 var acts=extraActs||[],keep={},adj={},i;
 creates.forEach(function(cr){var tl=grid[cr.r][cr.c];if(tl&&!tl.sp){delete kill[key(cr.r,cr.c)];keep[key(cr.r,cr.c)]=cr;}});
 expand(kill,acts);
 Object.keys(base).forEach(function(k){var p=k.split(',');[[1,0],[-1,0],[0,1],[0,-1]].forEach(function(d){var nr=+p[0]+d[0],nc=+p[1]+d[1];if(inb(nr,nc)){var nt=grid[nr][nc];if(nt&&(nt.t===-1||nt.t===-2)&&!kill[key(nr,nc)])adj[key(nr,nc)]=1;}});});
 for(var ak in adj)kill[ak]=1;
 var tiles=0,defused=0,unlockedBoxes=0,broke=0;
 Object.keys(kill).forEach(function(k){
  var p=k.split(','),r=+p[0],c=+p[1],tl=grid[r][c];if(!tl||tl.hole)return;
  var e;
  if(tl.t>=0){tiles++;for(var gi=0;gi<goals.length;gi++)if(!goals[gi].k&&goals[gi].t===tl.t&&goals[gi].have<goals[gi].n)goals[gi].have++;e=EM[tl.t];}
  else if(tl.t===-1){defused++;bumpGoal('bomb');e='💥';}
  else if(tl.t===-2){unlockedBoxes++;bumpGoal('box');e='🔓';}
  else e='✨';
  pops.push({x:ox+c*cs+cs/2,y:oy+r*cs+cs/2,t:0,e:e});
  grid[r][c]=null;
  if(glass[r][c]){glass[r][c]=0;broke++;bumpGoal('glass');pops.push({x:ox+c*cs+cs/2,y:oy+r*cs+cs/2,t:0,e:'💠'});}
 });
 score+=tiles*10+defused*50+unlockedBoxes*30+broke*20+acts.length*30+(bonus||0);
 var made=false;
 creates.forEach(function(cr){
  var k=key(cr.r,cr.c);if(!keep[k]||kill[k])return;
  grid[cr.r][cr.c]={t:cr.t,sp:cr.sp,dir:cr.dir,oy:0,ox:0,s:1};bumpGoal('spec');made=true;
  say(cr.sp==='star'?'Rainbow Star!':cr.sp==='bomb'?'Perfume Bomb!':'Beauty Brush!');
 });
 if(defused)say('Bomb defused! +'+defused*50);
 if(unlockedBoxes)say('Unlocked! +'+unlockedBoxes*30);
 if(broke)say('Glass broken! +'+broke*20);
 if(!made&&!defused&&!unlockedBoxes&&!broke)floaters.push({x:W/2,y:oy-10,t:0,s:tiles>=5?'Sweet! +'+tiles*10:'+'+tiles*10});
 addFx(acts);
 phase='pop';phT=0;
}
function resolve(swp){
 var an=analyze(swp);if(!an)return false;
 var kill={};for(var k in an.cells)kill[k]=1;
 applyKill(kill,an.cells,an.creates,[],0);
 return true;
}
function doCombo(cb){
 var kill={},acts=[],b=cb.b,r,c,i;
 var x=grid[cb.a[0]][cb.a[1]],y=grid[cb.b[0]][cb.b[1]];
 function addCell(rr,cc){if(inb(rr,cc)&&grid[rr][cc]&&!grid[rr][cc].hole)kill[key(rr,cc)]=1;}
 function strip(){if(x)x.sp=null;if(y)y.sp=null;}
 if(cb.k==='all'){strip();for(r=0;r<N;r++)for(c=0;c<N;c++)addCell(r,c);acts.push({r:b[0],c:b[1],sp:'combo'});}
 else if(cb.k==='star'){
  var o=x.sp==='star'?y:x,st=x.sp==='star'?x:y,n=0;st.sp=null;kill[key(cb.a[0],cb.a[1])]=1;kill[key(cb.b[0],cb.b[1])]=1;
  for(r=0;r<N;r++)for(c=0;c<N;c++){var g=grid[r][c];if(g&&g.t===cb.color){kill[key(r,c)]=1;if(cb.osp&&g!==o){g.sp=cb.osp;g.dir=(n++%2)?'h':'v';}}}
  acts.push({r:b[0],c:b[1],sp:'combo'});
 }
 else if(cb.k==='bb'){strip();for(i=0;i<N;i++){addCell(b[0],i);addCell(i,b[1]);}acts.push({r:b[0],c:b[1],sp:'combo'});}
 else if(cb.k==='bo'){strip();for(i=-1;i<=1;i++)for(var j=0;j<N;j++){addCell(b[0]+i,j);addCell(j,b[1]+i);}acts.push({r:b[0],c:b[1],sp:'combo'});}
 else if(cb.k==='oo'){strip();for(r=0;r<N;r++)for(c=0;c<N;c++)if(Math.abs(r-b[0])+Math.abs(c-b[1])<=4)addCell(r,c);acts.push({r:b[0],c:b[1],sp:'combo'});}
 say(cb.k==='all'?'Board Blast!':'Combo!');
 applyKill(kill,{},[],acts,100);
}

/* ---------- gameplay ---------- */
function cellAt(x,y){var c=Math.floor((x-ox)/cs),r=Math.floor((y-oy)/cs);if(r<0||c<0||r>=N||c>=N||!mask[r][c])return null;return [r,c];}
function trySwap(a,b){
 if(phase!=='idle'||state!=='play')return;
 hintPair=null;idleT=0;
 if(Math.abs(a[0]-b[0])+Math.abs(a[1]-b[1])!==1){sel=b;return;}
 var x=grid[a[0]][a[1]],y=grid[b[0]][b[1]];
 if(!x||!y)return;
 if(x.t===-2||y.t===-2||x.hole||y.hole){shake=0.15;sel=null;return;}
 sw(a[0],a[1],b[0],b[1]);swapA=a;swapB=b;swapBack=false;phase='swap';phT=0;sel=null;
 grid[a[0]][a[1]].ox=(b[1]-a[1])*cs*-1;grid[a[0]][a[1]].oy=(b[0]-a[0])*cs*-1;grid[b[0]][b[1]].ox=(a[1]-b[1])*cs*-1;grid[b[0]][b[1]].oy=(a[0]-b[0])*cs*-1;
}
function gravity(){
 for(var c=0;c<N;c++){
  var bot=N-1;
  while(bot>=0){
   if(!mask[bot][c]){bot--;continue;}
   var top=bot;while(top>0&&mask[top-1][c])top--;
   var w=bot;
   for(var r=bot;r>=top;r--){if(grid[r][c]){if(w!==r){grid[w][c]=grid[r][c];grid[r][c]=null;grid[w][c].oy=-(w-r)*cs+(grid[w][c].oy||0);}w--;}}
   for(var r2=w;r2>=top;r2--)grid[r2][c]={t:rnd(5),oy:-(w-top+1)*cs,s:1};
   bot=top-1;
  }
 }
 phase='fall';phT=0;
}
function reshuffle(){
 var tries=0;
 do{
  var flat=[];for(var r=0;r<N;r++)for(var c=0;c<N;c++)if(grid[r][c].t>=0)flat.push(grid[r][c].t);
  shuffled(flat);var k=0;
  for(var r2=0;r2<N;r2++)for(var c2=0;c2<N;c2++)if(grid[r2][c2].t>=0)grid[r2][c2].t=flat[k++];
  tries++;
 }while((analyze(null)||!hasMove())&&tries<50);
}
function checkEnd(){
 var done=goals.every(function(g){return g.have>=g.n;});
 if(done){
  state='won';
  var gain=Math.round((score+moves*20)*D.mult);total+=gain;score=gain;
  var ratio=moves/Math.max(1,startMoves);lastStars=ratio>=0.4?3:ratio>=0.2?2:1;
  stars[level]=Math.max(stars[level]||0,lastStars);
  if(level>=unlocked&&level<MAXL)unlocked=level+1;
  saveProg();emit({game:'match',score:total});return;
 }
 var bx=false;for(var r=0;r<N;r++)for(var c=0;c<N;c++){var q=grid[r][c];if(q&&q.t===-1&&q.timer<=0)bx=true;}
 if(bx){state='lost';lostMsg='The logo bomb exploded!';shake=0.5;return;}
 if(moves<=0){state='lost';lostMsg='Out of moves';return;}
 if(!hasMove())reshuffle();
}
function tickBombs(){for(var r=0;r<N;r++)for(var c=0;c<N;c++){var q=grid[r][c];if(q&&q.t===-1)q.timer--;}}
function step(dt){
 if(paused)return;
 t+=dt;
 if(state==='play'&&phase==='idle'){idleT+=dt;if(hintPair){hintT-=dt;if(hintT<=0)hintPair=null;}else if(idleT>12){idleT=0;if(autoUsed<D.ah){var ah=findHint();if(ah){hintPair=ah;hintT=3;autoUsed++;}}}}else{idleT=0;if(phase!=='idle')hintPair=null;}
 for(var r=0;r<N;r++)for(var c=0;c<N;c++){var g=grid[r]&&grid[r][c];if(!g)continue;
  if(g.oy){var v=Math.max(6,Math.abs(g.oy)*9)*dt;if(Math.abs(g.oy)<=v)g.oy=0;else g.oy+=g.oy<0?v:-v;}
  if(g.ox){var v2=Math.max(6,Math.abs(g.ox)*14)*dt;if(Math.abs(g.ox)<=v2)g.ox=0;else g.ox+=g.ox<0?v2:-v2;}}
 for(var i=pops.length-1;i>=0;i--){pops[i].t+=dt;if(pops[i].t>0.35)pops.splice(i,1);}
 for(var j=floaters.length-1;j>=0;j--){floaters[j].t+=dt;if(floaters[j].t>0.9)floaters.splice(j,1);}
 for(var f=fx.length-1;f>=0;f--){fx[f].t+=dt;if(fx[f].t>0.5)fx.splice(f,1);}
 if(shake>0)shake-=dt;
 if(phase==='swap'){
  phT+=dt;var moving=false;
  for(var r2=0;r2<N;r2++)for(var c2=0;c2<N;c2++){var q=grid[r2][c2];if(q&&(q.ox||q.oy))moving=true;}
  if(!moving){
   if(swapBack){phase='idle';}
   else{
    var cb=comboAt(swapA,swapB),an=cb?null:analyze([swapA,swapB]);
    if(cb||an){moves--;tickBombs();if(cb)doCombo(cb);else resolve([swapA,swapB]);}
    else{
     sw(swapA[0],swapA[1],swapB[0],swapB[1]);
     var a=grid[swapA[0]][swapA[1]],b=grid[swapB[0]][swapB[1]];
     a.ox=(swapB[1]-swapA[1])*cs*-1;a.oy=(swapB[0]-swapA[0])*cs*-1;b.ox=(swapA[1]-swapB[1])*cs*-1;b.oy=(swapA[0]-swapB[0])*cs*-1;
     swapBack=true;shake=0.15;
    }
   }
  }
 }
 else if(phase==='pop'){phT+=dt;if(phT>0.28)gravity();}
 else if(phase==='fall'){
  var mv=false;for(var r3=0;r3<N;r3++)for(var c3=0;c3<N;c3++){var z=grid[r3][c3];if(z&&(z.oy||z.ox))mv=true;}
  if(!mv){if(!resolve(null)){phase='idle';checkEnd();}}
 }
}

/* ---------- drawing helpers ---------- */
function rr(x,y,w,h,r){ctx.beginPath();if(ctx.roundRect)ctx.roundRect(x,y,w,h,r);else ctx.rect(x,y,w,h);}
function starPath(cx,cy,R,r,rot){ctx.beginPath();for(var i=0;i<10;i++){var an=-Math.PI/2+rot+i*Math.PI/5,rad=i%2?r:R;ctx.lineTo?0:0;if(i===0)ctx.moveTo(cx+Math.cos(an)*rad,cy+Math.sin(an)*rad);else ctx.lineTo(cx+Math.cos(an)*rad,cy+Math.sin(an)*rad);}ctx.closePath();}
function smallStar(cx,cy,R,filled){starPath(cx,cy,R,R*0.45,0);if(filled){ctx.fillStyle='#FBBF24';ctx.fill();ctx.strokeStyle='#B45309';ctx.lineWidth=1.2;ctx.stroke();}else{ctx.fillStyle=DARK?'rgba(255,255,255,0.12)':'rgba(120,100,160,0.18)';ctx.fill();ctx.strokeStyle=DARK?'rgba(255,255,255,0.25)':'rgba(120,100,160,0.45)';ctx.lineWidth=1.2;ctx.stroke();}}
function padlock(cx,cy,s,col){ctx.strokeStyle=col;ctx.lineWidth=s*0.28;ctx.lineCap='round';ctx.beginPath();ctx.arc(cx,cy-s*0.1,s*0.42,Math.PI,0);ctx.stroke();ctx.fillStyle=col;rr(cx-s*0.68,cy-s*0.1,s*1.36,s*1.05,s*0.2);ctx.fill();ctx.fillStyle='rgba(0,0,0,0.35)';ctx.beginPath();ctx.arc(cx,cy+s*0.35,s*0.14,0,7);ctx.fill();}
function mascot(x,y,s){ctx.save();ctx.translate(x,y);ctx.fillStyle='#3B1D6E';ctx.beginPath();ctx.arc(0,-6*s,17*s,0,7);ctx.arc(-11*s,-18*s,8*s,0,7);ctx.arc(11*s,-18*s,8*s,0,7);ctx.arc(0,-23*s,9*s,0,7);ctx.fill();ctx.fillStyle='#A0693F';ctx.beginPath();ctx.arc(0,0,13.5*s,0,7);ctx.fill();ctx.fillStyle='#3B1D6E';ctx.beginPath();ctx.arc(0,-4*s,14*s,Math.PI*1.05,Math.PI*1.95);ctx.fill();ctx.fillStyle='#fff';ctx.beginPath();ctx.ellipse(-5*s,0,3.4*s,4*s,0,0,7);ctx.ellipse(5*s,0,3.4*s,4*s,0,0,7);ctx.fill();ctx.fillStyle='#2A1250';ctx.beginPath();ctx.arc(-4.2*s,.5*s,2*s,0,7);ctx.arc(5.8*s,.5*s,2*s,0,7);ctx.fill();ctx.fillStyle='rgba(244,114,182,0.5)';ctx.beginPath();ctx.arc(-8.5*s,5.5*s,2.6*s,0,7);ctx.arc(8.5*s,5.5*s,2.6*s,0,7);ctx.fill();ctx.strokeStyle='#BE185D';ctx.lineWidth=1.8*s;ctx.beginPath();ctx.arc(0,5.5*s,4*s,0.15*Math.PI,0.85*Math.PI);ctx.stroke();ctx.restore();}

function tile(g,x,y,sz){
 if(g.t===-1){var pu=g.timer<=3?1+0.05*Math.sin(t*14):1;ctx.save();ctx.translate(x+sz/2,y+sz/2);ctx.scale(pu,pu);ctx.translate(-sz/2,-sz/2);var bg=ctx.createLinearGradient(0,0,0,sz);bg.addColorStop(0,T1);bg.addColorStop(1,'#1F1235');ctx.fillStyle=bg;rr(2,2,sz-4,sz-4,sz*0.22);ctx.fill();ctx.strokeStyle=g.timer<=3?'#EF4444':'#EC4899';ctx.lineWidth=3;ctx.stroke();if(LOGO.complete&&LOGO.naturalWidth)ctx.drawImage(LOGO,sz*0.18,sz*0.14,sz*0.64,sz*0.64);ctx.fillStyle=g.timer<=3?'#DC2626':'#F59E0B';ctx.beginPath();ctx.arc(sz-8,10,Math.max(9,sz*0.2),0,7);ctx.fill();ctx.fillStyle='#fff';ctx.font='bold '+Math.floor(sz*0.26)+'px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(Math.max(0,g.timer),sz-8,11);ctx.restore();return;}
 if(g.t===-2){
  var bb=ctx.createLinearGradient(0,y,0,y+sz);bb.addColorStop(0,'#FDA4AF');bb.addColorStop(1,'#9F1239');ctx.fillStyle=bb;rr(x+2,y+2,sz-4,sz-4,sz*0.2);ctx.fill();ctx.strokeStyle='#4C0519';ctx.lineWidth=2.5;ctx.stroke();
  ctx.fillStyle='rgba(255,255,255,0.22)';ctx.fillRect(x+4,y+sz*0.46,sz-8,sz*0.08);padlock(x+sz/2,y+sz*0.34,sz*0.2,'#FEF3C7');return;
 }
 if(g.sp==='star'){
  var gl=0.5+0.5*Math.sin(t*6),rg=ctx.createLinearGradient(x,y,x+sz,y+sz);['#F472B6','#FBBF24','#34D399','#60A5FA','#A78BFA'].forEach(function(cl,i){rg.addColorStop(i/4,cl);});
  ctx.fillStyle=rg;rr(x+2,y+2,sz-4,sz-4,sz*0.22);ctx.fill();ctx.strokeStyle='rgba(255,255,255,'+(0.6+0.4*gl)+')';ctx.lineWidth=3;ctx.stroke();
  starPath(x+sz/2,y+sz/2+1,sz*0.34,sz*0.15,Math.sin(t*2)*0.25);ctx.fillStyle='#fff';ctx.fill();ctx.strokeStyle='rgba(0,0,0,0.25)';ctx.lineWidth=1.5;ctx.stroke();return;
 }
 var c=COL[g.t],gr=ctx.createLinearGradient(0,y,0,y+sz);gr.addColorStop(0,c[0]);gr.addColorStop(1,c[1]);ctx.fillStyle=gr;rr(x+2,y+2,sz-4,sz-4,sz*0.22);ctx.fill();ctx.fillStyle='rgba(255,255,255,0.28)';rr(x+5,y+4,sz-10,sz*0.3,sz*0.15);ctx.fill();
 var cx=x+sz/2,cy=y+sz/2;
 if(g.sp==='brush'){
  ctx.fillStyle='rgba(255,255,255,0.55)';
  if(g.dir==='h'){ctx.fillRect(x+5,cy-sz*0.09,sz-10,sz*0.18);ctx.beginPath();ctx.moveTo(x+4,cy);ctx.lineTo(x+sz*0.2,cy-sz*0.16);ctx.lineTo(x+sz*0.2,cy+sz*0.16);ctx.moveTo(x+sz-4,cy);ctx.lineTo(x+sz*0.8,cy-sz*0.16);ctx.lineTo(x+sz*0.8,cy+sz*0.16);ctx.fill();}
  else{ctx.fillRect(cx-sz*0.09,y+5,sz*0.18,sz-10);ctx.beginPath();ctx.moveTo(cx,y+4);ctx.lineTo(cx-sz*0.16,y+sz*0.2);ctx.lineTo(cx+sz*0.16,y+sz*0.2);ctx.moveTo(cx,y+sz-4);ctx.lineTo(cx-sz*0.16,y+sz*0.8);ctx.lineTo(cx+sz*0.16,y+sz*0.8);ctx.fill();}
  ctx.strokeStyle='rgba(255,255,255,'+(0.65+0.35*Math.sin(t*7))+')';ctx.lineWidth=2.5;rr(x+3,y+3,sz-6,sz-6,sz*0.2);ctx.stroke();
  ctx.font=Math.floor(sz*0.42)+'px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle='#000';ctx.fillText('🖌️',cx,cy+1);return;
 }
 if(g.sp==='bomb'){
  var pr=1+0.06*Math.sin(t*8);ctx.strokeStyle='rgba(255,255,255,0.9)';ctx.lineWidth=2.5;rr(x+3,y+3,sz-6,sz-6,sz*0.2);ctx.stroke();
  ctx.save();ctx.translate(cx,cy);ctx.scale(pr,pr);
  ctx.fillStyle='rgba(255,255,255,0.95)';rr(-sz*0.17,-sz*0.02,sz*0.34,sz*0.3,sz*0.07);ctx.fill();
  ctx.fillRect(-sz*0.06,-sz*0.13,sz*0.12,sz*0.12);ctx.fillStyle='#BE185D';ctx.fillRect(-sz*0.11,-sz*0.2,sz*0.22,sz*0.08);
  ctx.fillStyle=c[1];ctx.fillRect(-sz*0.1,sz*0.08,sz*0.2,sz*0.08);
  ctx.fillStyle='rgba(255,255,255,0.85)';for(var d=0;d<3;d++){ctx.beginPath();ctx.arc(sz*0.2+d*sz*0.07,-sz*0.17-d*sz*0.04+Math.sin(t*9+d)*1.5,1.8+d*0.5,0,7);ctx.fill();}
  ctx.restore();return;
 }
 ctx.font=Math.floor(sz*0.55)+'px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle='#000';ctx.fillText(EM[g.t],cx,cy+2);
}
function goalStyle(g){
 if(g.k==='glass')return {c:'#0EA5E9',e:'🧊'};
 if(g.k==='box')return {c:'#BE123C',e:'🔒'};
 if(g.k==='spec')return {c:'#F59E0B',e:'⭐'};
 if(g.k==='bomb')return {c:'#7C3AED',e:'💣'};
 return {c:COL[g.t][0],e:EM[g.t]};
}

/* ---------- level map ---------- */
var DY=112,mapScroll=0,mdrag=null,mapToast=null;
function maxScroll(){return Math.max(0,(MAXL-1)*DY+120+110-H);}
function clampS(s){return Math.max(0,Math.min(maxScroll(),s));}
function nodePos(l){var amp=Math.min(W*0.28,120);return {x:W/2+Math.sin((l-1)*0.95)*amp,y:H-120-(l-1)*DY+mapScroll};}
function centerOn(l){if(l<1)l=MAXL;mapScroll=clampS((l-1)*DY+120-0.45*H);}
function nodeR(l){return l===curLevel()?34:CH[l]?30:26;}
function burst(cx,cy,R,pts){ctx.beginPath();for(var i=0;i<pts*2;i++){var an=i*Math.PI/pts-Math.PI/2,rad=i%2?R*0.86:R;if(i===0)ctx.moveTo(cx+Math.cos(an)*rad,cy+Math.sin(an)*rad);else ctx.lineTo(cx+Math.cos(an)*rad,cy+Math.sin(an)*rad);}ctx.closePath();}
function drawNode(l,cur){
 var p=nodePos(l),R=nodeR(l),ch=!!CH[l],locked=l>unlocked,done=starsOf(l)>0,isCur=l===cur;
 if(p.y<-70||p.y>H+70)return;
 ctx.save();
 if(isCur){var pu=0.5+0.5*Math.sin(t*4);ctx.fillStyle='rgba(244,114,182,'+(0.18+0.22*pu)+')';ctx.beginPath();ctx.arc(p.x,p.y,R+12+pu*8,0,7);ctx.fill();ctx.strokeStyle='rgba(255,255,255,0.9)';ctx.lineWidth=5;ctx.beginPath();ctx.arc(p.x,p.y,R+5,0,7);ctx.stroke();}
 var g=ctx.createLinearGradient(0,p.y-R,0,p.y+R);
 if(locked){g.addColorStop(0,DARK?'#4B4580':'#DDD6FE');g.addColorStop(1,DARK?'#2E2960':'#B8A9E8');}
 else if(isCur){g.addColorStop(0,'#F472B6');g.addColorStop(1,'#7C3AED');}
 else{g.addColorStop(0,'#F9A8D4');g.addColorStop(1,'#DB2777');}
 ctx.fillStyle=g;
 if(ch)burst(p.x,p.y,R+2,10);else{ctx.beginPath();ctx.arc(p.x,p.y,R,0,7);}
 ctx.fill();ctx.lineWidth=3.5;ctx.strokeStyle=ch?(locked?'#C4B5FD':'#FBBF24'):(locked?(DARK?'#6D64A8':'#C4B5FD'):'#fff');ctx.stroke();
 ctx.fillStyle='rgba(255,255,255,0.25)';ctx.beginPath();ctx.ellipse(p.x-R*0.2,p.y-R*0.5,R*0.5,R*0.2,0,0,7);ctx.fill();
 if(locked){padlock(p.x,p.y-4,R*0.42,DARK?'#A5A0D6':'#7C6FB0');}
 else{ctx.fillStyle='#fff';ctx.font='bold '+(isCur?26:21)+'px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(l,p.x,p.y+1);}
 if(done){var sc=starsOf(l);for(var i=0;i<3;i++)smallStar(p.x+(i-1)*19,p.y+R+13+(i===1?-3:0),i===1?10:8.5,i<sc);}
 if(ch){var lab=locked?'Challenge':CH[l].n;ctx.font='bold 11px system-ui';var tw=ctx.measureText(lab).width+18,ly=p.y-R-14;ctx.fillStyle=locked?(DARK?'#3B3560':'#E9E3FF'):'#F59E0B';rr(p.x-tw/2,ly-10,tw,20,10);ctx.fill();ctx.fillStyle=locked?(DARK?'#B7B0E8':'#7C6FB0'):'#fff';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(lab,p.x,ly);}
 if(isCur){
  var by=p.y-R-(ch?44:22)+Math.sin(t*5)*3;ctx.fillStyle='#EC4899';rr(p.x-28,by-13,56,26,13);ctx.fill();ctx.beginPath();ctx.moveTo(p.x-6,by+12);ctx.lineTo(p.x+6,by+12);ctx.lineTo(p.x,by+19);ctx.fill();ctx.fillStyle='#fff';ctx.font='bold 13px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText('PLAY',p.x,by);
  var sd=p.x<W/2?1:-1;mascot(p.x+sd*(R+34),p.y+4,0.85);
 }
 ctx.restore();
}
function drawMap(){
 mapScroll=clampS(mapScroll);var cur=curLevel(),l;
 ctx.lineCap='round';ctx.lineJoin='round';
 for(l=1;l<MAXL;l++){
  var p1=nodePos(l),p2=nodePos(l+1);if(p1.y<-80&&p2.y<-80)continue;if(p1.y>H+80&&p2.y>H+80)continue;
  var my=(p1.y+p2.y)/2;
  ctx.beginPath();ctx.moveTo(p1.x,p1.y);ctx.bezierCurveTo(p1.x,my,p2.x,my,p2.x,p2.y);
  ctx.setLineDash([]);ctx.strokeStyle=DARK?'rgba(255,255,255,0.14)':'rgba(255,255,255,0.75)';ctx.lineWidth=18;ctx.stroke();
  ctx.beginPath();ctx.moveTo(p1.x,p1.y);ctx.bezierCurveTo(p1.x,my,p2.x,my,p2.x,p2.y);
  if(l<unlocked){ctx.strokeStyle='#F472B6';ctx.lineWidth=9;ctx.stroke();}
  else{ctx.setLineDash([2,12]);ctx.strokeStyle=DARK?'rgba(196,181,253,0.6)':'rgba(124,58,237,0.35)';ctx.lineWidth=5;ctx.stroke();ctx.setLineDash([]);}
 }
 for(l=MAXL;l>=1;l--)drawNode(l,cur);
 for(l=1;l<=MAXL;l+=5){var bp=nodePos(l);if(bp.y<-40||bp.y>H+40)continue;var wd=WORLDS[worldOf(l)],lab2='World '+(worldOf(l)+1)+' \u00b7 '+wd.n;ctx.font='bold 12px system-ui';var lw=ctx.measureText(lab2).width+20,sx=bp.x<W/2?bp.x+48:bp.x-48-lw;ctx.fillStyle=wd.c;rr(Math.max(8,Math.min(W-lw-8,sx)),bp.y-12,lw,24,12);ctx.fill();ctx.fillStyle='#fff';ctx.textAlign='left';ctx.textBaseline='middle';ctx.fillText(lab2,Math.max(8,Math.min(W-lw-8,sx))+10,bp.y);}
 ctx.textBaseline='alphabetic';
 var sum=0;for(var q=1;q<=MAXL;q++)sum+=starsOf(q);
 ctx.fillStyle=DARK?'#2A2150':'rgba(255,255,255,0.95)';rr(10,10,W-20,54,16);ctx.fill();
 ctx.fillStyle=T1;ctx.font='bold 18px system-ui';ctx.textAlign='left';ctx.fillText('iStylist Match',24,32);ctx.font='12px system-ui';ctx.fillStyle=T2;ctx.fillText('Pick a level · a new challenge every 5',24,52);
 ctx.textAlign='right';ctx.fillStyle=T1;ctx.font='bold 14px system-ui';ctx.fillText('★ '+sum+'/'+MAXL*3,W-22,32);ctx.font='12px system-ui';ctx.fillStyle=T2;ctx.fillText(total+' pts',W-22,52);
 if(mapToast){ctx.globalAlpha=Math.max(0,1-mapToast.t/1.6);ctx.fillStyle='rgba(76,29,149,0.92)';var tw2=Math.min(W-40,260);rr(W/2-tw2/2,H-70,tw2,36,18);ctx.fill();ctx.fillStyle='#fff';ctx.font='bold 13px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(mapToast.s,W/2,H-52);ctx.globalAlpha=1;ctx.textBaseline='alphabetic';mapToast.t+=0.016;if(mapToast.t>1.6)mapToast=null;}
}
function mapTap(x,y){
 for(var l=1;l<=MAXL;l++){var p=nodePos(l),R=nodeR(l)+10;if(Math.abs(p.x-x)<=R&&Math.abs(p.y-y)<=R&&Math.hypot(p.x-x,p.y-y)<=R){
  if(l>unlocked){mapToast={s:'Finish level '+unlocked+' to unlock this',t:0};return;}
  openLevel(l);return;}}
}

/* ---------- main draw ---------- */
function draw(){
 var gr=ctx.createLinearGradient(0,0,0,H);gr.addColorStop(0,DARK?'#1E1B3A':'#E9D5FF');gr.addColorStop(0.5,DARK?'#2E1065':'#FBCFE8');gr.addColorStop(1,DARK?'#1E1B3A':'#FDF2F8');ctx.fillStyle=gr;ctx.fillRect(0,0,W,H);
 for(var b=0;b<6;b++){ctx.fillStyle=DARK?'rgba(255,255,255,0.07)':'rgba(255,255,255,0.35)';ctx.beginPath();ctx.arc((b*83+t*8)%(W+60)-30,60+(b*47)%(H*0.4),10+b*3,0,7);ctx.fill();}
 ctx.textBaseline='alphabetic';hintBtn=null;
 if(state==='map'){drawMap();return;}
 var ch=CH[level];
 /* header */
 ctx.fillStyle=DARK?'#2A2150':'rgba(255,255,255,0.9)';rr(10,10,W-20,92,18);ctx.fill();ctx.fillStyle=ch?'#F59E0B':WORLDS[worldOf(level)].c;rr(W/2-80,2,160,26,10);ctx.fill();ctx.fillStyle='#fff';ctx.font='bold 13px system-ui';ctx.textAlign='center';ctx.fillText('Level '+level+' \u00b7 '+WORLDS[worldOf(level)].n,W/2,20);
 pauseBtn={x:W-50,y:2,w:38,h:26};ctx.fillStyle=DARK?'#3B2F6B':'#EDE9FE';rr(pauseBtn.x,pauseBtn.y,pauseBtn.w,pauseBtn.h,10);ctx.fill();ctx.fillStyle=CHIPT;ctx.fillRect(pauseBtn.x+13,pauseBtn.y+7,4,12);ctx.fillRect(pauseBtn.x+21,pauseBtn.y+7,4,12);
 backBtn={x:12,y:2,w:58,h:26};ctx.fillStyle=DARK?'#3B2F6B':'#EDE9FE';rr(backBtn.x,backBtn.y,backBtn.w,backBtn.h,10);ctx.fill();ctx.fillStyle=CHIPT;ctx.font='bold 12px system-ui';ctx.fillText('‹ Map',backBtn.x+backBtn.w/2,20);
 mascot(40,66,0.95);
 ctx.fillStyle=T1;ctx.font='bold 12px system-ui';ctx.textAlign='right';ctx.fillText('MOVES',W-20,48);ctx.font='bold 26px system-ui';ctx.fillStyle=moves<=3?'#DC2626':T1;ctx.fillText(moves,W-20,76);ctx.font='11px system-ui';ctx.fillStyle=T2;ctx.fillText('Score '+score,W-20,94);
 var gx=78,gw=(W-78-90)/Math.max(1,goals.length);
 goals.forEach(function(g,i){var x=gx+i*gw,st=goalStyle(g),isz=Math.floor(Math.min(26,gw*0.4));ctx.fillStyle=st.c;rr(x,34,gw-8,56,12);ctx.fill();ctx.font=isz+'px sans-serif';ctx.textAlign='left';ctx.fillStyle='#000';ctx.fillText(st.e,x+6,70);ctx.fillStyle='#fff';ctx.font='bold 16px system-ui';ctx.textAlign='right';ctx.fillText(g.have>=g.n?'✓':(g.n-g.have),x+gw-14,68);});
 /* board */
 ctx.save();if(shake>0)ctx.translate((Math.random()-0.5)*6,0);
 ctx.fillStyle=DARK?'rgba(255,255,255,0.1)':'rgba(255,255,255,0.6)';maskPath(6);ctx.fill();
 ctx.save();maskPath(0);ctx.clip();
 for(var r=0;r<N;r++)for(var c=0;c<N;c++){
  if(!mask[r][c])continue;var g=grid[r]&&grid[r][c];ctx.fillStyle=(r+c)%2?(DARK?'rgba(255,255,255,0.05)':'rgba(196,181,253,0.25)'):(DARK?'rgba(255,255,255,0.1)':'rgba(251,207,232,0.25)');ctx.fillRect(ox+c*cs,oy+r*cs,cs,cs);
  if(g){var x=ox+c*cs+(g.ox||0),y=oy+r*cs+(g.oy||0);tile(g,x,y,cs);if(sel&&sel[0]===r&&sel[1]===c){ctx.strokeStyle='#fff';ctx.lineWidth=3;rr(x+3,y+3,cs-6,cs-6,cs*0.2);ctx.stroke();}}
  if(hintPair&&((hintPair[0][0]===r&&hintPair[0][1]===c)||(hintPair[1][0]===r&&hintPair[1][1]===c))){var hp=0.5+0.5*Math.sin(t*9);ctx.strokeStyle='rgba(253,224,71,'+(0.6+0.4*hp)+')';ctx.lineWidth=4;rr(ox+c*cs+2,oy+r*cs+2,cs-4,cs-4,cs*0.22);ctx.stroke();ctx.fillStyle='rgba(253,224,71,'+(0.15+0.2*hp)+')';ctx.fill();}
  if(glass[r]&&glass[r][c]){var gx0=ox+c*cs,gy0=oy+r*cs;ctx.fillStyle='rgba(186,230,253,0.42)';rr(gx0+1,gy0+1,cs-2,cs-2,6);ctx.fill();ctx.strokeStyle='rgba(255,255,255,0.9)';ctx.lineWidth=2;ctx.stroke();ctx.strokeStyle='rgba(255,255,255,0.8)';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(gx0+cs*0.2,gy0+cs*0.45);ctx.lineTo(gx0+cs*0.45,gy0+cs*0.2);ctx.moveTo(gx0+cs*0.55,gy0+cs*0.8);ctx.lineTo(gx0+cs*0.8,gy0+cs*0.55);ctx.stroke();}
 }
 fx.forEach(function(e){var k=e.t/0.5;
  if(e.k==='beam'){ctx.fillStyle='rgba(255,255,255,'+(0.75*(1-k))+')';if(e.h)ctx.fillRect(ox,oy+e.r*cs+cs*0.1,cs*N,cs*0.8);else ctx.fillRect(ox+e.c*cs+cs*0.1,oy,cs*0.8,cs*N);}
  else if(e.k==='ring'){ctx.strokeStyle='rgba(244,114,182,'+(1-k)+')';ctx.lineWidth=6*(1-k)+1;ctx.beginPath();ctx.arc(ox+e.c*cs+cs/2,oy+e.r*cs+cs/2,k*cs*3.4,0,7);ctx.stroke();}
  else{ctx.fillStyle='rgba(255,255,255,'+(0.55*(1-k))+')';ctx.fillRect(ox,oy,cs*N,cs*N);}
 });
 ctx.restore();
 pops.forEach(function(p){var k=p.t/0.35;ctx.globalAlpha=1-k;ctx.font=Math.floor(cs*0.55*(1+k*0.8))+'px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle='#000';ctx.fillText(p.e,p.x,p.y);ctx.fillStyle='#FDE047';for(var s=0;s<6;s++){var an=s*1.05;ctx.beginPath();ctx.arc(p.x+Math.cos(an)*k*cs*0.7,p.y+Math.sin(an)*k*cs*0.7,3*(1-k),0,7);ctx.fill();}ctx.globalAlpha=1;});
 ctx.textBaseline='alphabetic';
 floaters.forEach(function(f){ctx.globalAlpha=1-f.t/0.9;ctx.fillStyle='#BE185D';ctx.font='bold 18px system-ui';ctx.textAlign='center';ctx.fillText(f.s,f.x,f.y-f.t*30);ctx.globalAlpha=1;});
 ctx.restore();
 if(state!=='play')drawCard(ch);
 else{drawHintBtn();if(paused)drawPause();}
}
function drawPause(){
 ctx.fillStyle='rgba(76,29,149,0.55)';ctx.fillRect(0,0,W,H);
 var bw=Math.min(W-40,300),bh=272,bx=(W-bw)/2,by=Math.max(14,(H-bh)/2.4);
 ctx.fillStyle=DARK?'#241B45':'#fff';rr(bx,by,bw,bh,22);ctx.fill();ctx.textAlign='center';ctx.fillStyle=T1;ctx.font='bold 24px system-ui';ctx.fillText('Paused',W/2,by+40);
 ctx.font='13px system-ui';ctx.fillStyle=T2;ctx.fillText('Take a breather. Your board is waiting.',W/2,by+64);
 pauseBtns={resume:{x:W/2-90,y:by+84,w:180,h:48},restart:{x:W/2-90,y:by+146,w:180,h:40},map:{x:W/2-90,y:by+198,w:180,h:40}};
 ctx.fillStyle='#EC4899';rr(pauseBtns.resume.x,pauseBtns.resume.y,180,48,24);ctx.fill();ctx.fillStyle='#fff';ctx.font='bold 18px system-ui';ctx.fillText('\u25b6  Continue',W/2,by+115);
 ctx.fillStyle=CHIP;rr(pauseBtns.restart.x,pauseBtns.restart.y,180,40,20);ctx.fill();rr(pauseBtns.map.x,pauseBtns.map.y,180,40,20);ctx.fill();
 ctx.fillStyle=CHIPT;ctx.font='bold 14px system-ui';ctx.fillText('Restart level',W/2,by+171);ctx.fillText('Level map',W/2,by+223);
}
function setPaused(v){if(v&&state!=='play')return;paused=v;sel=null;drag=null;}
function drawHintBtn(){
 var can=(D.hc>0?moves>D.hc:hintsLeft>0)&&!paused&&phase==='idle',by=Math.min(H-44,oy+cs*N+12),w=D.hc>0?150:124;
 hintBtn={x:W/2-w/2,y:by,w:w,h:34};ctx.fillStyle=can?'#F59E0B':(DARK?'#3B2F6B':'#EDE9FE');rr(hintBtn.x,hintBtn.y,w,34,17);ctx.fill();
 ctx.fillStyle=can?'#fff':CHIPT;ctx.font='bold 14px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(D.hc>0?'\ud83d\udca1 Hint  (-'+D.hc+' move'+(D.hc>1?'s':'')+')':'\ud83d\udca1 Hint ('+hintsLeft+')',W/2,hintBtn.y+18);ctx.textBaseline='alphabetic';
}
function maskPath(pad){ctx.beginPath();for(var r=0;r<N;r++)for(var c=0;c<N;c++)if(mask[r][c])ctx.rect(ox+c*cs-pad,oy+r*cs-pad,cs+2*pad,cs+2*pad);}
function drawCard(ch){
 ctx.fillStyle='rgba(76,29,149,0.45)';ctx.fillRect(0,0,W,H);
 var bw=Math.min(W-30,320),bh=316,bx=(W-bw)/2,by=Math.max(14,Math.min(H*0.2,H-bh-14));
 ctx.fillStyle=DARK?'#241B45':'#fff';rr(bx,by,bw,bh,22);ctx.fill();ctx.textAlign='center';ctx.fillStyle=T1;ctx.font='bold 22px system-ui';
 var title=state==='ready'?'Level '+level:state==='won'?'Level complete!':lostMsg;ctx.fillText(title,W/2,by+36);
 ctx.font='12px system-ui';ctx.fillStyle=T2;
 if(state==='ready'){
  if(ch){ctx.fillStyle='#F59E0B';rr(W/2-62,by+46,124,22,11);ctx.fill();ctx.fillStyle='#fff';ctx.font='bold 12px system-ui';ctx.fillText('★ NEW CHALLENGE',W/2,by+61);ctx.fillStyle=T1;ctx.font='bold 15px system-ui';ctx.fillText(ch.n,W/2,by+85);ctx.fillStyle=T2;ctx.font='12px system-ui';ctx.fillText(ch.d,W/2,by+103);}
  else{ctx.fillText('Match 4: beauty brush  ·  Match 5: rainbow star',W/2,by+62);ctx.fillText('L or T shape: perfume bomb  ·  mix specials!',W/2,by+80);ctx.fillText('Clear beside the logo bomb to defuse it.',W/2,by+98);}
 }
 else if(state==='won'){ctx.font='13px system-ui';ctx.fillText('+'+score+' points  ·  Total '+total,W/2,by+62);for(var i=0;i<3;i++)smallStar(W/2+(i-1)*40,by+92+(i===1?-6:0),i===1?19:15,i<lastStars);}
 else{ctx.font='13px system-ui';ctx.fillText('So close! Give it another go.',W/2,by+66);}
 chips=[];var cw=(bw-40-16)/3,k=0;
 for(var key2 in DIFFS){var cx2=bx+20+k*(cw+8),cy2=by+116;chips.push({k:key2,x:cx2,y:cy2,w:cw,h:34});ctx.fillStyle=key2===diff?'#7C3AED':CHIP;rr(cx2,cy2,cw,34,17);ctx.fill();ctx.fillStyle=key2===diff?'#fff':CHIPT;ctx.font='bold 13px system-ui';ctx.fillText(DIFFS[key2].n,cx2+cw/2,cy2+22);k++;}
 ctx.fillStyle=ACC;ctx.font='12px system-ui';ctx.fillText('Points x'+D.mult+' · bomb timer '+D.bt+' moves from level '+D.from,W/2,by+168);ctx.font='11px system-ui';ctx.fillText(D.hc>0?(D.ah>0?D.ah+' free auto-hints, then hints cost '+D.hc+' move':'No auto-hints · each hint costs '+D.hc+' moves'):'Free hints and gentle nudges',W/2,by+184);
 var last=state==='won'&&level>=MAXL;
 startBtn={x:W/2-80,y:by+198,w:160,h:46};ctx.fillStyle='#EC4899';rr(startBtn.x,startBtn.y,160,46,23);ctx.fill();ctx.fillStyle='#fff';ctx.font='bold 17px system-ui';
 ctx.fillText(state==='ready'?'Start level '+level:state==='won'?(last?'Level map':'Next level'):'Try again',W/2,by+227);
 mapBtn=null;
 if(!(state==='won'&&last)){mapBtn={x:W/2-70,y:by+258,w:140,h:34};ctx.fillStyle=CHIP;rr(mapBtn.x,mapBtn.y,140,34,17);ctx.fill();ctx.fillStyle=CHIPT;ctx.font='bold 14px system-ui';ctx.fillText('Level map',W/2,by+280);}
}

/* ---------- input ---------- */
function hit(b,x,y){return b&&x>=b.x&&x<=b.x+b.w&&y>=b.y&&y<=b.y+b.h;}
function goMap(){state='map';centerOn(curLevel()||level);}
function press(e){
 e.preventDefault();var rect=cv.getBoundingClientRect(),x=e.clientX-rect.left,y=e.clientY-rect.top;
 if(state==='map'){mdrag={x:x,y:y,s:mapScroll,moved:false};return;}
 if(state!=='play'){
  for(var q=0;q<chips.length;q++){var ch=chips[q];if(hit(ch,x,y)){diff=ch.k;D=DIFFS[diff];try{localStorage.setItem('istylist_match_diff',diff);}catch(er){}return;}}
  if(hit(startBtn,x,y)){
   if(state==='won'){if(level>=MAXL){goMap();return;}level++;if(CH[level]){openLevel(level);return;}}
   setupLevel();return;
  }
  if(hit(mapBtn,x,y))goMap();
  return;
 }
 if(paused){if(hit(pauseBtns&&pauseBtns.resume,x,y))paused=false;else if(hit(pauseBtns&&pauseBtns.restart,x,y)){paused=false;setupLevel();}else if(hit(pauseBtns&&pauseBtns.map,x,y)){paused=false;goMap();}return;}
 if(hit(pauseBtn,x,y)){setPaused(true);return;}
 if(hit(hintBtn,x,y)){useHint();return;}
 if(hit(backBtn,x,y)){goMap();return;}
 var c=cellAt(x,y);if(!c)return;drag={x:x,y:y,c:c};
 if(sel&&phase==='idle'){var a=sel;trySwap(a,c);drag=null;}else sel=c;
}
cv.addEventListener('pointerdown',press);
cv.addEventListener('pointermove',function(e){
 var rect=cv.getBoundingClientRect(),x=e.clientX-rect.left,y=e.clientY-rect.top;
 if(mdrag){var dy=y-mdrag.y;if(Math.abs(dy)>6)mdrag.moved=true;if(mdrag.moved)mapScroll=clampS(mdrag.s+dy);return;}
 if(!drag||phase!=='idle'||state!=='play')return;
 var dx=x-drag.x;dy=y-drag.y;
 if(Math.max(Math.abs(dx),Math.abs(dy))>cs*0.4){var c=drag.c,t2=Math.abs(dx)>Math.abs(dy)?[c[0],c[1]+(dx>0?1:-1)]:[c[0]+(dy>0?1:-1),c[1]];drag=null;if(inb(t2[0],t2[1])){sel=null;trySwap(c,t2);}}
});
function release(){if(mdrag){var m=mdrag;mdrag=null;if(!m.moved&&state==='map')mapTap(m.x,m.y);return;}drag=null;}
window.addEventListener('pointerup',release);
window.addEventListener('pointercancel',function(){mdrag=null;drag=null;});
cv.addEventListener('wheel',function(e){if(state==='map'){mapScroll=clampS(mapScroll-e.deltaY);e.preventDefault();}},{passive:false});

window.__pause=function(){setPaused(true);};
window.__hint=function(){return useHint(false);};
window.addEventListener('message',function(e){if(e.data&&e.data.type==='istylist-pause')setPaused(true);});
document.addEventListener('visibilitychange',function(){if(document.hidden)setPaused(true);});
window.addEventListener('keydown',function(e){if(e.key==='Escape'||e.key==='p'){if(state==='play')setPaused(!paused);}});
/* ---------- boot ---------- */
setupLevel();goMap();
var last=performance.now();function loop(n){var dt=Math.min(0.033,(n-last)/1000);last=n;step(dt);draw();requestAnimationFrame(loop);}requestAnimationFrame(loop);
window.__m={
 get grid(){return grid},get glass(){return glass},get moves(){return moves},get goals(){return goals},get phase(){return phase},get state(){return state},get level(){return level},get unlocked(){return unlocked},get stars(){return stars},get score(){return score},
 cs:function(){return cs},ox:function(){return ox},oy:function(){return oy},
 setState:function(s){state=s;},setMoves:function(m){moves=m;},openLevel:openLevel,setupLevel:setupLevel,
 analyze:analyze,comboAt:comboAt,doCombo:doCombo,resolve:resolve,gravity:gravity,step:step,checkEnd:checkEnd,hasMove:hasMove,swapOk:swapOk,trySwap:trySwap,mapTap:mapTap,nodePos:nodePos,levelCfg:levelCfg,
 setGrid:function(g){grid=g;},curLevel:curLevel,
 setBase:function(){D=DIFFS[diff];},setDiff:function(k){diff=k;D=DIFFS[k];},get mask(){return mask},get hintsLeft(){return hintsLeft},get autoUsed(){return autoUsed},get hintPair(){return hintPair},findHint:findHint,useHint:useHint,get paused(){return paused},setPaused:setPaused,WORLDS:WORLDS,worldOf:worldOf,pauseBtn:function(){return pauseBtn;},pauseBtns:function(){return pauseBtns;}
};
})();

</script></body></html>
`;
