'use strict';
// Google Identity Services browser OAuth. Access tokens are kept only in memory.
const GOOGLE_SCOPES='https://www.googleapis.com/auth/calendar.app.created https://www.googleapis.com/auth/calendar.calendarlist.readonly';
const GOOGLE_MARKER='Created by Star Calendar for dedicated event synchronization (v1).';
const G_PREF='star-calendar-google-client-v1',G_AUTO='star-calendar-google-auto-v1',G_DELETES='star-calendar-google-deletes-v1';
let googleAccessToken=null,googleExpiry=0,googleCalendar=null,googleSyncBusy=false,googleQueued=false,googleTimer=null,gisLoading=null;
let googleAuto=storageRead(G_AUTO,true)!==false;
const rejectedEvents=new Map();
const googleDefaultClient=window.STAR_GOOGLE_CLIENT_ID||'';
$('google-client-id').value=storageRead(G_PREF,googleDefaultClient)||googleDefaultClient;
$('google-auto').checked=googleAuto;
function gStatus(s){$('google-status').textContent=s;}
function gConnected(){return !!googleAccessToken&&Date.now()<googleExpiry;}
function gButtons(){
 $('google-sync-now').disabled=!gConnected()||googleSyncBusy;
 $('google-disconnect').hidden=!googleAccessToken;
 $('google-connect').disabled=googleSyncBusy;
 $('google-settings').textContent=gConnected()?'Google sync ✓':'Google sync';
}
function loadGoogleIdentity(){
 if(window.google?.accounts?.oauth2)return Promise.resolve();
 if(gisLoading)return gisLoading;
 gisLoading=new Promise((resolve,reject)=>{
  const element=document.createElement('script');element.src='https://accounts.google.com/gsi/client';element.async=true;
  element.onload=()=>resolve();element.onerror=()=>{element.remove();gisLoading=null;reject(new Error('Could not load Google sign-in. Check your internet connection.'));};document.head.append(element);
 });
 return gisLoading;
}
$('google-settings').onclick=()=>{
 $('google-dialog').showModal();gButtons();
 if(!window.google?.accounts?.oauth2){$('google-connect').disabled=true;loadGoogleIdentity().then(()=>gButtons()).catch(e=>{gStatus(e.message);$('google-connect').disabled=false;});}
};
$('google-close').onclick=()=>$('google-dialog').close();
$('google-auto').onchange=e=>{googleAuto=e.target.checked;storageWrite(G_AUTO,googleAuto);if(googleAuto)queueGoogleSync();};
$('google-open-calendar').onclick=()=>window.open('https://calendar.google.com/calendar/','_blank','noopener,noreferrer');
$('google-connect').onclick=()=>{
 const clientId=$('google-client-id').value.trim();
 if(!/^[a-zA-Z0-9_.-]+\.apps\.googleusercontent\.com$/.test(clientId)){gStatus('Enter your Google OAuth web client ID first.');return;}
 if(location.protocol!=='https:'&&location.hostname!=='localhost'&&location.hostname!=='127.0.0.1'){gStatus('Open the deployed HTTPS website first. Google sign-in does not work from a local file.');return;}
 if(!window.google?.accounts?.oauth2){gStatus('Loading Google sign-in. Click Connect again when ready.');loadGoogleIdentity().catch(e=>gStatus(e.message));return;}
 storageWrite(G_PREF,clientId);
 try{
  const tokenClient=google.accounts.oauth2.initTokenClient({client_id:clientId,scope:GOOGLE_SCOPES,include_granted_scopes:false,
   callback:async res=>{
    if(res.error){gStatus('Google authorization failed: '+(res.error_description||res.error));return;}
    if(!google.accounts.oauth2.hasGrantedAllScopes(res,...GOOGLE_SCOPES.split(' '))){gStatus('Allow both requested Calendar permissions to sync.');return;}
    googleAccessToken=res.access_token;googleExpiry=Date.now()+Math.max(0,Number(res.expires_in)-60)*1000;googleCalendar=null;gButtons();
    gStatus('Connected. Finding your Star Calendar…');
    await syncGoogleCalendar(true);
   },error_callback:e=>gStatus('Google sign-in was not completed: '+e.type)});
  tokenClient.requestAccessToken({prompt:'select_account'});
 }catch(err){gStatus('Could not open Google authorization: '+err.message);}
};
$('google-disconnect').onclick=()=>{
 if(googleSyncBusy){gStatus('Wait for the current sync to finish.');return;}
 googleAccessToken=null;googleExpiry=0;googleCalendar=null;gButtons();gStatus('Disconnected. Events already synced to Google remain there.');
};
$('google-sync-now').onclick=()=>syncGoogleCalendar(true);
async function gApi(path,method='GET',body,etag){
 if(!gConnected())throw new Error('Google authorization expired. Connect again to sync.');
 const headers={Authorization:'Bearer '+googleAccessToken};
 if(body!==undefined)headers['Content-Type']='application/json';
 if(etag)headers['If-Match']=etag;
 const response=await fetch('https://www.googleapis.com/calendar/v3'+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
 if(response.status===401){googleExpiry=0;gButtons();throw new Error('Google authorization expired. Connect again.');}
 if(!response.ok){
  let detail='',reason='';
  try{const error=(await response.json()).error;detail=error?.message||'';reason=(error?.errors||[]).map(x=>[x.reason,x.location,x.message].filter(Boolean).join(' · ')).filter(Boolean).join('; ');if(reason===detail)reason='';}catch{}
  const label=path.includes('/calendarList')?'List calendars':path.includes('/events')?(method==='POST'?'Create event':method==='PATCH'?'Update event':method==='DELETE'?'Delete event':path.includes('?')?'List events':'Read event'):'Create calendar';
  const err=new Error(label+' (Google '+response.status+'): '+(detail||response.statusText||'Request rejected')+(reason?' ['+reason+']':''));
  err.code=response.status;throw err;
 }
 return response.status===204?null:response.json();
}
async function gList(path,params={}){
 const all=[];let next;
 do{const q=new URLSearchParams({...params,...(next?{pageToken:next}:{})});const data=await gApi(path+'?'+q.toString());all.push(...(data.items||[]));next=data.nextPageToken;}while(next);
 return all;
}
async function ensureGoogleCalendar(){
 if(googleCalendar)return googleCalendar;
 const list=await gList('/users/me/calendarList',{maxResults:'250',showHidden:'true'});
 const matches=list.filter(c=>c.description===GOOGLE_MARKER&&c.accessRole==='owner');
 if(matches.length>1)throw new Error('More than one Star Calendar was found. Rename or remove duplicate dedicated calendars in Google Calendar before syncing.');
 if(matches.length===1){googleCalendar=matches[0];return googleCalendar;}
 if(!confirm('Create a dedicated Google calendar named Star Calendar and sync your local text events and reminders to it? Photos and stickers remain on this device.'))throw new Error('Calendar creation canceled.');
 googleCalendar=await gApi('/calendars','POST',{summary:'Star Calendar',description:GOOGLE_MARKER,timeZone:Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC'});
 return googleCalendar;
}
const syncableLocal=e=>e.type!=='sticker'&&!e.googleConflict&&!!(e.title||e.notes);
function localFingerprint(e){return JSON.stringify([e.date,e.time||'',e.title||'',e.notes||'',e.color||'violet',Number.isInteger(e.reminderMinutes)?e.reminderMinutes:null,eDuration(e)]);}
function previousGoogleFingerprint(e){
 // The original version saved six fields. Add its old, synced duration
 // when comparing it with the new seven-field fingerprint.
 try{const base=JSON.parse(e.googleBase);if(Array.isArray(base)&&base.length===6){base.push(base[1]?(Number.isFinite(e.googleDuration)&&e.googleDuration>0?Math.round(e.googleDuration):60):null);return JSON.stringify(base);}}catch{}
 return e.googleBase;
}
function googlePath(cal,id=''){return '/calendars/'+encodeURIComponent(cal.id)+'/events'+(id?'/'+encodeURIComponent(id):'');}
async function stableGoogleId(localId){
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(localId));
 return 'star'+Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('');
}
function nextDate(date,days=1){const d=parseDate(date);d.setDate(d.getDate()+days);return key(d);}
function localToGoogle(e){
 const allDay=!e.time;const start=allDay?{date:e.date}:{dateTime:new Date(eventStart(e)).toISOString()};
 const chosenDuration=eDuration(e);
 const duration=chosenDuration??1;
 const end=allDay?{date:nextDate(e.date)}:{dateTime:new Date(eventStart(e)+duration*60000).toISOString()};
 return {summary:e.title||'Calendar event',description:e.notes||'',start,end,reminders:{useDefault:false,overrides:Number.isInteger(e.reminderMinutes)?[{method:'popup',minutes:e.reminderMinutes}]:[]},
  extendedProperties:{private:{starId:e.id,starColor:e.color||'violet',starBlankTitle:e.title?'0':'1',starNoEnd:!allDay&&chosenDuration===null?'1':'0'}}};
}
async function writeGoogleEvent(cal,e,remote=null,id=null){
 const body=localToGoogle(e);
 if(id)body.id=id;
 const path=googlePath(cal,remote?.id||'');
 const method=remote?'PATCH':'POST';
 // The optional endTimeUnspecified flag can be rejected by Google.
 // Use valid explicit start/end timestamps plus our private no-end marker.
 // If an older remote event carries the flag, attempt to clear it only
 // when the user chooses a real duration.
 if(remote?.endTimeUnspecified===true&&eDuration(e)!==null){
  try{return await gApi(path,method,{...body,endTimeUnspecified:false},remote.etag);}
  catch(err){if(err.code!==400)throw err;}
 }
 return gApi(path,method,body,remote?.etag);
}
function rejectedKey(cal,e){return JSON.stringify([cal.id,e.id,localFingerprint(e),e.googleEtag||'']);}
function trackRejected(errors,cal,e,err){
 const message=(e.title||'Untitled event')+' — '+err.message;
 rejectedEvents.set(rejectedKey(cal,e),message);errors.push(message);
}

function remoteSupported(g){
 if(g.status==='cancelled'||g.recurrence||g.recurringEventId||g.eventType&&g.eventType!=='default')return false;
 if(g.start?.date)return !!g.end?.date&&g.end.date===nextDate(g.start.date);
 return !!g.start?.dateTime&&!!g.end?.dateTime&&Number.isFinite(new Date(g.start.dateTime).getTime())&&Number.isFinite(new Date(g.end.dateTime).getTime());
}
function googleToLocal(g,cal,existing){
 const p=g.extendedProperties?.private||{};
 const day=g.start.date||key(new Date(g.start.dateTime));
 const dt=g.start.dateTime?new Date(g.start.dateTime):null;
 const time=dt?pad(dt.getHours())+':'+pad(dt.getMinutes()):'';
 const overrides=g.reminders?.useDefault?(cal.defaultReminders||[]):(g.reminders?.overrides||[]);
 const reminder=overrides.find(r=>r.method==='popup'&&Number.isInteger(r.minutes)&&r.minutes>=0&&r.minutes<=10080);
 const actualDuration=dt?Math.max(1,Math.round((new Date(g.end.dateTime)-dt)/60000)):null;
 const durationMinutes=dt&&(g.endTimeUnspecified===true||(p.starNoEnd==='1'&&actualDuration===1))?null:actualDuration;
 const e={...existing,id:existing?.id||p.starId||'google-'+g.id,date:day,time,title:p.starBlankTitle==='1'&&g.summary==='Calendar event'?'':g.summary||'',notes:g.description||'',images:existing?.images||[],color:Object.hasOwn(palette,p.starColor)?p.starColor:(existing?.color||'violet'),
  reminderMinutes:time&&reminder?reminder.minutes:null,googleCalendarId:cal.id,googleEventId:g.id,googleEtag:g.etag||'',durationMinutes,googleDuration:actualDuration,googleConflict:false};
 e.googleBase=localFingerprint(e);return e;
}
function linkGoogle(e,g,cal){return {...e,googleCalendarId:cal.id,googleEventId:g.id,googleEtag:g.etag||'',googleBase:localFingerprint(e),durationMinutes:eDuration(e),googleDuration:eDuration(e)??1,googleConflict:false};}
function getTombstones(){const t=storageRead(G_DELETES,[]);return Array.isArray(t)?t:[];}
function saveTombstones(list){localStorage.setItem(G_DELETES,JSON.stringify(list));}
function queueGoogleDeletion(e){
 if(!e?.googleEventId||!e.googleCalendarId)return;
 const list=getTombstones();
 if(!list.some(x=>x.calendar===e.googleCalendarId&&x.remote===e.googleEventId))list.push({calendar:e.googleCalendarId,remote:e.googleEventId,local:e.id,etag:e.googleEtag||''});
 saveTombstones(list);
}
async function putGoogleEvent(e){await write(store=>store.put(e));}
function conflictCopy(e){const c={...e,id:uniqueID(),googleConflict:true};for(const k of ['googleCalendarId','googleEventId','googleEtag','googleBase','googleDuration'])delete c[k];return c;}
async function preserveConflict(e,remote,cal){
 const copy=conflictCopy(e);await write(store=>{store.put(copy);if(remote&&remoteSupported(remote))store.put(googleToLocal(remote,cal,e));else store.delete(e.id);});
}
async function syncGoogleCalendar(manual=false){
 if(!ready||googleSyncBusy||$('event-dialog').open){if(manual)gStatus('Calendar is busy. Close the event editor and try again.');return;}
 if(!gConnected()){gButtons();if(manual)gStatus('Connect your Google account first.');return;}
 googleSyncBusy=true;gButtons();gStatus('Syncing with Google Calendar…');let conflicts=0,skipped=0,uploaded=0,downloaded=0;const errors=[];if(manual)rejectedEvents.clear();
 try{
  const cal=await ensureGoogleCalendar();
  let locals=await readAll();
  const consentKey='star-calendar-google-consent:'+cal.id;
  if(!storageRead(consentKey,false)){
   const count=locals.filter(e=>syncableLocal(e)&&!e.googleCalendarId).length;
   if(count&&!confirm('Sync '+count+' local text event(s) from this device to the dedicated Star Calendar in Google? Photos and stickers remain on this device.'))throw new Error('Sync canceled.');
   storageWrite(consentKey,true);
  }
  const remoteList=await gList(googlePath(cal),{maxResults:'2500',showDeleted:'false',singleEvents:'false'});
  const remoteMap=new Map(remoteList.filter(g=>g.status!=='cancelled').map(g=>[g.id,g]));
  const consumed=new Set();
  // Deletions are persisted before a local delete, so offline deletions sync later.
  let tombstones=getTombstones();
  for(const t of tombstones.filter(t=>t.calendar===cal.id)){
   if(locals.some(e=>e.id===t.local)){tombstones=tombstones.filter(x=>x!==t);saveTombstones(tombstones);continue;}
   const r=remoteMap.get(t.remote);
   if(r&&t.etag&&r.etag!==t.etag){conflicts++;tombstones=tombstones.filter(x=>x!==t);saveTombstones(tombstones);continue;} // remote edited after local delete: retain remote
   if(r){try{await gApi(googlePath(cal,t.remote),'DELETE',undefined,r.etag);}catch(err){if(err.code!==404&&err.code!==410)throw err;}remoteMap.delete(t.remote);}
   tombstones=tombstones.filter(x=>x!==t);saveTombstones(tombstones);
  }
  const byStarId=new Map([...remoteMap.values()].filter(g=>g.extendedProperties?.private?.starId).map(g=>[g.extendedProperties.private.starId,g]));
  for(const e of locals){
   if(e.type==='sticker'||e.googleConflict)continue;
   if(e.googleCalendarId&&e.googleCalendarId!==cal.id){skipped++;continue;} // never move other accounts' linked events into this account
   if(e.googleEventId){
    const r=remoteMap.get(e.googleEventId);
    const baseline=previousGoogleFingerprint(e);
    const dirty=localFingerprint(e)!==baseline;
    if(!r){if(dirty){await preserveConflict(e,null,cal);conflicts++;}else await write(store=>store.delete(e.id));continue;}
    consumed.add(r.id);
    if(!remoteSupported(r)){skipped++;continue;}
    const changed=(r.etag||'')!==e.googleEtag||localFingerprint(googleToLocal(r,cal,e))!==baseline;
    if(dirty&&changed){await preserveConflict(e,r,cal);conflicts++;}
    else if(dirty){
     const rejected=rejectedEvents.get(rejectedKey(cal,e));if(rejected){errors.push(rejected);continue;}
     try{const updated=await writeGoogleEvent(cal,e,r);await putGoogleEvent(linkGoogle(e,updated,cal));uploaded++;}
     catch(err){if(err.code===412){conflicts++;continue;}if(err.code===400||err instanceof RangeError){trackRejected(errors,cal,e,err);continue;}throw err;}
    }else if(changed){await putGoogleEvent(googleToLocal(r,cal,e));downloaded++;}
    continue;
   }
   if(!syncableLocal(e))continue;
   const known=byStarId.get(e.id);
   if(known){
    consumed.add(known.id);
    if(!remoteSupported(known)){skipped++;continue;}
    const imported=googleToLocal(known,cal,e);
    if(localFingerprint(imported)!==localFingerprint(e)){await preserveConflict(e,known,cal);conflicts++;}
    else await putGoogleEvent(imported);
    continue;
   }
   const rejected=rejectedEvents.get(rejectedKey(cal,e));if(rejected){errors.push(rejected);continue;}
   const id=await stableGoogleId(e.id);
   let result;
   try{result=await writeGoogleEvent(cal,e,null,id);}
   catch(err){if(err.code===400||err instanceof RangeError){trackRejected(errors,cal,e,err);continue;}if(err.code!==409)throw err;result=await gApi(googlePath(cal,id));if(result.extendedProperties?.private?.starId!==e.id||!remoteSupported(result))throw new Error('Google event ID conflict; this event was not overwritten.');const imported=googleToLocal(result,cal,e);if(localFingerprint(imported)!==localFingerprint(e)){await preserveConflict(e,result,cal);conflicts++;consumed.add(result.id);continue;}}
   await putGoogleEvent(linkGoogle(e,result,cal));consumed.add(result.id);uploaded++;
  }
  locals=await readAll();const localIds=new Set(locals.map(e=>e.id));
  for(const r of remoteMap.values()){
   if(consumed.has(r.id))continue;
   if(!remoteSupported(r)){skipped++;continue;}
   const e=googleToLocal(r,cal,null);
   if(localIds.has(e.id))e.id='google-'+cal.id+'-'+r.id;
   if(localIds.has(e.id)){skipped++;continue;}
   await putGoogleEvent(e);localIds.add(e.id);downloaded++;
  }
  events=await readAll();render();checkReminders();if(typeof queueWindowsSync==='function')queueWindowsSync();
  gStatus((errors.length?'Partial sync at ':'Synced at ')+new Date().toLocaleTimeString()+'. '+uploaded+' sent, '+downloaded+' received.'+(errors.length?' '+errors.length+' event(s) not synced; local data retained. '+errors.slice(0,3).join(' | '):'')+(conflicts?' '+conflicts+' conflict(s); Google version retained and conflicting edits saved as local copies when applicable.':'')+(skipped?' '+skipped+' unsupported or other-account event(s) skipped.':''));
 }catch(err){gStatus(err.message||'Google sync failed. Local events are retained.');try{events=await readAll();render();}catch{}}
 finally{googleSyncBusy=false;gButtons();if(googleQueued){googleQueued=false;queueGoogleSync();}}
}
function queueGoogleSync(){
 if(!googleAuto||!gConnected())return;
 if(googleSyncBusy){googleQueued=true;return;}
 clearTimeout(googleTimer);googleTimer=setTimeout(()=>syncGoogleCalendar(),900);
}
setInterval(()=>{if(googleAccessToken&&!gConnected()){gButtons();gStatus('Google authorization expired. Connect again to sync.');}else if(gConnected()&&googleAuto)queueGoogleSync();},60000);
window.addEventListener('focus',queueGoogleSync);window.addEventListener('online',queueGoogleSync);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)queueGoogleSync();});
gButtons();
