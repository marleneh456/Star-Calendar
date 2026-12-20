'use strict';
const $ = id => document.getElementById(id);
const months = Array.from({length:12},(_,i)=>new Date(2026,i,1).toLocaleString('en-US',{month:'long'}));
const palette={violet:['#e8dfff','#7956bf'],blue:['#dceeff','#3986c5'],pink:['#fbe0ee','#c95a8b'],green:['#dff4e7','#439364'],amber:['#fff0cc','#bf8724'],gray:['#e7e7ee','#77788e']};
const eventCategories=Object.freeze({personal:'Personal event',schedule:'Schedule',birthday:'Birthday',appointment:'Appointment',meeting:'Meeting',task:'Task',other:'Other event'});
function eventCategory(e){return Object.hasOwn(eventCategories,e?.category)?e.category:'personal';}
function formatEventTime(e){
 if(!e.time)return 'All day';
 const start=eventStart(e),duration=eDuration(e);
 if(!Number.isFinite(start))return e.time;
 const first=displayTiming(e.date,start);
 return duration===null?first:first+' – '+displayTiming(e.date,start+duration*60000);
}
const today = new Date();
let displayed = new Date(today.getFullYear(),today.getMonth(),1);
let events=[], db, editing=null, photos=[], busy=false, ready=false;
let stickerMode=false, stickerDate=null, selectedSticker=null, stickerSaving=false, stickerGestureActive=false, stickerClickGuard=null;
let itemSelectMode=false, selectedItemIds=new Set(), clipboardItems=[], pasteTarget=null, pasteArmed=false, pasteSaving=false;
let clipboardNotice='';
const calendarClipboardType='application/x-star-calendar-items+json';
const pad = (n,l=2)=>String(n).padStart(l,'0');
const key = d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
const parseDate = s=>{const [y,m,d]=s.split('-').map(Number);return new Date(y,m-1,d);};
const dateText = s=>parseDate(s).toLocaleDateString('en-US',{weekday:'long',month:'long',day:'numeric',year:'numeric'});
const dayOfYear=d=>Math.floor((Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())-Date.UTC(d.getFullYear(),0,1))/86400000)+1;
// Sunday-based weeks: week 1 is the week containing January 1.
function sundayWeek(d){
 const u=new Date(Date.UTC(d.getFullYear(),d.getMonth(),d.getDate()));
 u.setUTCDate(u.getUTCDate()-u.getUTCDay());
 const end=new Date(u);end.setUTCDate(end.getUTCDate()+6);
 const first=new Date(Date.UTC(end.getUTCFullYear(),0,1));
 first.setUTCDate(first.getUTCDate()-first.getUTCDay());
 return 1+Math.round((u-first)/604800000);
}
function status(s){$('status').textContent=s;}
function element(tag,cls,txt){const e=document.createElement(tag);if(cls)e.className=cls;if(txt!==undefined)e.textContent=txt;return e;}
function addYear(y){if(![...$('year').options].some(o=>Number(o.value)===y)){$('year').add(new Option(y,y));const options=[...$('year').options].sort((a,b)=>Number(a.value)-Number(b.value));$('year').replaceChildren(...options);}}
months.forEach((m,i)=>$('month').add(new Option(m,i)));
for(let y=2000;y<=2100;y++)addYear(y);
function navigate(y,m){const next=new Date(y,m,1);if(next.getTime()!==displayed.getTime())pasteTarget=null;displayed=next;render();}
function eventCard(e){
 const box=element('div','event-box');
 const card=element('button','event');card.type='button';card.dataset.eventId=e.id;
 const p=palette[e.color]||palette.violet;
 for(const el of [box,card]){el.style.setProperty('--event-bg',p[0]);el.style.setProperty('--event-accent',p[1]);}
 const label=e.title||e.notes.slice(0,40)||'image event';
 const actions=element('div','event-card-actions');
 const select=element('button','event-select','Select');select.type='button';select.title='Select event for copy and paste';select.setAttribute('aria-label','Select '+label+' for copy and paste');select.setAttribute('aria-pressed','false');
 const remove=element('button','event-remove','×');remove.type='button';remove.title='Delete event';remove.setAttribute('aria-label','Delete '+label);
 select.addEventListener('click',ev=>{ev.preventDefault();ev.stopPropagation();selectEventForClipboard(e.id);});
 remove.addEventListener('click',ev=>{ev.preventDefault();ev.stopPropagation();deleteEventRecord(e.id);});
 actions.append(select,remove);
 card.append(element('span','event-category',eventCategories[eventCategory(e)]),element('span','event-time',formatEventTime(e)));
 if(Number.isInteger(e.reminderMinutes)&&e.time)card.append(element('span','event-reminder-badge','🔔 '+(e.reminderMinutes===0?'At start':e.reminderMinutes+' min before')));
 if(!e.time&&allDayReminder(e))card.append(element('span','event-reminder-badge',allDayReminder(e).mode==='custom'?'🔔 '+displayTiming(e.date,allDayDue(e)):'🔔 Google Calendar notification'));
 if(e.googleConflict)card.append(element('span','event-reminder-badge','Local conflict copy · not synced'));
 if(e.googleEventId)card.append(element('span','event-reminder-badge','Google Calendar'));
 if(e.title)card.append(element('span','event-title',e.title));
 if(e.notes)card.append(element('span','event-notes',e.notes));
 if(e.images.length){const images=element('div','event-images');e.images.forEach((src,i)=>{const img=element('img');img.src=src;img.alt='Event image '+(i+1);images.append(img);});card.append(images);}
 card.setAttribute('aria-label','Edit '+label);
 card.addEventListener('click',ev=>{ev.stopPropagation();openEditor(e.date,e);});
 box.append(actions,card);return box;
}
function render(){
 const y=displayed.getFullYear(), m=displayed.getMonth();addYear(y);$('year').value=y;$('month').value=m;$('month-title').textContent=months[m];$('year-title').textContent=y;
 const grid=$('calendar-grid');grid.replaceChildren();['WK','SUN','MON','TUE','WED','THU','FRI','SAT'].forEach((s,i)=>grid.append(element('div','weekday'+(i===1||i===7?' weekend':''),s)));
 const start=new Date(y,m,1);start.setDate(1-start.getDay());const last=new Date(y,m+1,0);const weeks=Math.ceil((new Date(y,m,1).getDay()+last.getDate())/7);
 const byDate=new Map();for(const e of events){if(e.type==='sticker')continue;if(!byDate.has(e.date))byDate.set(e.date,[]);byDate.get(e.date).push(e);}
 for(let w=0;w<weeks;w++){
 const sunday=new Date(start);sunday.setDate(start.getDate()+w*7);grid.append(element('div','week-number',pad(sundayWeek(sunday))));
 for(let i=0;i<7;i++){
  const d=new Date(sunday);d.setDate(sunday.getDate()+i);const s=key(d);
  const cell=element('div','day'+(i===0||i===6?' weekend':'')+(d.getMonth()!==m?' outside':'')+(s===key(today)?' today':''));
  cell.dataset.date=s;const top=element('div','date-top');top.append(element('span','day-number',d.getDate()));
  top.append(element('span','day-year','Day '+pad(dayOfYear(d),3)+(d.getMonth()!==m?' '+months[d.getMonth()].slice(0,3).toUpperCase():'')));
  const add=element('button','day-add','+');add.type='button';add.setAttribute('aria-label','Add event on '+dateText(s));add.title='Add event on '+dateText(s);add.addEventListener('click',ev=>{ev.preventDefault();ev.stopPropagation();openNewEvent(s);});top.append(add);cell.append(top);
  const list=element('div','event-list');(byDate.get(s)||[]).sort((a,b)=>a.time.localeCompare(b.time)||a.title.localeCompare(b.title)).forEach(e=>list.append(eventCard(e)));cell.append(list);const stickerLayer=element('div','sticker-layer');cell.append(stickerLayer);for(const item of events.filter(e=>e.type==='sticker'&&e.date===s))stickerLayer.append(stickerCard(item));
  cell.addEventListener('click',()=>{clearStickerSelection();openEditor(s);});
  cell.addEventListener('dragover',ev=>{if(Array.from(ev.dataTransfer.types).includes('Files')){ev.preventDefault();cell.classList.add('drop-target');ev.dataTransfer.dropEffect='copy';}});cell.addEventListener('dragleave',()=>cell.classList.remove('drop-target'));cell.addEventListener('drop',ev=>{ev.preventDefault();cell.classList.remove('drop-target');addStickers(s,[...ev.dataTransfer.files]);});grid.append(cell);
 }
 }
 refreshCalendarClipboard();
 $('month-count').textContent=events.filter(e=>e.type!=='sticker'&&e.date.startsWith(y+'-'+pad(m+1))).length+' events · '+events.filter(e=>e.type==='sticker'&&e.date.startsWith(y+'-'+pad(m+1))).length+' stickers';
}
function openDB(){return new Promise((resolve,reject)=>{const request=indexedDB.open('star-calendar-v1',1);request.onupgradeneeded=()=>request.result.createObjectStore('events',{keyPath:'id'});request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});}
function readAll(){return new Promise((resolve,reject)=>{const r=db.transaction('events','readonly').objectStore('events').getAll();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
function write(action){return new Promise((resolve,reject)=>{const tx=db.transaction('events','readwrite');tx.oncomplete=()=>{resolve();if(typeof window.calendarDeviceChanged==='function')window.calendarDeviceChanged();};tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||new Error('Save interrupted'));try{action(tx.objectStore('events'));}catch(e){tx.abort();reject(e);}});}
function refreshPhotos(){const container=$('image-previews');container.replaceChildren();photos.forEach((src,i)=>{const wrap=element('div','preview');const img=element('img');img.src=src;img.alt='Image '+(i+1);const remove=element('button','','×');remove.type='button';remove.setAttribute('aria-label','Remove image '+(i+1));remove.addEventListener('click',()=>{photos.splice(i,1);refreshPhotos();});wrap.append(img,remove);container.append(wrap);});}
function openEditor(s,e=null){if(typeof googleSyncBusy!=='undefined'&&googleSyncBusy){status('Google Calendar sync is in progress. Try again in a moment.');return;}if(!ready){status('Calendar storage is unavailable or still loading.');return;}editing=e;photos=e?[...e.images]:[];$('event-form').reset();$('dialog-title').textContent=e?'Edit event':'Add event';$('event-date').value=s;$('date-label').textContent=dateText(s);$('event-title').value=e?.title||'';$('event-category').value=eventCategory(e);$('event-time').value=e?.time||'';$('event-notes').value=e?.notes||'';$('event-color').value=e?.color||'violet';populateReminderFields(e);$('delete').hidden=!e;$('form-message').textContent='';refreshPhotos();$('event-form-body').scrollTop=0;$('event-dialog').showModal();$('close').focus({preventScroll:true});}
// Add Event never changes the current selection or copied items.
function openNewEvent(date){
 if(busy||pasteSaving||stickerSaving||stickerGestureActive){status('Please wait for the current edit to finish.');return;}
 openEditor(date);
}
function closeEditor(){if(!busy&&$('event-dialog').open)$('event-dialog').close();}
$('close').onclick=closeEditor;$('cancel').onclick=closeEditor;$('event-dialog').addEventListener('cancel',e=>{e.preventDefault();closeEditor();});$('event-date').onchange=()=>{$('date-label').textContent=$('event-date').value?dateText($('event-date').value):'';};
function lock(v){busy=v;['save','delete','close','cancel','image-input'].forEach(id=>$(id).disabled=v);}
function convertImage(file){return new Promise((resolve,reject)=>{if(!file.type.startsWith('image/'))return reject(new Error('Choose an image file.'));const reader=new FileReader();reader.onerror=reject;reader.onload=()=>{const img=new Image();img.onerror=()=>reject(new Error('This image format could not be opened. Try PNG, JPG or WebP.'));img.onload=()=>{const scale=Math.min(1,1200/Math.max(img.width,img.height));const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(img.width*scale));canvas.height=Math.max(1,Math.round(img.height*scale));canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);resolve(canvas.toDataURL('image/webp',.88));};img.src=reader.result;};reader.readAsDataURL(file);});}
$('image-input').onchange=async e=>{const files=[...e.target.files];e.target.value='';lock(true);$('form-message').textContent='Preparing images…';try{for(const f of files)photos.push(await convertImage(f));$('form-message').textContent='';}catch(err){$('form-message').textContent=err.message||'Could not load an image.';}finally{refreshPhotos();lock(false);}};
$('event-form').onsubmit=async e=>{e.preventDefault();if(busy)return;const title=$('event-title').value.trim(),notes=$('event-notes').value.trim(),date=$('event-date').value;if(!title&&!notes&&!photos.length){$('form-message').textContent='Add a title, notes, or at least one image.';return;}const reminderMinutes=readReminderField();if(reminderMinutes===false){$('form-message').textContent='Enter a valid reminder time (0–10080 minutes before).';return;}const durationMinutes=readDurationField();if(durationMinutes===false){$('form-message').textContent='Enter a valid event duration (1–10080 minutes).';return;}const allDayNotice=readAllDayField();if(allDayNotice===false){$('form-message').textContent='Choose a valid all-day notification time.';return;}const item={...editing,googleConflict:false,allDayReminder:allDayNotice,category:eventCategory({category:$('event-category').value}),reminderMinutes,durationMinutes,id:editing?.id||globalThis.crypto?.randomUUID?.()||Date.now()+'-'+Math.random(),date,title,notes,time:formAllDay()?'':$('event-time').value.slice(0,5),color:$('event-color').value,images:[...photos]};lock(true);try{await write(store=>store.put(item));events=await readAll();const d=parseDate(date);navigate(d.getFullYear(),d.getMonth());lock(false);closeEditor();status('Event saved on this device.');checkReminders();if(typeof queueWindowsSync==='function')queueWindowsSync();if(typeof queueGoogleSync==='function')queueGoogleSync();}catch(err){$('form-message').textContent='Could not save the event. Free up browser storage and try again.';}finally{lock(false);}};
async function deleteEventRecord(id,fromEditor=false){
 const item=events.find(e=>e.id===id&&e.type!=='sticker');
 if(!item)return false;
 if(!ready||busy||pasteSaving||stickerSaving||stickerGestureActive||(typeof googleSyncBusy!=='undefined'&&googleSyncBusy)||window.calendarDeviceBusy?.()){
  const message='Wait for the current save or sync, then delete the event.';
  if(fromEditor)$('form-message').textContent=message;else status(message);
  return false;
 }
 if(!confirm('Delete this event'+(item.title?' — '+item.title:'')+'?'))return false;
 lock(true);
 try{
  await write(store=>store.delete(item.id));
  let notice='Event deleted.';
  if(typeof queueGoogleDeletion==='function'){
   try{queueGoogleDeletion(item);}catch{notice='Event deleted locally. Google deletion could not be queued; check Google sync.';}
  }
  events=await readAll();selectedItemIds.delete(item.id);
  render();lock(false);
  if(fromEditor)closeEditor();
  clipboardNotice=notice;status(notice);refreshCalendarClipboard();checkReminders();
  if(typeof queueWindowsSync==='function')queueWindowsSync();
  if(typeof queueGoogleSync==='function')queueGoogleSync();
  return true;
 }catch(err){
  const message='Could not delete the event.';
  if(fromEditor)$('form-message').textContent=message;else status(message);
  return false;
 }finally{lock(false);}
}
$('delete').onclick=()=>{if(editing)deleteEventRecord(editing.id,true);};

$('previous').onclick=()=>navigate(displayed.getFullYear(),displayed.getMonth()-1);$('next').onclick=()=>navigate(displayed.getFullYear(),displayed.getMonth()+1);$('month').onchange=()=>navigate(displayed.getFullYear(),Number($('month').value));$('year').onchange=()=>navigate(Number($('year').value),displayed.getMonth());$('today').onclick=()=>navigate(today.getFullYear(),today.getMonth());$('new-event').onclick=()=>openNewEvent(displayed.getFullYear()===today.getFullYear()&&displayed.getMonth()===today.getMonth()?key(today):key(displayed));$('print').onclick=()=>window.print();
$('backup').onclick=()=>{if(!ready)return;const blob=new Blob([JSON.stringify({version:1,events},null,2)],{type:'application/json'});const url=URL.createObjectURL(blob),a=element('a');a.href=url;a.download='Star-Calendar-Backup-'+key(new Date())+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);status('Backup downloaded.');};
$('restore').onclick=()=>{if(ready)$('restore-file').click();};
function validItem(e){return e&&typeof e.id==='string'&&typeof e.date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(e.date)&&key(parseDate(e.date))===e.date&&typeof e.title==='string'&&typeof e.notes==='string'&&typeof e.time==='string'&&(!e.time||/^([01]\d|2[0-3]):[0-5]\d$/.test(e.time))&&Object.hasOwn(palette,e.color)&&validAllDayReminder(e.allDayReminder)&&(e.category==null||Object.hasOwn(eventCategories,e.category))&&(!e.type||(e.type==='sticker'&&['x','y','w','h'].every(k=>Number.isFinite(e[k])&&e[k]>=0&&e[k]<=1)&&e.w>=.12&&e.h>=.12&&e.x+e.w<=1.00001&&e.y+e.h<=1.00001&&e.images?.length===1&&(e.rotation===undefined||Number.isFinite(e.rotation))))&&(e.reminderMinutes==null||(Number.isInteger(e.reminderMinutes)&&e.reminderMinutes>=0&&e.reminderMinutes<=10080&&!!e.time&&e.type!=='sticker'))&&(e.durationMinutes==null||(Number.isInteger(e.durationMinutes)&&e.durationMinutes>=1&&e.durationMinutes<=10080&&!!e.time))&&Array.isArray(e.images)&&e.images.every(i=>typeof i==='string'&&/^data:image\/(png|jpeg|webp|gif);base64,/.test(i));}
$('restore-file').onchange=async e=>{if((typeof googleSyncBusy!=='undefined'&&googleSyncBusy)||window.calendarDeviceBusy?.()){status('Wait for sync before restoring.');e.target.value='';return;}const f=e.target.files[0];e.target.value='';if(!f)return;try{const data=JSON.parse(await f.text());if(data.version!==1||!Array.isArray(data.events)||!data.events.every(validItem))throw new Error('This is not a valid Star Calendar backup.');if(!confirm('Restore '+data.events.length+' events? This merges backup events with existing events. Matching events are replaced.'))return;window.calendarDevicePause?.();await write(store=>data.events.forEach(item=>store.put(item)));events=await readAll();render();status('Calendar backup restored.');checkReminders();if(typeof queueWindowsSync==='function')queueWindowsSync();if(typeof queueGoogleSync==='function')queueGoogleSync();}catch(err){status(err.message||'Could not restore backup.');}};
// Stickers are separate records in the same database, so old backups still work.
const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
function setStickerMode(on){if(on){itemSelectMode=false;selectedItemIds.clear();pasteArmed=false;pasteTarget=null;clipboardNotice='';refreshCalendarClipboard();}stickerMode=on;$('sticker-hint').hidden=!on;$('add-sticker').classList.toggle('active',on);$('add-sticker').setAttribute('aria-pressed',String(on));$('calendar-grid').classList.toggle('placing-sticker',on);}
$('add-sticker').onclick=()=>{if(ready){clearStickerSelection();setStickerMode(!stickerMode);}};
$('cancel-sticker').onclick=()=>setStickerMode(false);
$('calendar-grid').addEventListener('click',ev=>{if(!stickerMode||isIndependentCalendarControl(ev.target))return;const cell=ev.target.closest('.day');if(!cell)return;ev.preventDefault();ev.stopImmediatePropagation();stickerDate=cell.dataset.date;setStickerMode(false);$('sticker-file').click();},true);
$('sticker-file').onchange=ev=>{const files=[...ev.target.files];ev.target.value='';if(stickerDate&&files.length)addStickers(stickerDate,files);};
function uniqueID(){return globalThis.crypto?.randomUUID?.()||Date.now()+'-'+Math.random();}
async function addStickers(date,files){
 if(!ready||stickerSaving||!files.length)return;
 stickerSaving=true;status('Preparing stickers…');
 try{
  const items=[];
  for(const file of files){
   if(!file.type.startsWith('image/'))continue;
   const src=await convertImage(file);
   const n=events.filter(e=>e.type==='sticker'&&e.date===date).length+items.length;
   const offset=.04+(n%4)*.05;
   items.push({id:uniqueID(),type:'sticker',date,title:'',notes:'',time:'',color:'violet',images:[src],x:offset,y:offset,w:.76,h:.80,rotation:0});
  }
  if(!items.length)throw new Error('Choose an image file to add a sticker.');
  await write(store=>items.forEach(item=>store.put(item)));events=await readAll();selectedSticker=items.at(-1).id;render();status('Sticker added. Drag to move, ↘ to resize, ↻ to rotate.');
 }catch(err){status(err.message||'Could not add sticker.');}finally{stickerSaving=false;refreshCalendarClipboard();}
}
function syncStickerSelection(){document.querySelectorAll('.sticker').forEach(el=>el.classList.toggle('selected',el.dataset.stickerId===selectedSticker));refreshCalendarClipboard();}
function clearStickerSelection(){selectedSticker=null;syncStickerSelection();}
function selectSticker(id){if(pasteArmed||stickerMode)return;selectedSticker=id;syncStickerSelection();}
const normalizeRotation=angle=>((angle%360)+360)%360;
const rotationDegrees=angle=>Math.round(normalizeRotation(angle||0))%360;
function updateRotationLabel(el,item){
 const degrees=rotationDegrees(item.rotation);
 const label=el.querySelector('.sticker-angle');
 if(label){label.textContent=degrees+'°';label.classList.toggle('flip',item.x+item.w/2>.65);}
 const handle=el.querySelector('.sticker-rotate');
 if(handle){handle.title='Rotation: '+degrees+'°. Drag to rotate, or click to turn 45°.';handle.setAttribute('aria-label','Rotation '+degrees+' degrees. Drag to rotate, or click to turn 45 degrees.');}
}
function positionSticker(el,item){el.style.left=item.x*100+'%';el.style.top=item.y*100+'%';el.style.width=item.w*100+'%';el.style.height=item.h*100+'%';el.style.setProperty('--sticker-angle',normalizeRotation(item.rotation||0)+'deg');updateRotationLabel(el,item);}
function stickerEditBlocked(){
 return !ready||busy||stickerSaving||pasteSaving||(typeof googleSyncBusy!=='undefined'&&googleSyncBusy)||window.calendarDeviceBusy?.();
}
function stickerMessage(message){clipboardNotice=message;status(message);refreshCalendarClipboard();}
async function persistSticker(item){
 if(stickerEditBlocked()){render();stickerMessage('Wait for the current save or sync to finish. Then try moving the sticker again.');return false;}
 stickerSaving=true;
 try{
  await write(store=>store.put(item));events=await readAll();render();
  stickerMessage('Sticker saved on '+dateText(item.date)+'.');
  return true;
 }catch(err){render();stickerMessage('Could not save the sticker. Please try again.');return false;}
 finally{stickerSaving=false;refreshCalendarClipboard();}
}
async function deleteSticker(id){
 const item=events.find(e=>e.id===id&&e.type==='sticker');
 if(!item||stickerGestureActive)return false;
 if(stickerEditBlocked()){stickerMessage('Wait for the current save or sync, then delete the sticker.');return false;}
 if(!confirm('Delete this sticker?'))return false;
 stickerSaving=true;
 try{
  await write(store=>store.delete(id));events=await readAll();
  selectedItemIds.delete(id);if(selectedSticker===id)selectedSticker=null;
  render();stickerMessage('Sticker deleted.');return true;
 }catch(err){stickerMessage('Could not delete the sticker. Please try again.');return false;}
 finally{stickerSaving=false;refreshCalendarClipboard();}
}
function stickerCard(item){
 const el=element('div','sticker');el.dataset.stickerId=item.id;el.tabIndex=0;el.setAttribute('role','group');el.setAttribute('aria-label','Image sticker. Drag to another date or use arrow keys to move, plus or minus to resize, R to rotate, Delete to remove.');if(item.id===selectedSticker)el.classList.add('selected');positionSticker(el,item);
 const img=element('img');img.src=item.images[0];img.alt='Calendar sticker';img.draggable=false;
 const remove=element('button','sticker-remove','×');remove.type='button';remove.title='Delete sticker (Delete key)';remove.setAttribute('aria-label','Delete sticker');
 const resize=element('button','sticker-resize','');resize.type='button';resize.title='Drag to resize';resize.setAttribute('aria-label','Resize sticker; drag corner or use plus and minus keys');
 const rotate=element('button','sticker-rotate','↻');rotate.type='button';rotate.title='Drag to rotate freely, or click to rotate 45°';rotate.setAttribute('aria-label','Rotate sticker; drag to rotate, click to turn 45 degrees');
 const angleLabel=element('span','sticker-angle',rotationDegrees(item.rotation)+'°');
 el.append(img,remove,resize,rotate,angleLabel);updateRotationLabel(el,item);
 rotate.addEventListener('click',ev=>{ev.stopPropagation();if(ev.detail===0)persistSticker({...item,rotation:normalizeRotation((item.rotation||0)+45)}).then(()=>document.querySelector('.sticker.selected .sticker-rotate')?.focus({preventScroll:true}));});
 el.addEventListener('click',ev=>{ev.stopPropagation();selectSticker(item.id);});
 el.addEventListener('focusin',()=>selectSticker(item.id));
 remove.addEventListener('pointerdown',ev=>ev.stopPropagation());
 remove.addEventListener('click',ev=>{ev.stopPropagation();deleteSticker(item.id);});
 el.addEventListener('pointerdown',ev=>{
  if(ev.target===remove||stickerMode||pasteArmed||ev.button!==0||ev.isPrimary===false||stickerGestureActive)return;
  ev.stopPropagation();ev.preventDefault();
  if(stickerEditBlocked()){stickerMessage('Wait for the current save or sync, then move the sticker.');return;}
  el.focus({preventScroll:true});selectSticker(item.id);
  startStickerGesture(ev,el,item,ev.target===resize?'resize':ev.target===rotate?'rotate':'move');
 });
 el.addEventListener('keydown',ev=>{
  if(pasteArmed||stickerMode||stickerEditBlocked()||ev.ctrlKey||ev.metaKey||ev.altKey)return;
  if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','+','=','-','_','r','R'].includes(ev.key))return;
  ev.preventDefault();const next={...item};
  if(ev.key==='ArrowLeft')next.x=clamp(next.x-.04,0,1-next.w);
  if(ev.key==='ArrowRight')next.x=clamp(next.x+.04,0,1-next.w);
  if(ev.key==='ArrowUp')next.y=clamp(next.y-.04,0,1-next.h);
  if(ev.key==='ArrowDown')next.y=clamp(next.y+.04,0,1-next.h);
  if(['+','=','-','_'].includes(ev.key)){const delta=['+','='].includes(ev.key)?.05:-.05;next.w=clamp(next.w+delta,.12,1-next.x);next.h=clamp(next.h+delta,.12,1-next.y);}
  if(ev.key.toLowerCase()==='r')next.rotation=normalizeRotation((item.rotation||0)+(ev.shiftKey?-45:45));
  persistSticker(next).then(()=>document.querySelector('.sticker.selected')?.focus({preventScroll:true}));
 });
 return el;
}
// Mouse, pen and touch share one gesture path in both normal and selection mode.
function stickerDropPlacement(item,target,x,y,grabX,grabY){
 const area=target?.querySelector('.sticker-layer')?.getBoundingClientRect();
 if(!area||area.width<=0||area.height<=0)return null;
 return {...item,date:target.dataset.date,
  x:clamp((x-area.left)/area.width-item.w*grabX,0,1-item.w),
  y:clamp((y-area.top)/area.height-item.h*grabY,0,1-item.h)};
}
function stickerDropTarget(x,y){
 return document.elementFromPoint(x,y)?.closest('#calendar-grid .day')||null;
}
function startStickerGesture(ev,el,item,mode){
 const x0=ev.clientX,y0=ev.clientY,rect=el.getBoundingClientRect(),area=el.parentElement.getBoundingClientRect();
 if(rect.width<=0||rect.height<=0||area.width<=0||area.height<=0)return;
 const grabX=clamp((x0-rect.left)/rect.width,0,1),grabY=clamp((y0-rect.top)/rect.height,0,1);
 const next={...item};let moved=false,ghost=null,target=null,frame=0,closed=false;
 let x=x0,y=y0;
 const pointer=ev.pointerId,cx=rect.left+rect.width/2,cy=rect.top+rect.height/2;
 const angle=(px,py)=>Math.atan2(py-cy,px-cx)*180/Math.PI,startAngle=angle(x0,y0);
 try{el.setPointerCapture(pointer);}catch{return;}
 stickerGestureActive=true;
 const updateTarget=()=>{
  const found=stickerDropTarget(x,y);
  if(target===found)return;
  target?.classList.remove('sticker-drop');target=found;target?.classList.add('sticker-drop');
 };
 // Edge scrolling lets a sticker reach an off-screen date without dropping first.
 const edgeSpeed=(pos,min,max,size)=>{
  if(pos<min||pos>max||max<=min)return 0;
  const edge=Math.min(size,(max-min)/3);
  if(pos<min+edge)return -Math.ceil(16*(1-(pos-min)/edge));
  if(pos>max-edge)return Math.ceil(16*(1-(max-pos)/edge));
  return 0;
 };
 const autoPan=()=>{
  if(closed||!moved||mode!=='move')return;
  if(!el.isConnected){cancel();return;}
  const scroll=$('calendar-scroll'),bounds=scroll.getBoundingClientRect();
  const left=Math.max(0,bounds.left),right=Math.min(window.innerWidth,bounds.right);
  if(y>=Math.max(0,bounds.top)&&y<=Math.min(window.innerHeight,bounds.bottom)){
   const dx=edgeSpeed(x,left,right,48);
   if(dx)scroll.scrollLeft+=dx;
  }
  const bar=$('calendar-scrollbar'),bottom=bar&&!bar.hidden?Math.min(window.innerHeight,bar.getBoundingClientRect().top):window.innerHeight;
  // The fixed scrollbar can be crossed while dragging, but is not a drop target.
  const dy=edgeSpeed(Math.min(y,bottom),0,bottom,64);
  if(dy)window.scrollBy(0,dy);
  updateTarget();
  frame=requestAnimationFrame(autoPan);
 };
 const updateMove=()=>{
  if(mode==='rotate'){next.rotation=normalizeRotation((item.rotation||0)+angle(x,y)-startAngle);positionSticker(el,next);}
  else if(mode==='resize'){next.w=clamp(item.w+(x-x0)/area.width,.12,1-item.x);next.h=clamp(item.h+(y-y0)/area.height,.12,1-item.y);positionSticker(el,next);}
  else{
   if(!ghost){
    ghost=element('img','sticker-ghost');ghost.src=item.images[0];
    ghost.style.width=rect.width+'px';ghost.style.height=rect.height+'px';ghost.style.transform='rotate('+normalizeRotation(item.rotation||0)+'deg)';
    document.body.append(ghost);el.classList.add('dragging');document.body.classList.add('dragging-calendar-sticker');
    frame=requestAnimationFrame(autoPan);
   }
   ghost.style.left=(x-rect.width*grabX)+'px';ghost.style.top=(y-rect.height*grabY)+'px';
   updateTarget();
  }
 };
 const move=e=>{
  if(e.pointerId!==pointer||closed)return;
  x=e.clientX;y=e.clientY;
  if(!moved&&Math.hypot(x-x0,y-y0)<5)return;
  moved=true;updateMove();
 };
 const cleanup=()=>{
  if(closed)return;closed=true;stickerGestureActive=false;
  cancelAnimationFrame(frame);
  for(const [name,fn] of [['pointermove',move],['pointerup',end],['pointercancel',cancel],['lostpointercapture',cancel]])el.removeEventListener(name,fn);
  window.removeEventListener('blur',cancel);
  ghost?.remove();el.classList.remove('dragging');document.body.classList.remove('dragging-calendar-sticker');
  target?.classList.remove('sticker-drop');
  try{if(el.hasPointerCapture(pointer))el.releasePointerCapture(pointer);}catch{}
 };
 const cancel=e=>{
  if(closed||(e?.pointerId!=null&&e.pointerId!==pointer))return;
  cleanup();positionSticker(el,item);
 };
 const end=e=>{
  if(e.pointerId!==pointer||closed)return;
  // Process the final coordinates as well as intermediate pointer events.
  x=e.clientX;y=e.clientY;
  if(moved||Math.hypot(x-x0,y-y0)>=5){moved=true;updateMove();}
  stickerClickGuard={x,y,until:Date.now()+800};
  let replacement=null;
  if(mode==='move'&&moved){
   const day=stickerDropTarget(x,y);
   replacement=stickerDropPlacement(item,day,x,y,grabX,grabY);
  }else if(mode==='rotate'){
   if(!moved)next.rotation=normalizeRotation((item.rotation||0)+45);
   replacement=next;
  }else if(mode==='resize'&&moved)replacement=next;
  cleanup();
  if(replacement){persistSticker(replacement);return;}
  positionSticker(el,item);
  if(!moved&&mode==='move'&&itemSelectMode)toggleCalendarItem(item.id);
  if(moved&&mode==='move')stickerMessage('Drop the sticker inside any calendar date box.');
 };
 el.addEventListener('pointermove',move);el.addEventListener('pointerup',end);
 el.addEventListener('pointercancel',cancel);el.addEventListener('lostpointercapture',cancel);
 window.addEventListener('blur',cancel);
}
// The synthetic click after a pointer gesture must not open a date or toggle twice.
document.addEventListener('pointerdown',()=>{stickerClickGuard=null;},true);
document.addEventListener('click',ev=>{
 const guard=stickerClickGuard;
 if(!guard||ev.detail===0||Date.now()>guard.until||Math.hypot(ev.clientX-guard.x,ev.clientY-guard.y)>24)return;
 stickerClickGuard=null;ev.preventDefault();ev.stopImmediatePropagation();
},true);
document.addEventListener('click',ev=>{if(!ev.target.closest('.sticker,#add-sticker,#calendar-clipboard'))clearStickerSelection();});
document.addEventListener('keydown',ev=>{if(ev.key==='Escape'&&!document.querySelector('dialog[open]')){setStickerMode(false);clearCalendarSelection();}});

// Whole-record clipboard: a copied item is a snapshot, not a link to the original.
function selectedCalendarRecords(){
 const ids=itemSelectMode?selectedItemIds:new Set(selectedSticker?[selectedSticker]:[]);
 return events.filter(e=>ids.has(e.id));
}
function refreshCalendarClipboard(){
 const liveIds=new Set(events.map(e=>e.id));
 for(const id of selectedItemIds)if(!liveIds.has(id))selectedItemIds.delete(id);
 if(selectedSticker&&!liveIds.has(selectedSticker))selectedSticker=null;
 const grid=$('calendar-grid'),selected=selectedCalendarRecords().length;
 grid.classList.toggle('selecting-calendar-items',itemSelectMode);
 grid.classList.toggle('pasting-calendar-items',pasteArmed);
 grid.querySelectorAll('[data-event-id],[data-sticker-id]').forEach(el=>{
  const id=el.dataset.eventId||el.dataset.stickerId;
  const on=selectedItemIds.has(id);
  el.classList.toggle('clipboard-selected',on);
  if(el.dataset.stickerId){
   el.classList.toggle('selected',id===selectedSticker);
   el.setAttribute('role','group');
   el.setAttribute('aria-label',(on?'Selected sticker. ':'Image sticker. ')+'Drag to move to another date. Delete removes the sticker.');
  }
  if(el.dataset.eventId){
   const box=el.parentElement,select=box?.querySelector('.event-select');
   box?.classList.toggle('event-box-selected',on);
   if(select){select.textContent=on?'Selected':'Select';select.setAttribute('aria-pressed',String(on));}
  }
  if(itemSelectMode&&!pasteArmed&&el.dataset.eventId)el.setAttribute('aria-pressed',String(on));
  else el.removeAttribute('aria-pressed');
 });
 grid.querySelectorAll('.day').forEach(el=>el.classList.toggle('clipboard-target',el.dataset.date===pasteTarget));
 $('select-items').setAttribute('aria-pressed',String(itemSelectMode));
 $('select-items').textContent=itemSelectMode?'Done selecting':'Select items';
 $('select-visible').hidden=!itemSelectMode;
 $('copy-items').disabled=!selected||pasteSaving;
 $('paste-items').disabled=!clipboardItems.length||pasteSaving;
 $('delete-sticker').disabled=!selectedSticker||stickerSaving||stickerGestureActive||pasteSaving||pasteArmed||stickerMode;
 $('paste-items').setAttribute('aria-pressed',String(pasteArmed));
 $('paste-items').textContent=pasteArmed?'Cancel paste':'Paste';
 $('clear-items').disabled=!(itemSelectMode||selected||pasteTarget||pasteArmed)||pasteSaving;
 const counts=selected+' selected · '+clipboardItems.length+' copied.';
 const help=pasteSaving?'Saving copied items…':pasteArmed?'Click or tap the destination date to paste.':pasteTarget?'Destination: '+dateText(pasteTarget)+'. Use Paste or Ctrl/Cmd+V.':itemSelectMode?'Select or deselect events with their Select buttons. Tap a date number or blank space to choose a paste destination. Drag stickers to move them.':'Use Select on an event or Select items for multiple items. Ctrl/Cmd+C copies and Ctrl/Cmd+V pastes.';
 $('clipboard-info').textContent=[clipboardNotice,counts,help].filter(Boolean).join(' ');
}
function clearCalendarSelection(){
 itemSelectMode=false;selectedItemIds.clear();pasteTarget=null;pasteArmed=false;clipboardNotice='';
 clearStickerSelection();
}
function enterCalendarSelection(){
 if(stickerMode)setStickerMode(false);
 if(selectedSticker)selectedItemIds.add(selectedSticker);
 itemSelectMode=true;pasteArmed=false;clipboardNotice='';
 syncStickerSelection();
}
function toggleCalendarItem(id){
 if(selectedItemIds.has(id))selectedItemIds.delete(id);
 else selectedItemIds.add(id);
 clipboardNotice='';refreshCalendarClipboard();
}
$('select-items').onclick=()=>{
 if(pasteSaving)return;
 if(itemSelectMode&&!pasteArmed)clearCalendarSelection();
 else enterCalendarSelection();
};
$('select-visible').onclick=()=>{
 if(pasteSaving)return;
 for(const el of $('calendar-grid').querySelectorAll('[data-event-id],[data-sticker-id]'))selectedItemIds.add(el.dataset.eventId||el.dataset.stickerId);
 clipboardNotice='';refreshCalendarClipboard();
};
$('clear-items').onclick=()=>{if(!pasteSaving)clearCalendarSelection();};
$('delete-sticker').onclick=()=>{if(selectedSticker)deleteSticker(selectedSticker);};
function selectEventForClipboard(id){
 if(busy||pasteSaving||!events.some(e=>e.id===id&&e.type!=='sticker'))return;
 if(stickerMode)setStickerMode(false);
 if(!itemSelectMode)enterCalendarSelection();
 pasteArmed=false;selectedSticker=null;pasteTarget=null;
 toggleCalendarItem(id);
}
function isIndependentCalendarControl(target){return !!target.closest?.('.day-add,.event-select,.event-remove');}
const modifierSelect=ev=>ev.ctrlKey||ev.metaKey||ev.shiftKey;
// Preserve ordinary sticker dragging in selection mode; only placement/paste
// consumes the next date click. Sticker controls remain independent buttons.
const stickerControl=target=>target.closest('.sticker-remove,.sticker-resize,.sticker-rotate');
$('calendar-grid').addEventListener('pointerdown',ev=>{
 if(isIndependentCalendarControl(ev.target)||stickerMode||stickerControl(ev.target)||(!itemSelectMode&&!pasteArmed&&!modifierSelect(ev)))return;
 if(!itemSelectMode&&!pasteArmed&&modifierSelect(ev)&&ev.target.closest('.day'))enterCalendarSelection();
 if(pasteArmed&&ev.target.closest('.sticker'))ev.stopPropagation();
},true);
$('calendar-grid').addEventListener('click',ev=>{
 if(stickerMode||isIndependentCalendarControl(ev.target))return;
 const day=ev.target.closest('.day');if(!day)return;
 const card=ev.target.closest('[data-event-id],[data-sticker-id]');
 if(!pasteArmed&&stickerControl(ev.target))return;
 if(!itemSelectMode&&!pasteArmed&&!modifierSelect(ev))return;
 ev.preventDefault();ev.stopImmediatePropagation();
 if(pasteSaving)return;
 if(pasteArmed){pasteTarget=day.dataset.date;pasteCalendarItems();return;}
 if(!itemSelectMode)enterCalendarSelection();
 if(card){selectedSticker=card.dataset.stickerId||null;toggleCalendarItem(card.dataset.eventId||card.dataset.stickerId);return;}
 selectedSticker=null;pasteTarget=day.dataset.date;clipboardNotice='';refreshCalendarClipboard();
},true);
$('calendar-grid').addEventListener('keydown',ev=>{
 if(isIndependentCalendarControl(ev.target)||stickerMode||pasteArmed||stickerControl(ev.target)||!(itemSelectMode||modifierSelect(ev))||![' ','Enter'].includes(ev.key))return;
 const card=ev.target.closest('[data-event-id],[data-sticker-id]');
 if(!card)return;
 ev.preventDefault();ev.stopImmediatePropagation();
 if(!itemSelectMode)enterCalendarSelection();
 selectedSticker=card.dataset.stickerId||null;toggleCalendarItem(card.dataset.eventId||card.dataset.stickerId);
},true);
function editableClipboardContext(ev){
 return !!(document.querySelector('dialog[open]')||ev.target?.closest?.('input,textarea,select,[contenteditable]:not([contenteditable="false"])'));
}
function clipboardSnapshot(record){
 // Copy visual and scheduling fields, never remote identifiers or sync history.
 const result=JSON.parse(JSON.stringify(record));
 for(const k of Object.keys(result))if(k.startsWith('google'))delete result[k];
 return result;
}
function calendarClipboardPayload(items){
 return JSON.stringify({app:'star-calendar-clipboard',version:1,items});
}
function parseCalendarClipboard(raw){
 try{
  const data=JSON.parse(raw);
  if(data.app!=='star-calendar-clipboard'||data.version!==1||!Array.isArray(data.items)||!data.items.length||!data.items.every(validItem))return null;
  // Use only known calendar fields for external clipboard records.
  const fields=['id','date','time','title','notes','color','images','type','x','y','w','h','rotation','category','reminderMinutes','durationMinutes','allDayReminder'];
  return data.items.map(e=>Object.fromEntries(fields.filter(k=>Object.hasOwn(e,k)).map(k=>[k,e[k]])));
 }catch{return null;}
}
function clipboardFormats(items){
 const wrap=element('div'),text=[];
 items.forEach(e=>{
  const p=palette[e.color]||palette.violet;
  const block=element('div');block.style.cssText='margin:6px 0;padding:8px;border-radius:5px';
  block.style.backgroundColor=p[0];block.style.borderLeft='3px solid '+p[1];block.style.color='#242139';block.style.fontFamily='Arial, sans-serif';
  const heading=e.date+' · '+(e.type==='sticker'?'Sticker':eventCategories[eventCategory(e)]+' · '+formatEventTime(e));
  const h=element('div','',heading);h.style.cssText='font-size:12px;font-weight:600;color:#514a66';
  block.append(h);text.push(heading);
  if(e.title){const t=element('div','',e.title);t.style.cssText='font-size:14px;font-weight:750;white-space:pre-wrap';block.append(t);text.push(e.title);}
  if(e.notes){const n=element('div','',e.notes);n.style.cssText='font-size:12px;white-space:pre-wrap;line-height:1.35';block.append(n);text.push(e.notes);}
  for(const [i,src] of e.images.entries()){const img=element('img');img.src=src;img.alt=e.type==='sticker'?'Calendar sticker':'Event image '+(i+1);img.style.cssText='display:inline-block;max-width:200px;max-height:160px;object-fit:contain';block.append(img);}
  wrap.append(block);text.push('');
 });
 return {plain:text.join('\n').trim(),html:wrap.outerHTML+'<!--star-calendar:'+encodeURIComponent(calendarClipboardPayload(items)).replace(/-/g,'%2D')+'-->'};
}
function copyCalendarSelection(){
 const selected=selectedCalendarRecords();
 if(!selected.length)return null;
 clipboardItems=selected.map(clipboardSnapshot);pasteArmed=false;pasteTarget=null;
 clipboardNotice='Copied '+clipboardItems.length+' item'+(clipboardItems.length===1?'':'s')+'.';
 refreshCalendarClipboard();
 return clipboardFormats(clipboardItems);
}
function copyCalendarWithButton(){
 const formats=copyCalendarSelection();
 if(!formats)return;
 // The in-calendar clipboard works offline and without clipboard permission.
 // Also share rich HTML and readable text with the system when available.
 try{
  if(navigator.clipboard?.write&&globalThis.ClipboardItem){
   const item=new ClipboardItem({'text/plain':new Blob([formats.plain],{type:'text/plain'}),'text/html':new Blob([formats.html],{type:'text/html'})});
   navigator.clipboard.write([item]).catch(()=>{});
  }else navigator.clipboard?.writeText?.(formats.plain)?.catch(()=>{});
 }catch{}
}
$('copy-items').onclick=copyCalendarWithButton;
function requestCalendarPaste(){
 if(!clipboardItems.length||pasteSaving)return;
 if(stickerMode)setStickerMode(false);
 if(pasteTarget){pasteCalendarItems();return;}
 if(!itemSelectMode)enterCalendarSelection();
 pasteArmed=true;clipboardNotice='';refreshCalendarClipboard();
}
$('paste-items').onclick=()=>{
 if(pasteArmed){pasteArmed=false;clipboardNotice='Paste cancelled.';refreshCalendarClipboard();return;}
 requestCalendarPaste();
};
function cloneForDate(item,target,origin){
 const delta=(Date.parse(item.date+'T00:00:00Z')-Date.parse(origin+'T00:00:00Z'))/86400000;
 const d=parseDate(target);d.setDate(d.getDate()+delta);
 const copy=clipboardSnapshot(item);copy.id=uniqueID();copy.date=key(d);
 return copy;
}
async function pasteCalendarItems(){
 if(!ready||pasteSaving||!pasteTarget||!clipboardItems.length)return;
 if(busy||stickerSaving||(typeof googleSyncBusy!=='undefined'&&googleSyncBusy)||window.calendarDeviceBusy?.()){
  clipboardNotice='Please wait for the current save or sync, then try Paste again.';pasteArmed=false;refreshCalendarClipboard();return;
 }
 const target=pasteTarget,origin=clipboardItems.reduce((min,e)=>e.date<min?e.date:min,clipboardItems[0].date);
 const copies=clipboardItems.map(e=>cloneForDate(e,target,origin));
 if(!copies.every(validItem)){clipboardNotice='These items could not be pasted on this date.';pasteArmed=false;refreshCalendarClipboard();return;}
 pasteSaving=true;pasteArmed=false;clipboardNotice='';refreshCalendarClipboard();
 try{
  await write(store=>copies.forEach(e=>store.put(e)));
  events=await readAll();
  selectedItemIds=new Set(copies.map(e=>e.id));selectedSticker=copies.filter(e=>e.type==='sticker').at(-1)?.id||null;itemSelectMode=true;pasteTarget=null;
  clipboardNotice='Pasted '+copies.length+' item'+(copies.length===1?'':'s')+' starting on '+dateText(target)+'.';
  render();status(clipboardNotice);checkReminders();
  if(typeof queueWindowsSync==='function')queueWindowsSync();
  if(typeof queueGoogleSync==='function')queueGoogleSync();
 }catch{clipboardNotice='Could not paste these items. Please check storage and try again.';status(clipboardNotice);}
 finally{pasteSaving=false;refreshCalendarClipboard();}
}
document.addEventListener('copy',ev=>{
 if(editableClipboardContext(ev)||!selectedCalendarRecords().length||!ev.clipboardData)return;
 if(!itemSelectMode&&!selectedSticker&&window.getSelection()?.toString())return;
 const formats=copyCalendarSelection();
 if(!formats)return;
 ev.preventDefault();
 // Plain and HTML are usable in other apps; structured records retain every calendar field.
 ev.clipboardData.setData('text/plain',formats.plain);
 ev.clipboardData.setData('text/html',formats.html);
 try{ev.clipboardData.setData(calendarClipboardType,calendarClipboardPayload(clipboardItems));}catch{}
});
let pendingPhotoFiles=[];
function clipboardPhotoFiles(data){
 if(!data)return [];
 const files=Array.from(data.files||[]);
 const images=files.filter(f=>f.type.startsWith('image/'));
 return images.length?images:Array.from(data.items||[]).filter(i=>i.kind==='file'&&i.type.startsWith('image/')).map(i=>i.getAsFile()).filter(Boolean);
}
function pastePhotos(files,ev){
 if($('event-dialog').open){
  if(busy)return;
  lock(true);$('form-message').textContent='Preparing images…';
  (async()=>{try{for(const f of files)photos.push(await convertImage(f));$('form-message').textContent='';}catch(err){$('form-message').textContent=err.message||'Could not load image.';}finally{refreshPhotos();lock(false);}})();return;
 }
 if(document.querySelector('dialog[open]'))return;
 const date=ev?.target?.closest?.('.day')?.dataset.date||pasteTarget;
 clearCalendarSelection();setStickerMode(false);
 if(date){addStickers(date,files);return;}
 pendingPhotoFiles=files;stickerMessage('Photo copied. Click a date box to place it as a sticker.');
}
document.addEventListener('click',ev=>{
 if(!pendingPhotoFiles.length||isIndependentCalendarControl(ev.target))return;
 const day=ev.target.closest('#calendar-grid .day');if(!day)return;
 ev.preventDefault();ev.stopImmediatePropagation();const files=pendingPhotoFiles;pendingPhotoFiles=[];addStickers(day.dataset.date,files);
},true);
document.addEventListener('keydown',ev=>{if(ev.key==='Escape')pendingPhotoFiles=[];});
document.addEventListener('paste',ev=>{
 const data=ev.clipboardData;if(!data||pasteSaving)return;
 const files=clipboardPhotoFiles(data);
 if(files.length){ev.preventDefault();pastePhotos(files,ev);return;}
 if(editableClipboardContext(ev))return;
 let shared=parseCalendarClipboard(data.getData(calendarClipboardType));
 if(!shared){try{const match=data.getData('text/html').match(/<!--star-calendar:([^]*?)-->/);if(match)shared=parseCalendarClipboard(decodeURIComponent(match[1]));}catch{}}
 if(shared){pendingPhotoFiles=[];clipboardItems=shared;ev.preventDefault();requestCalendarPaste();return;}
 // Never substitute an old event for an external clipboard item.
 if(Array.from(data.types||[]).length){clipboardNotice='No calendar item or readable photo found. Drag the photo from File Explorer or use Add sticker.';refreshCalendarClipboard();}
});
document.addEventListener('keydown',ev=>{
 if(!editableClipboardContext(ev)&&!ev.target.closest?.('[data-event-id]')&&!stickerMode&&!pasteArmed&&!ev.ctrlKey&&!ev.metaKey&&!ev.altKey&&ev.key==='Delete'&&!ev.repeat){
  const id=ev.target.closest?.('[data-sticker-id]')?.dataset.stickerId||selectedSticker;
  if(id){ev.preventDefault();deleteSticker(id);return;}
 }
 if(editableClipboardContext(ev)||!(ev.ctrlKey||ev.metaKey)||ev.altKey)return;
 const pressed=ev.key.toLowerCase();
 if(pressed==='a'&&itemSelectMode){ev.preventDefault();$('select-visible').click();}
 // Explicit shortcuts work even when native clipboard access is restricted (file://, mobile, offline).
 // Native copy event writes the selected calendar records and rich formats.
 // Let the native paste event inspect the current system clipboard first.
});

render();
(async()=>{try{db=await openDB();events=await readAll();ready=true;render();status('Ready • Events are saved on this device.');if(typeof checkReminders==='function')checkReminders();}catch(err){status('Unable to open local storage. Try opening the calendar in a regular browser window.');}})();
