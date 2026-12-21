// Sternchen: Aufräum- und Abendroutine-Spiel für die Kinder.
// Hier stehen keine persönlichen Daten. Kinder, Aufgaben und Belohnungen kommen aus der Datenbank:
//   starcfg/tasks   {list:[{id,icon,label,slot:'tag'|'abend',kids:[Name]}]}
//   starcfg/rewards {list:[{id,icon,label}]}
//   starcfg/jar     {goal,start,carry,reward}   Glas zählt alle Sterne nach "start" plus "carry"
//   starcfg/history {list:[{at,icon,label}]}
//   stars/{JJJJ-MM-TT} {d, "Name|Aufgabe": Zeitstempel oder 0}
window.initSterne=function(ctx){
'use strict';
const {FAM,db,esc,ymd,addDays,pcol,card,open}=ctx;
const KIDS=(FAM.people||[]).filter(p=>p&&p.name&&p.kid&&!p.baby).map(p=>p.name);
if(!KIDS.length)return;
const SLOTS=[['tag','Aufräumen'],['abend','Abendroutine']];
const T_ICONS=['🧸','🧱','👟','🍽️','🚽','👕','🧺','🧼','🪥','📚','🛏️','🎒','🧥','🧦','🖍️','🧩','🚗','🪆','🎨','🗑️','🧹','🪴','🐶','🐱','🥛','🍎','💊','🛁','🪮','🌙','⭐'];
const R_ICONS=['🍿','🍝','🛝','📖','🍦','🍕','🥞','🎬','🎲','🏊','🦁','🚲','🎨','🧁','🏕️','⛸️','🎡','🚂','🎈','🎁','💃','🍓'];
const GOAL=50;
let tasks=[],rewards=[],jar={},history_=[],days={};
let kid=KIDS[0],shown=false,panel=false,fixDay=0,fresh=0,toastT=null,undo=null,undoT=null,pushed=false,quiet=false,lastHtml='',freshT=null,confirmNew=false,delTask=null,msg='';
try{const k=localStorage.getItem('sterneKid');if(KIDS.includes(k))kid=k}catch(e){}

const day=(n=0)=>ymd(addDays(new Date(),n));
const key=(k,t)=>k+'|'+t;
const has=(d,k,t)=>!!(days[d]&&days[d][key(k,t)]);
const goal=()=>Math.max(5,Number(jar.goal)||GOAL);
const mine=k=>tasks.filter(t=>(t.kids||[]).includes(k));
const reward=()=>rewards.find(r=>r.id===jar.reward);
function count(){
  let n=Number(jar.carry)||0;const from=Number(jar.start)||0;
  for(const d in days)for(const k in days[d])if(k.includes('|')&&Number(days[d][k])>from)n++;
  return n;
}
const newId=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,5);
const calm=()=>matchMedia('(prefers-reduced-motion:reduce)').matches;

// ---------- Aussehen ----------
document.head.insertAdjacentHTML('beforeend',`<link href="https://fonts.googleapis.com/css2?family=Baloo+2:wght@600;800&display=swap" rel="stylesheet"><style>
#sterne{--sky:#1a1d4d;--sky2:#43337f;--tile:#ffffff17;--gold:#ffc93c;--goldink:#4a3000;position:fixed;inset:0;z-index:15;overflow:auto;overscroll-behavior:contain;color:#fff;background:linear-gradient(var(--sky),var(--sky2)) fixed;font-family:"Baloo 2","Plus Jakarta Sans",system-ui,sans-serif;-webkit-user-select:none;user-select:none;-webkit-tap-highlight-color:transparent}
#sterne .s-in{max-width:980px;min-height:100%;margin:0 auto;padding:calc(10px + env(safe-area-inset-top)) 14px calc(24px + env(safe-area-inset-bottom))}
#sterne .s-top{display:flex;align-items:center;justify-content:space-between;gap:8px}
#sterne button{font-family:inherit}
#sterne button:focus-visible{outline-color:var(--gold)}
.s-hold{position:relative;overflow:hidden;background:var(--tile);color:#fff;padding:0 16px;font-size:15px;touch-action:none}
.s-hold::before{content:"";position:absolute;inset:0;background:#ffffff40;transform:scaleX(0);transform-origin:left}
.s-hold.on::before{transform:none;transition:transform .8s linear}
.s-hold span{position:relative}
.s-kids{display:flex;gap:10px;margin:12px 0}
.s-kids button{flex:1;min-height:64px;border-radius:22px;font-size:22px;font-weight:800;color:#fff;background:var(--tile);display:flex;align-items:center;justify-content:center;gap:10px;padding:0 10px}
.s-kids i{font-style:normal;width:40px;height:40px;border-radius:50%;background:var(--pc);display:grid;place-content:center;font-size:20px}
.s-kids button[aria-pressed=true]{background:#fff;color:var(--sky)}
.s-kids button[aria-pressed=true] i{color:#fff}
.s-jar{display:flex;align-items:center;justify-content:center;gap:16px}
.s-jar svg{width:min(48vw,230px);height:auto;flex:none;overflow:visible}
.s-goal{flex:0 1 170px;display:grid;gap:6px;justify-items:center;text-align:center;background:transparent;color:#fff;padding:8px;border-radius:22px;min-height:0}
.s-goal .e{font-size:58px;line-height:1.15}
.s-goal b{font-size:18px;line-height:1.2;font-weight:800}
.s-goal small{font-size:15px;color:#d9d6ff}
button.s-goal{background:var(--tile);padding:14px 10px;align-content:center}
.s-st{fill:var(--gold);stroke:#e39a00;stroke-width:1.2;stroke-linejoin:round}
.s-new{animation:s-drop .7s .55s cubic-bezier(.3,1.3,.6,1) both}
@keyframes s-drop{from{transform:translateY(-150px)}to{transform:none}}
.s-mine{display:flex;flex-wrap:wrap;gap:4px;justify-content:center;margin:12px 0 2px;min-height:30px}
.s-mine svg{width:28px;height:28px}
.s-mine .o{fill:none;stroke:#ffffff73;stroke-width:1.6}
.s-tasks h2{font-size:19px;font-weight:800;margin:14px 4px 8px}
.s-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
.s-t{position:relative;min-height:118px;border-radius:24px;background:var(--tile);color:#fff;padding:10px 6px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;font-size:16px;line-height:1.15;font-weight:600;overflow-wrap:break-word;hyphens:auto}
.s-t{align-items:stretch;text-align:center}.s-t .e{align-self:center}
.s-t .e{font-size:46px;line-height:1.15}
.s-t.done{background:var(--gold);color:var(--goldink)}
.s-t.done svg{position:absolute;right:4px;top:4px;width:32px;height:32px}
.s-t.done .s-st{fill:#fff;stroke:#c98700}
.s-t.wig{animation:s-wig .35s}
@keyframes s-wig{25%{transform:rotate(-3deg)}75%{transform:rotate(3deg)}}
.s-done{margin:16px 0 0;text-align:center;font-size:21px;font-weight:800;color:var(--gold)}
.s-toast{position:fixed;left:50%;transform:translateX(-50%);top:calc(8px + env(safe-area-inset-top));z-index:3;background:#fff;color:var(--sky);border-radius:18px;padding:10px 18px;text-align:center;pointer-events:none;font-size:16px;width:max-content;max-width:calc(100vw - 28px)}
.s-undo{background:#fff;color:var(--sky);padding:0 12px;font-size:15px;white-space:nowrap}@media(max-width:369px){.s-undo span{display:none}}
.s-fly{position:fixed;z-index:4;width:64px;height:64px;pointer-events:none}
.s-party{position:fixed;inset:0;z-index:5;display:grid;place-content:center;justify-items:center;gap:8px;text-align:center;padding:24px;background:#1a1d4df2;color:#fff;overflow:hidden;width:100%;border-radius:0}
.s-party .e{font-size:130px;line-height:1.1}
.s-party b{font-size:40px;font-weight:800;line-height:1.1;color:var(--gold)}
.s-party span{font-size:22px}.s-party>b,.s-party>span{position:relative;z-index:1}
.s-party svg{position:absolute;top:-60px;width:44px;height:44px;animation:s-rain 3s linear infinite}
@keyframes s-rain{to{transform:translateY(115vh) rotate(300deg)}}
.s-pick{position:fixed;inset:0;z-index:5;overflow:auto;background:var(--sky);padding:24px 16px}
.s-pick h2{text-align:center;font-size:26px;font-weight:800;margin:0 auto 18px;max-width:420px}
.s-pick .s-grid{grid-template-columns:repeat(2,minmax(0,1fr));max-width:560px;margin:0 auto 18px}
.s-pick .s-t{min-height:150px;font-size:19px}.s-pick .s-t .e{font-size:66px}
.s-pick>button{display:block;margin:0 auto;background:var(--tile);color:#fff}
@media(min-width:760px){.s-main{display:grid;grid-template-columns:minmax(0,5fr) minmax(0,6fr);gap:28px;align-items:start}.s-jar{flex-direction:column;position:sticky;top:12px}.s-jar svg{width:min(270px,44vh)}.s-t{min-height:140px;font-size:18px}.s-t .e{font-size:58px}}
#s-panel{position:fixed;inset:0;z-index:16;overflow:auto;background:var(--bg);color:var(--ink)}
#s-panel .p-in{max-width:640px;margin:0 auto;padding:calc(14px + env(safe-area-inset-top)) 16px calc(40px + env(safe-area-inset-bottom));display:grid;gap:14px}
#s-panel .p-h{display:flex;align-items:center;justify-content:space-between;gap:10px}
#s-panel h2{font-size:24px;margin:0}#s-panel .card{display:grid;gap:12px}#s-panel .card h3{font-size:18px}
#s-panel p{margin:0;font-size:14px;color:var(--mut)}#s-panel p.warn{color:var(--ink);background:var(--acc2);border-radius:12px;padding:10px 12px}
.p-row{display:grid;grid-template-columns:60px minmax(0,1fr) 44px;gap:8px;align-items:center}
.p-row select{padding:0 6px;font-size:22px}
.p-row .x{padding:0;background:transparent;color:var(--mut)}
.p-sub{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:8px}
.p-sub select{width:auto;flex:1 1 140px;font-size:15px;min-height:44px}
.p-task{border-top:1px solid var(--line);padding-top:12px}.p-task:first-of-type{border-top:0;padding-top:0}
.p-k{display:flex;align-items:center;gap:8px;background:var(--card2);padding:0 14px;font-size:15px}
.p-k[aria-pressed=true]{background:color-mix(in srgb,var(--pc) 20%,var(--card))}
.p-step{display:flex;align-items:center;gap:12px}.p-step button{width:48px;padding:0;font-size:22px}.p-step b{font-size:26px;min-width:52px;text-align:center}
.p-fix{display:grid;gap:8px}.p-fix .row{gap:6px}
#h-star{cursor:pointer}#h-star .hs{display:flex;align-items:center;gap:14px}#h-star .hs .t{flex:1}#h-star .hs b{font-size:17px}#h-star .hs small{display:block;color:var(--mut);font-size:13px}#h-star .prog i{background:#ffc93c}#h-star .hs button{flex:none}
@media(prefers-reduced-motion:reduce){#sterne *{animation:none!important}}
</style>`);

const STAR='M12 1.8l3.1 6.5 7.1.9-5.2 4.9 1.3 7.1L12 17.8l-6.3 3.4L7 14.1 1.8 9.2l7.1-.9z';
const starSvg=(c='s-st')=>`<svg viewBox="0 0 24 24" aria-hidden="true"><path class="${c}" d="${STAR}"/></svg>`;
function jarSvg(n,g){
  // Sterne in Reihen von unten nach oben stapeln, leicht verdreht
  const W=148,H=176,X=26,B=226;let c=Math.min(40,Math.sqrt(W*H/g));
  while(Math.floor(W/c)*Math.floor(H/c)<g)c-=.5;
  const cols=Math.floor(W/c),step=W/cols,full=Math.min(n,g);let s='';
  for(let i=0;i<full;i++){
    const r=Math.floor(i/cols),q=i%cols,rnd=((i*7919+13)%97)/97,x=X+step*(q+.5)+(rnd-.5)*step*.16,y=B-c*(r+.5),k=c*1.12/24;
    s+=`<g${fresh&&i>=full-fresh?' class="s-new"':''}><path class="s-st" transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${Math.round((rnd-.5)*70)}) scale(${k.toFixed(2)}) translate(-12 -12)" d="${STAR}"/></g>`;
  }
  return `<svg viewBox="0 0 200 240" role="img" aria-label="Sternenglas: ${n} von ${g} Sternen"><path d="M40 34h120v10c0 6 24 12 24 32v132c0 16-10 26-26 26H42c-16 0-26-10-26-26V76c0-20 24-26 24-32z" fill="#ffffff1c" stroke="#ffffffb8" stroke-width="4"/>${s}<rect x="34" y="16" width="132" height="22" rx="9" fill="#a78bfa"/><path d="M30 86v92" stroke="#ffffff8c" stroke-width="6" stroke-linecap="round"/></svg>`;
}

// ---------- Kinderseite ----------
const root=document.createElement('div');root.id='sterne';root.hidden=true;root.setAttribute('role','dialog');root.setAttribute('aria-modal','true');root.setAttribute('aria-label','Sternchen');document.body.appendChild(root);
root.innerHTML='<div class="s-in"></div><div class="s-over"></div><div class="s-tw" aria-live="polite"></div>';
const pan=document.createElement('div');pan.id='s-panel';pan.hidden=true;document.body.appendChild(pan);
const view=root.querySelector('.s-in'),over=root.querySelector('.s-over'),tw=root.querySelector('.s-tw');

function render(){
  const n=count(),g=goal(),rw=reward(),t=day(),my=mine(kid),got=my.filter(x=>has(t,kid,x.id)).length;
  card.hidden=false;
  card.innerHTML=`<h2>Sternenglas der Kinder</h2><div class="hs"><div class="t"><b>${Math.min(n,g)} von ${g} Sternen</b><small>${n>=g?'Das Glas ist voll! ':''}${rw?esc(rw.icon+' '+rw.label):'Noch keine Belohnung ausgesucht'}</small></div><button class="pri" data-sopen="1">Öffnen</button></div><div class="prog" style="margin:10px 0 0" aria-hidden="true"><i style="width:${Math.min(100,n/g*100)}%"></i></div>`;
  if(!shown)return;
  const goalHtml=rw?`<div class="s-goal"><span class="e">${esc(rw.icon)}</span><b>${esc(rw.label)}</b><small>${n>=g?'Geschafft!':'Noch '+(g-n)+(g-n===1?' Stern':' Sterne')}</small></div>`
    :rewards.length?'<button class="s-goal" data-pick="1"><span class="e">🎁</span><b>Sucht euch zusammen etwas aus</b></button>':'';
  const html=`<div class="s-top"><button class="s-hold" data-hold="exit"><span>✕ Zur App</span></button>${undo?'<button class="s-undo" data-undo="1" aria-label="Letzten Stern rückgängig machen">↩<span> Rückgängig</span></button>':''}<button class="s-hold" data-hold="panel"><span>Eltern</span></button></div>
  <div class="s-kids" role="group" aria-label="Wer sammelt?">${KIDS.map(k=>`<button data-kid="${esc(k)}" aria-pressed="${k===kid}" style="--pc:${pcol(k)}"><i>${esc(k[0])}</i>${esc(k)}</button>`).join('')}</div>
  <div class="s-main"><div class="s-jar">${jarSvg(n,g)}${goalHtml}</div>
  <div class="s-tasks"><div class="s-mine" role="img" aria-label="${got} von ${my.length} Sternen heute">${my.map((x,i)=>starSvg(i<got?'s-st':'o')).join('')}</div>
  ${my.length?'':'<p class="s-done">Noch keine Aufgaben. Eltern können sie oben rechts eintragen.</p>'}
  ${SLOTS.map(([s,name])=>{const l=my.filter(x=>(x.slot||'tag')===s);return l.length?`<h2>${name}</h2><div class="s-grid">${l.map(x=>{const d=has(t,kid,x.id);return `<button class="s-t${d?' done':''}" data-t="${esc(x.id)}" aria-pressed="${d}"><span class="e">${esc(x.icon)}</span>${esc(x.label)}${d?starSvg():''}</button>`}).join('')}</div>`:''}).join('')}
  ${my.length&&got===my.length?`<p class="s-done">Alles geschafft, ${esc(kid)}!</p>`:''}</div></div>`;
  if(html!==lastHtml)view.innerHTML=lastHtml=html; // unverändert: laufende Animation nicht abbrechen
}
// Schnelles Tippen: sofort anzeigen, aber der Reihe nach speichern. Sonst käme die zweite
// Änderung eines Tages an, bevor der Tag überhaupt angelegt ist, und der Stern ginge verloren.
let queue=Promise.resolve();const pend={},stored=new Set();
function merge(){for(const d in pend)days[d]={...days[d],...pend[d]}}
function setStar(d,k,t,on){
  const f=key(k,t),v=on?Date.now():0,ref=db.collection('stars').doc(d);
  (pend[d]=pend[d]||{})[f]=v;merge();changed();
  const p=queue.then(async()=>{
    try{if(stored.has(d))await ref.update({[f]:v});else await ref.set({d,[f]:v})}
    catch(e){if(days[d])days[d][f]=on?0:v;throw e}
    finally{if(pend[d][f]===v)delete pend[d][f];changed()}
  });
  queue=p.catch(()=>{});return p;
}
function toast(text){
  clearTimeout(toastT);tw.innerHTML=`<div class="s-toast">${esc(text)}</div>`;toastT=setTimeout(()=>{tw.innerHTML=''},3000);
}
function offerUndo(f){undo=f;clearTimeout(undoT);if(f)undoT=setTimeout(()=>offerUndo(null),8000);render()}
const fail=()=>toast('Das konnte nicht gespeichert werden. Bitte nochmal versuchen.');
function fly(from){
  const to=view.querySelector('.s-jar svg').getBoundingClientRect();
  if(calm()||!from.animate)return;
  const s=document.createElement('div');s.className='s-fly';s.innerHTML=starSvg();
  const x0=from.left+from.width/2-32,y0=from.top+from.height/2-32,x1=to.left+to.width/2-32,y1=Math.max(-40,to.top-30);
  s.style.left=x0+'px';s.style.top=y0+'px';root.appendChild(s);
  s.animate([{transform:'scale(.3)'},{transform:`translate(${(x1-x0)*.4}px,${(y1-y0)*.5-40}px) scale(1.5) rotate(140deg)`,offset:.5},{transform:`translate(${x1-x0}px,${y1-y0}px) scale(.6) rotate(320deg)`}],{duration:620,easing:'ease-in-out'}).onfinish=()=>s.remove();
}
function party(){
  const rw=reward();
  over.innerHTML=`<button class="s-party">${calm()?'':Array.from({length:16},(_,i)=>starSvg().replace('<svg','<svg style="left:'+(i*6.3)+'%;animation-delay:-'+((i*1.7)%3).toFixed(1)+'s"')).join('')}<span class="e">${rw?esc(rw.icon):'🎉'}</span><b>Das Glas ist voll!</b><span>${rw?esc(rw.label):'Sucht euch eine Belohnung aus'}</span></button>`;
  over.firstChild.onclick=()=>{over.innerHTML=''};over.firstChild.focus();
}
function pick(){
  over.innerHTML=`<div class="s-pick"><h2>Was wollt ihr zusammen gewinnen?</h2><div class="s-grid">${rewards.map(r=>`<button class="s-t" data-r="${esc(r.id)}"><span class="e">${esc(r.icon)}</span>${esc(r.label)}</button>`).join('')}</div><button data-x="1">Später</button></div>`;
  over.firstChild.onclick=async e=>{const b=e.target.closest('[data-r]');if(b){over.innerHTML='';try{await saveJar({reward:b.dataset.r})}catch(er){fail()}}else if(e.target.closest('[data-x]'))over.innerHTML=''};
}
view.addEventListener('click',async e=>{
  const k=e.target.closest('[data-kid]');
  if(k){undo=null;kid=k.dataset.kid;try{localStorage.setItem('sterneKid',kid)}catch(er){}render();return}
  if(e.target.closest('[data-pick]')){pick();return}
  if(e.target.closest('[data-undo]')){const f=undo;offerUndo(null);if(f)f();return}
  const b=e.target.closest('[data-t]');if(!b)return;
  const id=b.dataset.t,d=day(),who=kid;
  if(has(d,who,id)){b.classList.remove('wig');void b.offsetWidth;b.classList.add('wig');return}
  const from=b.getBoundingClientRect(),before=count();
  fresh++;clearTimeout(freshT);freshT=setTimeout(()=>{fresh=0},1300);
  const p=setStar(d,who,id,true);fly(from);
  offerUndo(()=>setStar(d,who,id,false).catch(fail));
  if(before<goal()&&count()>=goal())setTimeout(()=>{if(shown&&count()>=goal())party()},calm()?0:1300);
  try{await p}catch(er){fail()}
});
// Eltern-Knöpfe reagieren nur auf langes Drücken
let holdT=null,holdB=null;
const holdEnd=()=>{if(holdT){clearTimeout(holdT);holdT=null;holdB.classList.remove('on');toast('Für Eltern: Knopf gedrückt halten')}};
const holdStart=b=>{if(holdT)return;holdB=b;b.classList.add('on');holdT=setTimeout(()=>{holdT=null;b.classList.remove('on');b.dataset.hold==='exit'?leave():openPanel()},800)};
view.addEventListener('pointerdown',e=>{const b=e.target.closest('[data-hold]');if(b)holdStart(b)});
for(const ev of['pointerup','pointercancel'])addEventListener(ev,holdEnd);
view.addEventListener('keydown',e=>{const b=e.target.closest('[data-hold]');if(b&&(e.key==='Enter'||e.key===' ')){e.preventDefault();holdStart(b)}});
view.addEventListener('keyup',e=>{if(e.target.closest('[data-hold]'))holdEnd()});
view.addEventListener('contextmenu',e=>e.preventDefault());

const behind=()=>document.querySelectorAll('body>header,body>.who,body>main,body>nav');
function show(direct){
  if(shown)return;shown=true;root.hidden=false;behind().forEach(x=>x.inert=true);document.documentElement.style.overflow='hidden';
  if(direct)history.replaceState(null,'','#sterne');else{history.pushState(null,'','#sterne');pushed=true}
  render();root.scrollTop=0;
}
function hide(){undo=null;shown=false;panel=false;root.hidden=pan.hidden=true;over.innerHTML=tw.innerHTML='';behind().forEach(x=>x.inert=false);document.documentElement.style.overflow='';render()}
function leave(){if(pushed)history.back();else{history.replaceState(null,'','#pinnwand');hide()}}
addEventListener('popstate',()=>{if(shown&&location.hash!=='#sterne'){pushed=false;hide()}});
card.addEventListener('click',()=>show());

// ---------- Elternbereich ----------
const saveJar=p=>{const j={...jar,...p};return db.doc('starcfg/jar').set(j)};
const saveTasks=()=>db.doc('starcfg/tasks').set({list:tasks});
const saveRewards=()=>db.doc('starcfg/rewards').set({list:rewards});
const icons=(l,cur)=>[...new Set([cur,...l])].map(i=>`<option${i===cur?' selected':''}>${i}</option>`).join('');
function openPanel(){panel=true;pan.hidden=false;confirmNew=false;delTask=null;fixDay=0;msg='';renderPanel();pan.scrollTop=0}
function renderPanel(){
  if(!panel)return;
  const n=count(),g=goal(),rw=reward(),nums=KIDS.map(k=>mine(k).length),uneven=nums.some(x=>x!==nums[0]),d=day(-fixDay),perDay=nums.reduce((a,b)=>a+b,0);
  pan.innerHTML=`<div class="p-in"><div class="p-h"><h2>Sternchen einstellen</h2><button class="pri" data-a="close">Fertig</button></div><p id="p-msg" role="status">${esc(msg)}</p>
  <div class="card"><h3>Sternenglas</h3><p>${Math.min(n,g)} von ${g} Sternen${n>g?`, ${n-g} weitere zählen schon fürs nächste Glas`:''}.</p>
    <div class="p-step"><button class="ghost" data-a="goal-" aria-label="Weniger Sterne">−</button><b>${g}</b><button class="ghost" data-a="goal+" aria-label="Mehr Sterne">+</button><span>Sterne bis zur Belohnung</span></div>
    ${perDay?`<p>Zusammen sind höchstens ${perDay} Sterne am Tag möglich, das Glas ist also frühestens nach ${Math.ceil(g/perDay)} ${Math.ceil(g/perDay)===1?'Tag':'Tagen'} voll.</p>`:''}
    <label class="lb">Belohnung für dieses Glas<select data-f="reward"><option value="">Die Kinder suchen selbst aus</option>${rewards.map(r=>`<option value="${esc(r.id)}"${rw===r?' selected':''}>${esc(r.icon+' '+r.label)}</option>`).join('')}</select></label>
    ${n>=g?`<button class="pri" data-a="new">Belohnung eingelöst, neues Glas beginnen</button>`:confirmNew?`<p class="warn">Das Glas ist noch nicht voll. Die ${n} gesammelten Sterne wären dann weg.</p><div class="row"><button class="pri" data-a="empty">Trotzdem leeren</button><button class="ghost" data-a="keep">Abbrechen</button></div>`:n?'<button class="ghost" data-a="ask">Glas vorzeitig leeren</button>':''}
  </div>
  <div class="card"><h3>Sterne korrigieren</h3><div class="seg" style="margin:0"><button data-a="d0" aria-pressed="${!fixDay}">Heute</button><button data-a="d1" aria-pressed="${!!fixDay}">Gestern</button></div>
    ${KIDS.map(k=>`<div class="p-fix"><b>${esc(k)}</b><div class="row">${mine(k).map(t=>`<button class="p-k" style="--pc:${pcol(k)}" data-fix="${esc(t.id)}" data-k="${esc(k)}" aria-pressed="${has(d,k,t.id)}"><span class="ck"></span>${esc(t.icon+' '+t.label)}</button>`).join('')}</div></div>`).join('')}</div>
  <div class="card"><h3>Aufgaben</h3><p>${KIDS.map((k,i)=>esc(k)+': '+nums[i]).join(' · ')}</p>${uneven?'<p class="warn">Die Kinder haben gerade unterschiedlich viele Aufgaben und können deshalb nicht gleich viele Sterne sammeln.</p>':''}
    ${tasks.map(t=>`<div class="p-row p-task" data-task="${esc(t.id)}"><select data-f="icon" aria-label="Bild">${icons(T_ICONS,t.icon)}</select><input type="text" data-f="label" value="${esc(t.label)}" maxlength="40" aria-label="Aufgabe"><button class="x" data-a="del" aria-label="${esc(t.label)} löschen">✕</button>
      ${delTask===t.id?'<div class="p-sub"><button class="pri" data-a="del2">Aufgabe löschen</button><button class="ghost" data-a="keep">Behalten</button></div>':''}
      <div class="p-sub">${KIDS.map(k=>`<button class="p-k" style="--pc:${pcol(k)}" data-tk="${esc(k)}" aria-pressed="${(t.kids||[]).includes(k)}"><span class="ck"></span>${esc(k)}</button>`).join('')}<select data-f="slot" aria-label="Bereich">${SLOTS.map(([s,l])=>`<option value="${s}"${(t.slot||'tag')===s?' selected':''}>${l}</option>`).join('')}</select></div></div>`).join('')}
    <button class="ghost" data-a="addt">+ Aufgabe</button></div>
  <div class="card"><h3>Belohnungen</h3>${rewards.map(r=>`<div class="p-row" data-rew="${esc(r.id)}"><select data-f="icon" aria-label="Bild">${icons(R_ICONS,r.icon)}</select><input type="text" data-f="label" value="${esc(r.label)}" maxlength="40" aria-label="Belohnung"><button class="x" data-a="delr" aria-label="${esc(r.label)} löschen">✕</button></div>`).join('')}<button class="ghost" data-a="addr">+ Belohnung</button></div>
  ${history_.length?`<div class="card"><h3>Schon geschafft</h3>${history_.slice(-10).reverse().map(h=>`<p>${esc((h.icon||'🎉')+' '+(h.label||'Glas voll'))}, ${new Date(h.at).toLocaleDateString('de-DE',{day:'numeric',month:'long'})}</p>`).join('')}</div>`:''}</div>`;
}
async function save(p){try{await p}catch(e){const m=pan.querySelector('#p-msg');msg='Das konnte nicht gespeichert werden. Bitte Internet prüfen.';if(m)m.textContent=msg;pan.scrollTop=0}}
pan.addEventListener('click',async e=>{
  const fx=e.target.closest('[data-fix]');if(fx){await save(setStar(day(-fixDay),fx.dataset.k,fx.dataset.fix,fx.getAttribute('aria-pressed')!=='true'));return}
  const row=e.target.closest('[data-task]'),t=row&&tasks.find(x=>x.id===row.dataset.task);
  const tk=e.target.closest('[data-tk]');if(tk&&t){const s=new Set(t.kids||[]);s.has(tk.dataset.tk)?s.delete(tk.dataset.tk):s.add(tk.dataset.tk);t.kids=[...s];renderPanel();await save(saveTasks());return}
  const b=e.target.closest('[data-a]');if(!b)return;const a=b.dataset.a,n=count(),g=goal();
  if(a==='close'){panel=false;pan.hidden=true;render()}
  else if(a==='goal-'||a==='goal+'){await save(saveJar({goal:Math.min(150,Math.max(5,g+(a==='goal+'?5:-5)))}))}
  else if(a==='new'){const rw=reward(),h=[...history_,{at:Date.now(),icon:rw?rw.icon:'🎉',label:rw?rw.label:'Glas voll'}].slice(-50);await save(Promise.all([saveJar({goal:g,start:Date.now(),carry:n-g,reward:''}),db.doc('starcfg/history').set({list:h})]))}
  else if(a==='ask'){confirmNew=true;renderPanel()}
  else if(a==='empty'){confirmNew=false;await save(saveJar({goal:g,start:Date.now(),carry:0}))}
  else if(a==='keep'){confirmNew=false;delTask=null;renderPanel()}
  else if(a==='d0'||a==='d1'){fixDay=a==='d1'?1:0;renderPanel()}
  else if(a==='del'&&t){delTask=t.id;renderPanel()}
  else if(a==='del2'&&t){delTask=null;tasks=tasks.filter(x=>x!==t);renderPanel();await save(saveTasks())}
  else if(a==='addt'){const id=newId();tasks=[...tasks,{id,icon:'⭐',label:'Neue Aufgabe',slot:'tag',kids:[...KIDS]}];renderPanel();const i=pan.querySelector(`[data-task="${id}"] input`);i.focus();i.select();await save(saveTasks())}
  else if(a==='addr'){const id=newId();rewards=[...rewards,{id,icon:'🎁',label:'Neue Belohnung'}];renderPanel();const i=pan.querySelector(`[data-rew="${id}"] input`);i.focus();i.select();await save(saveRewards())}
  else if(a==='delr'){const id=b.closest('[data-rew]').dataset.rew;rewards=rewards.filter(x=>x.id!==id);renderPanel();await save(saveRewards())}
});
pan.addEventListener('change',async e=>{
  const f=e.target.dataset.f;if(!f)return;const v=e.target.value.trim();
  if(f==='reward'){await save(saveJar({reward:v}));return}
  const tr=e.target.closest('[data-task]'),rr=e.target.closest('[data-rew]');
  const o=tr?tasks.find(x=>x.id===tr.dataset.task):rewards.find(x=>x.id===rr.dataset.rew);
  if(!o)return;if(!v){e.target.value=o[f];return}
  o[f]=v;
  // Nicht neu zeichnen, sonst geht der nächste Tipp ins Leere
  quiet=true;const p=tr?saveTasks():saveRewards();quiet=false;await save(p);
});

// ---------- Daten ----------
function changed(){render();if(!quiet&&!(pan.contains(document.activeElement)&&document.activeElement.matches('input,select')))renderPanel()}
const list=s=>s&&Array.isArray(s.list)?s.list.filter(x=>x&&x.id&&x.label):[];
db.collection('starcfg').onSnapshot(s=>{
  const c={};s.docs.forEach(d=>{c[d.id]=d.data()});
  tasks=list(c.tasks);rewards=list(c.rewards);jar=c.jar||{};history_=((c.history||{}).list||[]).filter(h=>h&&h.at);changed()},()=>{});
db.collection('stars').onSnapshot(s=>{days={};stored.clear();s.docs.forEach(d=>{days[d.id]=d.data()||{};stored.add(d.id)});merge();changed()},()=>{});
let last=day();const tick=()=>{if(day()!==last){last=day();changed()}};
setInterval(tick,60000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)tick()});
if(open)show(true);
};
