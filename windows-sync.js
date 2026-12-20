'use strict';
// Only reminder data is written to the user's chosen local file.
// No server, background browser task, or unrestricted filesystem access.
let windowsFileHandle=null, windowsHandleDB=null, windowsSyncChain=Promise.resolve(), windowsSyncRevision=0;
const windowsFilename='Star-Calendar-Windows-Reminders.json';
const windowsDesktopKey='star-calendar-windows-desktop';
function makeWindowsSchedule(list=events){
 const items=list.filter(reminderEligible).map(e=>{
  const startMs=reminderDeadline(e),dueMs=reminderDue(e);
  return {id:reminderKey(e),title:(e.title||'Calendar event').slice(0,150),startMs,dueMs,allDay:!e.time};
 });
 return {format:'star-calendar-windows-reminders',version:1,generatedAt:new Date().toISOString(),events:items};
}
function windowSyncStatus(text){$('windows-sync-status').textContent=text;}
function windowsButtons(){
 $('windows-sync-now').hidden=!windowsFileHandle;
 $('windows-disconnect').hidden=!windowsFileHandle;
 $('windows-connect').textContent=windowsFileHandle?'Change connected file':'Connect Windows reminder file';
 $('windows-handles-desktop').checked=storageRead(windowsDesktopKey,false)===true;
}
function openWindowsHandleDB(){return new Promise((resolve,reject)=>{
 const req=indexedDB.open('star-calendar-windows-file',1);
 req.onupgradeneeded=()=>req.result.createObjectStore('settings');
 req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
});}
function readHandle(){return new Promise((resolve,reject)=>{
 const r=windowsHandleDB.transaction('settings','readonly').objectStore('settings').get('handle');
 r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
});}
function storeHandle(handle){return new Promise((resolve,reject)=>{
 if(!windowsHandleDB){resolve();return;}
 const tx=windowsHandleDB.transaction('settings','readwrite'),store=tx.objectStore('settings');
 if(handle)store.put(handle,'handle');else store.delete('handle');
 tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
});}
async function syncWindowsFile(promptPermission=false){
 if(!windowsFileHandle||!ready)return false;
 const handle=windowsFileHandle;
 try{
  let permission=await handle.queryPermission({mode:'readwrite'});
  if(permission!=='granted'&&promptPermission)permission=await handle.requestPermission({mode:'readwrite'});
  if(permission!=='granted'){windowSyncStatus('File permission needed. Click Sync now and allow saving, or download the schedule manually.');return false;}
  if(handle!==windowsFileHandle)return false;
  const payload=makeWindowsSchedule();
  const writable=await handle.createWritable();
  try{await writable.write(JSON.stringify(payload,null,2));await writable.close();}
  catch(err){try{await writable.abort();}catch{}throw err;}
  windowSyncStatus('Synced '+payload.events.length+' reminder(s) to '+handle.name+' at '+new Date().toLocaleTimeString()+'. Keep the Windows companion running.');
  return true;
 }catch(err){windowSyncStatus('Automatic sync failed. Click Sync now or download a new schedule.');return false;}
}
function queueWindowsSync(){
 if(!windowsFileHandle){windowSyncStatus('Schedule changed. Download a new Windows schedule or connect a file for automatic sync.');return;}
 // Serial writes prevent older snapshots from overwriting newer ones.
 const rev=++windowsSyncRevision;
 windowsSyncChain=windowsSyncChain.catch(()=>{}).then(()=>rev===windowsSyncRevision?syncWindowsFile():false);
}
$('windows-connect').onclick=async()=>{
 if(!ready){windowSyncStatus('Calendar is still loading. Try again in a moment.');return;}
 if(typeof window.showSaveFilePicker!=='function'){windowSyncStatus('This browser does not support connecting a writable file. Use Download Windows reminder schedule instead.');return;}
 try{
  const handle=await window.showSaveFilePicker({suggestedName:windowsFilename,startIn:'downloads',types:[{description:'Star Calendar reminder schedule',accept:{'application/json':['.json']}}]});
  await windowsSyncChain.catch(()=>{});
  windowsFileHandle=handle;windowsButtons();
  const synced=await syncWindowsFile(true);
  try{await storeHandle(handle);}catch{if(synced)windowSyncStatus('Schedule synced, but the connection could not be saved. Reconnect next time.');}
 }catch(err){if(err.name!=='AbortError')windowSyncStatus('Unable to connect the file. Use the download button instead.');}
};
$('windows-sync-now').onclick=async()=>{
 // Ask for permission during the user's button press, not a background timer.
 try{
  if(windowsFileHandle&&await windowsFileHandle.queryPermission({mode:'readwrite'})!=='granted'){
   if(await windowsFileHandle.requestPermission({mode:'readwrite'})!=='granted'){windowSyncStatus('Permission not granted. Download a schedule instead.');return;}
  }
  await windowsSyncChain.catch(()=>{});await syncWindowsFile();
 }catch{windowSyncStatus('Could not sync. Download a new schedule instead.');}
};
$('windows-disconnect').onclick=async()=>{
 await windowsSyncChain.catch(()=>{});windowsFileHandle=null;
 try{await storeHandle(null);}catch{}
 windowsButtons();windowSyncStatus('Disconnected. The companion retains the last schedule. Import updated schedules manually or exit the companion.');
};
$('windows-export').onclick=()=>{
 if(!ready)return;
 const data=makeWindowsSchedule(),blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'});
 const url=URL.createObjectURL(blob),a=element('a');a.href=url;a.download=windowsFilename;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 windowSyncStatus('Downloaded '+data.events.length+' reminder(s). In the Windows companion, choose Watch/import schedule and select the newest downloaded file.');
};
$('windows-handles-desktop').onchange=e=>{storageWrite(windowsDesktopKey,e.target.checked);};
windowsButtons();
(async()=>{
 try{windowsHandleDB=await openWindowsHandleDB();windowsFileHandle=await readHandle()||null;windowsButtons();
  if(windowsFileHandle){windowSyncStatus('Connected to '+windowsFileHandle.name+'. Checking file permission…');const wait=setInterval(()=>{if(ready){clearInterval(wait);queueWindowsSync();}},300);setTimeout(()=>clearInterval(wait),15000);}
 }catch{/* Manual export is always available. */}
})();
