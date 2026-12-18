// Familien-App: Anmeldung und Datenanbindung an Supabase.
// Hier stehen keine persönlichen Daten. Alles Familiäre liegt geschützt in der Datenbank.
(function(){
'use strict';
const SB_URL='https://sczvfaaocaxpnwaxxbux.supabase.co';
const SB_KEY='sb_publishable_UQiVaZIf6KSg8_hJ9TGlig_e7q0IHlC';
const sb=window.supabase.createClient(SB_URL,SB_KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
const TABLE='fam_docs';
const STANDALONE=!!(navigator.standalone||matchMedia('(display-mode: standalone)').matches);

// ---------- kleine Datenbank-Schicht (gleiche Schnittstelle wie vorher) ----------
const cache=new Map();           // col -> Map(id -> data)
const listeners=new Set();
const clone=o=>o==null?o:JSON.parse(JSON.stringify(o));
const colMap=c=>{let m=cache.get(c);if(!m){m=new Map();cache.set(c,m)}return m};
const META={fromCache:false};
function colSnap(col,filter){
  const docs=[];for(const[id,d]of colMap(col)){if(filter&&!(d&&d[filter[0]]===filter[1]))continue;docs.push({id,data:()=>clone(d),exists:true})}
  return {docs,size:docs.length,empty:!docs.length,metadata:META};
}
function docSnap(col,id){const d=colMap(col).get(id);return {id,exists:d!==undefined,data:()=>clone(d),metadata:META}}
function fire(l){try{l.cb(l.doc?docSnap(l.col,l.doc):colSnap(l.col,l.filter))}catch(e){console.error(e)}}
function notify(col){for(const l of listeners)if(l.col===col)fire(l)}
function notifyAll(){for(const l of listeners)fire(l)}
function listen(l){listeners.add(l);queueMicrotask(()=>listeners.has(l)&&fire(l));return()=>listeners.delete(l)}
async function loadAll(){
  const all=[];for(let from=0;;from+=1000){const{data,error}=await sb.from(TABLE).select('col,id,data').range(from,from+999);if(error)throw error;all.push(...data);if(data.length<1000)break}
  cache.clear();for(const r of all)colMap(r.col).set(r.id,r.data);
}
const rid=()=>{const a='abcdefghijklmnopqrstuvwxyz0123456789';let s='';const b=crypto.getRandomValues(new Uint8Array(20));for(const x of b)s+=a[x%36];return s};
async function guard(col,p){try{const{error}=await p;if(error)throw error}catch(e){try{await loadAll();notifyAll()}catch(_){}throw e}}
function docRef(col,id){return{
  id,
  onSnapshot:(cb,err)=>listen({col,doc:id,cb,err}),
  get:async()=>docSnap(col,id),
  set:async data=>{colMap(col).set(id,clone(data));notify(col);await guard(col,sb.from(TABLE).upsert({col,id,data}))},
  update:async patch=>{const cur=colMap(col).get(id);if(cur===undefined)throw Object.assign(new Error('not found'),{code:'not_found'});colMap(col).set(id,{...cur,...clone(patch)});notify(col);await guard(col,sb.rpc('fam_patch',{p_col:col,p_id:id,p_patch:patch}))},
  delete:async()=>{colMap(col).delete(id);notify(col);await guard(col,sb.from(TABLE).delete().eq('col',col).eq('id',id))}
}}
function colRef(col,filter){return{
  doc:id=>docRef(col,String(id)),
  where:(f,op,v)=>colRef(col,[f,v]),
  onSnapshot:(cb,err)=>listen({col,filter,cb,err}),
  add:async data=>{const id=rid();await docRef(col,id).set(data);return{id}}
}}
const DB={collection:c=>colRef(c,null),doc:p=>{const i=p.indexOf('/');return docRef(p.slice(0,i),p.slice(i+1))}};
function startRealtime(){
  sb.channel('fam-docs').on('postgres_changes',{event:'*',schema:'public',table:TABLE},p=>{
    const r=p.eventType==='DELETE'?p.old:p.new;if(!r||!r.col)return;
    if(p.eventType==='DELETE')colMap(r.col).delete(r.id);else colMap(r.col).set(r.id,r.data);
    notify(r.col);
  }).subscribe(st=>{if(st==='SUBSCRIBED')loadAll().then(notifyAll).catch(()=>{})});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)loadAll().then(notifyAll).catch(()=>{})});
}

// ---------- Anmeldebildschirm ----------
const css=`#auth{position:fixed;inset:0;z-index:999;background:var(--bg,#f4f5f7);color:var(--ink,#14161a);display:flex;align-items:center;justify-content:center;padding:24px;font-family:'Plus Jakarta Sans',system-ui,sans-serif}
#auth .box{width:100%;max-width:380px;background:var(--card,#fff);border-radius:24px;padding:28px 24px;box-shadow:0 10px 40px #0002}
#auth h1{margin:0 0 6px;font-size:24px}#auth p{margin:0 0 16px;color:var(--mut,#6b7280);font-size:15px;line-height:1.45}
#auth input{width:100%;box-sizing:border-box;font:inherit;font-size:17px;padding:14px 16px;border-radius:14px;border:1px solid var(--line,#e6e8ec);background:var(--card2,#eef0f3);color:inherit;margin-bottom:12px}
#auth button{width:100%;font:inherit;font-weight:700;font-size:16px;padding:14px;border-radius:14px;border:0;background:var(--acc,#ff5b3a);color:#fff;cursor:pointer}
#auth button.l{background:none;color:var(--mut,#6b7280);font-weight:500;margin-top:6px}#auth .msg{margin-top:12px;font-size:14px;color:var(--mut,#6b7280)}#auth .err{color:#c0392b}
#auth .logo{width:56px;height:56px;border-radius:16px;background:var(--acc,#ff5b3a);display:flex;align-items:center;justify-content:center;font-size:30px;margin-bottom:14px}`;
function el(h){const d=document.createElement('div');d.innerHTML=h;return d.firstElementChild}
let authEl=null;
function showAuth(state,info){
  if(!document.getElementById('auth-css')){const s=document.createElement('style');s.id='auth-css';s.textContent=css;document.head.appendChild(s)}
  authEl?.remove();
  const mail=localStorage.getItem('famMail')||'';
  if(state==='mail')authEl=el(`<div id="auth"><form class="box"><div class="logo">🏡</div><h1>Familien-App</h1><p>${STANDALONE?'Melde dich mit E-Mail und Passwort an. Danach bleibst du angemeldet.':'Melde dich mit E-Mail und Passwort an. Noch kein Passwort? Dann lass das Feld leer und hol dir einen Anmelde-Link per Mail.'}</p><input type="email" id="au-m" autocomplete="email" placeholder="E-Mail-Adresse" required value="${mail.replace(/"/g,'')}"><input type="password" id="au-p" autocomplete="current-password" placeholder="Passwort"><button>Anmelden</button><button type="button" class="l" id="au-l">Noch kein Passwort: Link per Mail schicken</button><div class="msg ${info?.err?'err':''}">${info?.text||''}</div></form></div>`);
  else if(state==='sent')authEl=el(`<div id="auth"><form class="box"><div class="logo">✉️</div><h1>Schau in dein Postfach</h1><p>Wir haben eine Mail an <b>${mail.replace(/</g,'&lt;')}</b> geschickt. Tippe auf den Link darin. Danach kannst du in der App unter ⚙ ein Passwort festlegen, dann geht die Anmeldung künftig ohne Mail, auch in der App auf dem Home-Bildschirm.</p><input inputmode="numeric" autocomplete="one-time-code" id="au-c" placeholder="Code (falls in der Mail)" maxlength="10"><button>Mit Code anmelden</button><button type="button" class="l" id="au-b">Andere E-Mail-Adresse</button><div class="msg ${info?.err?'err':''}">${info?.text||''}</div></form></div>`);
  else if(state==='deny')authEl=el(`<div id="auth"><div class="box"><div class="logo">🔒</div><h1>Nicht freigeschaltet</h1><p>Die Adresse <b>${(info||'').replace(/</g,'&lt;')}</b> gehört noch nicht zur Familie. Bitte Frank, sie freischalten zu lassen.</p><button id="au-o">Abmelden</button></div></div>`);
  else authEl=el(`<div id="auth"><div class="box"><div class="logo">🏡</div><h1>Familien-App</h1><p>${info||'Wird geladen …'}</p></div></div>`);
  document.body.appendChild(authEl);
  const f=authEl.querySelector('form');
  if(state==='mail'){
    const sendLink=async()=>{const m=f.querySelector('#au-m').value.trim().toLowerCase();if(!m)return showAuth('mail',{err:1,text:'Bitte E-Mail-Adresse eingeben.'});localStorage.setItem('famMail',m);
      const{error}=await sb.auth.signInWithOtp({email:m,options:{emailRedirectTo:location.origin+location.pathname}});
      if(error)showAuth('mail',{err:1,text:/rate|security/i.test(error.message)?'Bitte eine Minute warten und dann nochmal versuchen.':'Das hat nicht geklappt: '+error.message});else showAuth('sent')};
    f.querySelector('#au-l').onclick=sendLink;
    f.onsubmit=async e=>{e.preventDefault();const m=f.querySelector('#au-m').value.trim().toLowerCase(),pw=f.querySelector('#au-p').value;if(!m)return;localStorage.setItem('famMail',m);
      if(!pw)return sendLink();f.querySelector('button').disabled=true;
      const{error}=await sb.auth.signInWithPassword({email:m,password:pw});
      if(error)showAuth('mail',{err:1,text:/invalid/i.test(error.message)?'E-Mail oder Passwort stimmt nicht. Noch kein Passwort? Dann den Link per Mail anfordern und in der App unter ⚙ ein Passwort festlegen.':'Das hat nicht geklappt: '+error.message})}}
  if(state==='sent'){authEl.querySelector('#au-b').onclick=()=>showAuth('mail');
    f.onsubmit=async e=>{e.preventDefault();const t=f.querySelector('#au-c').value.replace(/\D/g,'');if(t.length<6)return showAuth('sent',{err:1,text:'Bitte den Code aus der Mail eingeben oder auf den Link tippen.'});
      const{error}=await sb.auth.verifyOtp({email:mail,token:t,type:'email'});if(error)showAuth('sent',{err:1,text:'Der Code stimmt nicht oder ist abgelaufen.'})}}
  if(state==='deny')authEl.querySelector('#au-o').onclick=()=>window.famLogout();
}
window.famSetPw=async pw=>{const{error}=await sb.auth.updateUser({password:pw});if(error)throw error};
const VAPID_PUBLIC='BAT5KBfHpcY_q2Ge75TjiKqR6rITO-6r3pBTOU2ofdB4xToS7v3Fx035ew-B80IgmBjtbAwo0Rg9cY0ctbKTW1o';
const swReady=('serviceWorker' in navigator)?navigator.serviceWorker.register('sw.js').then(()=>navigator.serviceWorker.ready).catch(()=>null):Promise.resolve(null);
const b64u=s=>{const p='='.repeat((4-s.length%4)%4),b=atob((s+p).replace(/-/g,'+').replace(/_/g,'/'));return Uint8Array.from(b,c=>c.charCodeAt(0))};
window.famPush={
  supported:()=>'serviceWorker' in navigator&&'PushManager' in window&&'Notification' in window,
  permission:()=>('Notification' in window)?Notification.permission:'unsupported',
  async status(){const r=await swReady;const sub=r&&await r.pushManager.getSubscription();if(!sub)return{on:false};const{data}=await sb.from('push_subs').select('persons').eq('endpoint',sub.endpoint).maybeSingle();return{on:!!data,persons:(data&&data.persons)||[]}},
  async enable(persons){const r=await swReady;if(!r)throw new Error('Mitteilungen werden hier nicht unterstützt.');const perm=await Notification.requestPermission();if(perm!=='granted')throw new Error('Mitteilungen wurden nicht erlaubt. Du kannst sie in den Einstellungen des Handys/Browsers für diese Seite freigeben.');let sub=await r.pushManager.getSubscription();if(!sub)sub=await r.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:b64u(VAPID_PUBLIC)});const{error}=await sb.from('push_subs').upsert({endpoint:sub.endpoint,sub:sub.toJSON(),persons:persons||[]},{onConflict:'endpoint'});if(error)throw error},
  async setPersons(persons){const r=await swReady;const sub=r&&await r.pushManager.getSubscription();if(!sub)return;const{error}=await sb.from('push_subs').update({persons}).eq('endpoint',sub.endpoint);if(error)throw error},
  async disable(){const r=await swReady;const sub=r&&await r.pushManager.getSubscription();if(sub){await sb.from('push_subs').delete().eq('endpoint',sub.endpoint);await sub.unsubscribe().catch(()=>{})}},
  async test(){const{data,error}=await sb.functions.invoke('morning-briefing',{body:{}});if(error)throw error;return data}
};
window.famLogout=async()=>{try{await sb.auth.signOut()}catch(e){}localStorage.removeItem('lockOn');location.replace(location.pathname)};

let started=false;
const domReady=new Promise(r=>document.readyState==='loading'?document.addEventListener('DOMContentLoaded',r):r());
async function start(session){
  if(started)return;started=true;
  await domReady;showAuth('load');
  try{
    const email=(session.user.email||'').toLowerCase();
    const{data:mem,error}=await sb.from('fam_members').select('email,name,role').eq('email',email).maybeSingle();
    if(error)throw error;
    if(!mem){started=false;return showAuth('deny',email)}
    await loadAll();
    const FAM=colMap('settings').get('family')||{};
    const ME={email,name:mem.name,admin:mem.role==='admin'};
    authEl?.remove();authEl=null;
    window.startApp(FAM,DB,ME);
    startRealtime();
  }catch(e){started=false;console.error(e);showAuth('load','Die Daten konnten nicht geladen werden. Bitte Internetverbindung prüfen und die Seite neu laden.')}
}
// Automatisch auf neue Version aktualisieren
async function checkVersion(){try{const v=(await (await fetch('version.txt?t='+Date.now(),{cache:'no-store'})).text()).trim();if(v&&window.APP_VERSION&&v!==window.APP_VERSION&&sessionStorage.getItem('reloadFor')!==v){sessionStorage.setItem('reloadFor',v);location.reload()}}catch(e){}}
checkVersion();document.addEventListener('visibilitychange',()=>{if(!document.hidden)checkVersion()});setInterval(checkVersion,10*60*1000);
sb.auth.onAuthStateChange((ev,session)=>{if(session&&!started)setTimeout(()=>start(session),0)});
(async()=>{
  const{data:{session}}=await sb.auth.getSession();await domReady;
  if(session)start(session);else if(!/access_token|error_description/.test(location.hash))showAuth('mail',/error/.test(location.hash)?{err:1,text:'Der Link ist abgelaufen. Bitte einen neuen anfordern.'}:null);
  if(/access_token|error/.test(location.hash))history.replaceState(null,'',location.pathname);
})();
})();
