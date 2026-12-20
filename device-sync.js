/* Star Calendar device data sync. No token is stored in files or browser storage. */
(()=>{
'use strict';
const el=id=>document.getElementById(id);
const root='star-calendar/manifest.json', chunkSize=700*1024, manifestLimit=900*1024;
let conn=null,running=false,autoReady=false,timer=null,retryAt=0,gesture=new Set();
const utf=s=>new TextEncoder().encode(s), decodeText=b=>new TextDecoder('utf-8',{fatal:true}).decode(b);
const canonical=v=>JSON.stringify(v,(_,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
const digest=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),n=>n.toString(16).padStart(2,'0')).join('');
const encode=b=>{let s='';for(let i=0;i<b.length;i+=8192)s+=String.fromCharCode(...b.subarray(i,i+8192));return btoa(s);};
const decode=s=>{const raw=atob(s.replace(/\s/g,''));return Uint8Array.from(raw,c=>c.charCodeAt(0));};
const hex=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const fields=['id','date','time','title','notes','color','images','type','x','y','w','h','rotation','category','reminderMinutes','durationMinutes','allDayReminder','googleCalendarId','googleEventId','googleEventUrl','googleReminderState','googleReportedReminder','googleEtag','googleBase','googleDuration','googleConflict'];
function clean(e){const v=Object.fromEntries(fields.filter(k=>Object.hasOwn(e,k)).map(k=>[k,e[k]]));if(!validItem(v)||v.id.length>200)throw Error('Invalid calendar record. Nothing was replaced.');return v;}
function show(s){el('ds-status').textContent=s;el('ds-open').title=s;}
function busyState(v){running=v;for(const id of ['connect','disconnect','now','upload','download','backup','restore'])el('ds-'+id).disabled=v;el('ds-progress').hidden=!v;if(v){el('ds-progress').removeAttribute('value');}}
function progress(n,total){const p=el('ds-progress');p.max=Math.max(1,total);p.value=n;}
function buttons(){el('ds-setup').hidden=!!conn;el('ds-connected').hidden=!conn;el('ds-account').textContent=conn?.repo||'';el('ds-open').textContent='Device Sync'+(conn?' •':'');}
const pref='star-calendar-device-repo-v1', pauseKey='star-calendar-device-paused-v1';
function isPaused(){try{return localStorage.getItem(pauseKey)==='1';}catch{return false;}}
function markPaused(v){try{localStorage.setItem(pauseKey,v?'1':'0');}catch{}}
function baselineKey(){return 'star-calendar-device-base-v1:'+conn.repo.toLowerCase()+':'+conn.branch;}
function baseline(){try{const v=JSON.parse(localStorage.getItem(baselineKey())||'null');return v&&Array.isArray(v.hashes)?v:null;}catch{return null;}}
function lastLabel(){const v=conn&&baseline();el('ds-last').textContent=v?.at?'Last successful sync: '+new Date(v.at).toLocaleString():'';}
function remember(entries){try{localStorage.setItem(baselineKey(),JSON.stringify({at:new Date().toISOString(),hashes:[...entries].map(([id,d])=>[id,d.hash])}));markPaused(false);lastLabel();return true;}catch{return false;}}
async function req(path,{method='GET',body,missing=false}={}){
 const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),90000);try{
 const response=await fetch('https://api.github.com/repos/'+conn.repo+path,{method,headers:{Accept:'application/vnd.github+json',Authorization:'Bearer '+conn.token,'X-GitHub-Api-Version':'2022-11-28',...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,credentials:'omit',cache:'no-store',redirect:'error',signal:controller.signal});
 if(response.status===404&&missing)return null;
 if(!response.ok){if(response.status===401)throw Error('Token expired or invalid. Reconnect with a valid token.');if(response.status===403||response.status===429){retryAt=Date.now()+Math.max(60000,Number(response.headers.get('Retry-After')||0)*1000);throw Error('GitHub denied access or is rate limiting. Check Contents read/write permissions.');}if(response.status===404)throw Error('Repository not found, or the token has no access.');if(response.status===409||response.status===422)throw Error('Another device may have saved first, or GitHub rejected the write. Sync again.');throw Error('GitHub request failed (HTTP '+response.status+').');}
 return response.json();
 }finally{clearTimeout(timeout);}
}
async function verify(){const r=await req('');if(r.private!==true||r.has_pages!==false)throw Error('Choose a PRIVATE data repository with GitHub Pages disabled.');if(!r.default_branch)throw Error('Create a README in your private repository first.');if(conn.branch&&conn.branch!==r.default_branch)throw Error('Default branch changed. Reconnect.');conn.branch=r.default_branch;}
const contentPath=p=>'/contents/'+p+'?ref='+encodeURIComponent(conn.branch);
async function getFile(p,limit,missing=false){const m=await req(contentPath(p),{missing});if(!m)return null;if(m.type!=='file'||typeof m.sha!=='string'||m.size>limit||m.encoding!=='base64'||typeof m.content!=='string')throw Error('Invalid or oversized GitHub file.');const bytes=decode(m.content);if(bytes.length!==m.size||bytes.length>limit)throw Error('GitHub file size mismatch.');return {sha:m.sha,bytes};}
const partPath=h=>'star-calendar/chunks/'+h+'.bin';
async function putFile(p,bytes,sha){return req('/contents/'+p,{method:'PUT',body:{message:p===root?'Sync Star Calendar':'Store calendar data chunk',content:encode(bytes),branch:conn.branch,...(sha?{sha}:{})}});}
function validateDescriptor(d){if(!d||!hex(d.hash)||!Number.isSafeInteger(d.size)||d.size<=0||d.size>100*1024*1024||!Array.isArray(d.parts)||d.parts.length!==Math.ceil(d.size/chunkSize))throw Error('Invalid calendar manifest descriptor.');let left=d.size;for(const p of d.parts){if(!p||!hex(p.hash)||p.size!==Math.min(chunkSize,left))throw Error('Invalid calendar chunk descriptor.');left-=p.size;}}
async function remoteManifest(){const m=await getFile(root,manifestLimit,true);if(!m)return {sha:null,entries:new Map()};const data=JSON.parse(decodeText(m.bytes));if(data.app!=='star-calendar'||data.version!==1||!Array.isArray(data.entries))throw Error('The GitHub copy is not a valid Star Calendar snapshot.');const entries=new Map();for(const pair of data.entries){if(!Array.isArray(pair)||pair.length!==2||typeof pair[0]!=='string'||pair[0].length>200||entries.has(pair[0]))throw Error('Invalid calendar record ID.');validateDescriptor(pair[1]);entries.set(pair[0],pair[1]);}return {sha:m.sha,entries};}
async function localPlan(records){const map=new Map();for(const item of records){const record=clean(item),bytes=utf(canonical(record));if(map.has(record.id))throw Error('Duplicate calendar record ID.');if(bytes.length>100*1024*1024)throw Error('One calendar event is too large for synchronization.');const hash=await digest(bytes);map.set(record.id,{record,bytes,hash,size:bytes.length});}return map;}
function merge(local,remote,base,mode='sync'){
 const b=new Map(base?.hashes||[]),out=new Map(),conflicts=[];
 for(const id of new Set([...local.keys(),...remote.keys(),...b.keys()])){
  const l=local.get(id),r=remote.get(id),lh=l?.hash,rh=r?.hash,bh=b.get(id);let choice;
  if(mode==='upload')choice=l?'local':null;
  else if(mode==='download')choice=r?'remote':null;
  else if(lh===rh)choice=r?'remote':null;
  else if(!base){if(l&&r){conflicts.push(id);continue;}choice=l?'local':'remote';}
  else if(lh===bh)choice=r?'remote':null;
  else if(rh===bh)choice=l?'local':null;
  else {conflicts.push(id);continue;}
  if(choice)out.set(id,{choice,hash:(choice==='local'?l:r).hash});
 }
 return {out,conflicts};
}
async function uploadRecord(item,knownParts){const parts=[];for(let off=0;off<item.bytes.length;off+=chunkSize){
 const bytes=item.bytes.subarray(off,off+chunkSize),hash=await digest(bytes);parts.push({hash,size:bytes.length});if(knownParts.has(hash))continue;
 const existing=await getFile(partPath(hash),chunkSize,true);
 if(existing){if(existing.bytes.length!==bytes.length||await digest(existing.bytes)!==hash)throw Error('A shared data chunk is damaged.');}
 else {try{await putFile(partPath(hash),bytes);}catch(err){const other=await getFile(partPath(hash),chunkSize,true);if(!other||await digest(other.bytes)!==hash)throw err;}}
 knownParts.add(hash);
 }return {hash:item.hash,size:item.size,parts};}
async function downloadRecord(id,d){validateDescriptor(d);const bytes=new Uint8Array(d.size);let pos=0;for(const p of d.parts){const f=await getFile(partPath(p.hash),chunkSize);if(f.bytes.length!==p.size||await digest(f.bytes)!==p.hash)throw Error('A shared data chunk is damaged. Your calendar was not replaced.');bytes.set(f.bytes,pos);pos+=p.size;}if(await digest(bytes)!==d.hash)throw Error('Calendar record checksum mismatch.');const item=clean(JSON.parse(decodeText(bytes)));if(item.id!==id)throw Error('Calendar record ID mismatch.');return item;}
const sortedMap=m=>[...m].sort(([a],[b])=>a<b?-1:a>b?1:0);
function sameEntries(a,b){return a.size===b.size&&[...a].every(([id,d])=>b.get(id)?.hash===d.hash);}
function idle(){return ready&&!busy&&!stickerSaving&&!stickerGestureActive&&!pasteSaving&&!gesture.size&&!el('event-dialog').open&&!googleSyncBusy;}
function signatures(records){return canonical(records.map(clean).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0));}
async function replaceAtomic(before,next){
 if(!idle())throw Error('Finish editing before applying the shared calendar.');
 // Compare and update in one IndexedDB transaction, including other tabs.
 await new Promise((resolve,reject)=>{const tx=db.transaction('events','readwrite'),store=tx.objectStore('events'),q=store.getAll();let failure;tx.oncomplete=resolve;tx.onabort=()=>reject(failure||tx.error||Error('Calendar save canceled.'));tx.onerror=()=>reject(tx.error||Error('Calendar save failed.'));
 q.onsuccess=()=>{try{if(!idle()||signatures(q.result)!==signatures(before))throw Error('Calendar changed during sync. Try Sync Now again.');store.clear();for(const e of next)store.put(e);}catch(err){failure=err;tx.abort();}};
 });
}
async function sync(mode='sync',manual=false){
 if(!conn||running||!ready)return;
 if(!idle()){if(manual)show('Finish editing or wait for Google sync, then try again.');return;}
 if(!navigator.onLine){show('Offline — calendar changes stay on this device.');return;}
 if(!manual&&(!autoReady||!el('ds-auto').checked||Date.now()<retryAt))return;
 busyState(true);show('Checking GitHub and this device…');
 try{
  await verify();const before=await readAll(),local=await localPlan(before),remote=await remoteManifest(),base=baseline();
  if(!remote.sha&&base&&mode!=='upload')throw Error('The shared manifest is missing. Back up first, then use Upload This Device to recreate it.');
  if(mode==='download'&&!remote.sha)throw Error('No GitHub copy yet. Upload from the device with your correct calendar first.');
  const {out,conflicts}=merge(local,remote.entries,base,mode);
  if(conflicts.length){autoReady=false;show(conflicts.length+' event(s) have different edits on both devices. Both copies are safe. Back up both, then choose Upload This Device or Download GitHub Copy.');return;}
  if(mode==='upload'&&!confirm('Replace the shared GitHub calendar with this device’s '+local.size+' records? Back up both devices first.'))return;
  if(mode==='download'&&!confirm('Replace this device’s calendar with '+remote.entries.size+' GitHub records? Back up this device first.'))return;
  const entries=new Map(),next=[],knownParts=new Set([...remote.entries.values()].flatMap(d=>d.parts.map(p=>p.hash)));
  let done=0;progress(0,out.size);
  for(const [id,c] of out){
   const l=local.get(id),r=remote.entries.get(id);
   if(l?.hash===c.hash&&r?.hash===c.hash){next.push(l.record);entries.set(id,r);}
   else if(c.choice==='local'){show('Uploading changed calendar records…');entries.set(id,await uploadRecord(l,knownParts));next.push(l.record);}
   else {show('Downloading changed calendar records…');next.push(await downloadRecord(id,r));entries.set(id,r);}
   progress(++done,out.size);
  }
  if(!idle()||signatures(await readAll())!==signatures(before))throw Error('Calendar changed during sync. Try again; your changes are safe.');
  if(!remote.sha||!sameEntries(entries,remote.entries)){
   const bytes=utf(canonical({app:'star-calendar',version:1,entries:sortedMap(entries)}));
   if(bytes.length>manifestLimit)throw Error('Calendar manifest exceeds the supported size. Use local backup to preserve your data.');
   show('Publishing shared calendar…');await putFile(root,bytes,remote.sha);
  }
  if(!sameEntries(local,entries)){
   await replaceAtomic(before,next);
   // Propagate confirmed synchronized deletions to Google. A deliberate
   // replacement of an unrelated local copy does not delete Google events.
   const known=new Map(base?.hashes||[]);
   for(const item of before)if(!entries.has(item.id)&&known.has(item.id)&&typeof queueGoogleDeletion==='function')queueGoogleDeletion(item);
   events=await readAll();render();checkReminders();queueWindowsSync();
  }
  const saved=remember(entries);autoReady=saved;show(saved?'Synced • '+entries.size+' records shared with GitHub.':'Synced, but browser could not save sync history. Automatic sync paused.');
 }catch(err){show((err.name==='AbortError'?'GitHub request timed out.':err.message||'Sync failed.')+' Local calendar remains saved.');if(manual)autoReady=false;}
 finally{busyState(false);if(typeof queueGoogleSync==='function')queueGoogleSync();}
}
window.calendarDeviceBusy=()=>running;
window.calendarDevicePause=()=>{autoReady=false;markPaused(true);show('Local backup restored; automatic sync paused. Review it and choose Upload This Device to share it.');};
window.calendarDeviceChanged=()=>{if(!running&&conn&&autoReady&&el('ds-auto').checked){clearTimeout(timer);timer=setTimeout(()=>sync(),2500);}};
el('ds-open').onclick=()=>{lastLabel();el('ds-dialog').showModal();};
el('ds-close').onclick=()=>el('ds-dialog').close();
try{el('ds-repo').value=localStorage.getItem(pref)||'';}catch{}
el('ds-connect').onclick=async()=>{
 const repo=el('ds-repo').value.trim().replace(/^https:\/\/github\.com\//i,'').replace(/\/$/,'');
 const token=el('ds-token').value.trim();
 if(!/^[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+$/.test(repo)||!token){show('Enter username/repository and your GitHub access token.');return;}
 if(!globalThis.crypto?.subtle){show('Use the deployed HTTPS website for secure synchronization.');return;}
 busyState(true);conn={repo,token,branch:null};el('ds-token').value='';show('Connecting to your private repository…');
 try{await verify();try{localStorage.setItem(pref,repo);}catch{}autoReady=!!baseline()&&!isPaused();buttons();lastLabel();show(autoReady?'Connected. Click Sync Now or leave automatic sync enabled.':'Connected. Click Sync Now to merge, or choose the correct device to upload first.');}
 catch(err){conn=null;autoReady=false;buttons();show(err.message||'Connection failed.');}finally{busyState(false);}
};
el('ds-disconnect').onclick=()=>{conn=null;autoReady=false;clearTimeout(timer);buttons();lastLabel();show('Disconnected. Local data remains saved.');};
el('ds-now').onclick=()=>sync('sync',true);
el('ds-upload').onclick=()=>sync('upload',true);
el('ds-download').onclick=()=>sync('download',true);
el('ds-auto').onchange=()=>{if(el('ds-auto').checked&&autoReady)sync();};
document.addEventListener('pointerdown',e=>{if(e.target.closest?.('.sticker'))gesture.add(e.pointerId);},true);
for(const name of ['pointercancel','pointerup'])window.addEventListener(name,e=>gesture.delete(e.pointerId),true);
window.addEventListener('blur',()=>gesture.clear());
window.addEventListener('online',()=>sync());window.addEventListener('focus',()=>sync());
document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync();});
setInterval(()=>{if(!document.hidden)sync();},30000);
const backup=()=>el('backup').click();
const restore=()=>{el('ds-dialog').close();el('sm-dialog').close();el('restore').click();};
el('ds-backup').onclick=el('sm-backup').onclick=backup;
el('ds-restore').onclick=el('sm-restore').onclick=restore;
const size=n=>n<1024?n+' bytes':n<1024**2?(n/1024).toFixed(1)+' KB':(n/1024**2).toFixed(2)+' MB';
async function storageManager(){
 try{const records=await readAll();el('sm-events').textContent=records.filter(e=>e.type!=='sticker').length;el('sm-stickers').textContent=records.filter(e=>e.type==='sticker').length;el('sm-images').textContent=records.reduce((n,e)=>n+(e.images?.length||0),0);el('sm-size').textContent=size(new Blob([JSON.stringify({version:1,events:records})]).size);
 const est=await navigator.storage?.estimate?.();el('sm-quota').textContent=est?'Browser site storage: '+size(est.usage||0)+' used / '+size(est.quota||0)+' estimated quota.':'Browser storage quota is unavailable.';
 const persisted=await navigator.storage?.persisted?.();el('sm-persistence').textContent=persisted?'Persistent storage enabled.':'Storage persistence is not guaranteed. Keep backups.';}catch(err){el('sm-quota').textContent='Unable to read storage usage.';}
}
el('sm-open').onclick=()=>{el('sm-dialog').showModal();storageManager();};
el('sm-close').onclick=()=>el('sm-dialog').close();el('sm-refresh').onclick=storageManager;
el('sm-protect').onclick=async()=>{try{const enabled=await navigator.storage?.persist?.();el('sm-persistence').textContent=enabled?'Persistent storage enabled.':'Browser did not grant persistent storage. Keep regular backups.';}catch{el('sm-persistence').textContent='Persistent storage unavailable in this browser.';}};
el('sm-sync').onclick=()=>{el('sm-dialog').close();el('ds-open').click();};
buttons();
})();
