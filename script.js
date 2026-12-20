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
let stickerMode=false, stickerDate=null, selectedSticker=null, stickerSaving=false;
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
function navigate(y,m){displayed=new Date(y,m,1);render();}
function eventCard(e){
 const card=element('button','event');card.type='button';const p=palette[e.color]||palette.violet;card.style.setProperty('--event-bg',p[0]);card.style.setProperty('--event-accent',p[1]);
 card.append(element('span','event-category',eventCategories[eventCategory(e)]),element('span','event-time',formatEventTime(e)));
 if(Number.isInteger(e.reminderMinutes)&&e.time)card.append(element('span','event-reminder-badge','🔔 '+(e.reminderMinutes===0?'At start':e.reminderMinutes+' min before')));
 if(!e.time&&allDayReminder(e))card.append(element('span','event-reminder-badge',allDayReminder(e).mode==='custom'?'🔔 '+displayTiming(e.date,allDayDue(e)):'🔔 Google Calendar notification'));
 if(e.googleConflict)card.append(element('span','event-reminder-badge','Local conflict copy · not synced'));
 if(e.googleEventId)card.append(element('span','event-reminder-badge','Google Calendar'));
 if(e.title)card.append(element('span','event-title',e.title));
 if(e.notes)card.append(element('span','event-notes',e.notes));
 if(e.images.length){const images=element('div','event-images');e.images.forEach((src,i)=>{const img=element('img');img.src=src;img.alt='Event image '+(i+1);images.append(img);});card.append(images);}
 card.setAttribute('aria-label','Edit '+(e.title||e.notes.slice(0,40)||'image event'));card.addEventListener('click',ev=>{ev.stopPropagation();openEditor(e.date,e);});return card;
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
  const add=element('button','day-add','+');add.type='button';add.setAttribute('aria-label','Add event on '+dateText(s));add.addEventListener('click',ev=>{ev.stopPropagation();openEditor(s);});top.append(add);cell.append(top);
  const list=element('div','event-list');(byDate.get(s)||[]).sort((a,b)=>a.time.localeCompare(b.time)||a.title.localeCompare(b.title)).forEach(e=>list.append(eventCard(e)));cell.append(list);const stickerLayer=element('div','sticker-layer');cell.append(stickerLayer);for(const item of events.filter(e=>e.type==='sticker'&&e.date===s))stickerLayer.append(stickerCard(item));
  cell.addEventListener('click',()=>{clearStickerSelection();openEditor(s);});
  cell.addEventListener('dragover',ev=>{if(Array.from(ev.dataTransfer.types).includes('Files')){ev.preventDefault();cell.classList.add('drop-target');ev.dataTransfer.dropEffect='copy';}});cell.addEventListener('dragleave',()=>cell.classList.remove('drop-target'));cell.addEventListener('drop',ev=>{ev.preventDefault();cell.classList.remove('drop-target');addStickers(s,[...ev.dataTransfer.files]);});grid.append(cell);
 }
 }
 $('month-count').textContent=events.filter(e=>e.type!=='sticker'&&e.date.startsWith(y+'-'+pad(m+1))).length+' events · '+events.filter(e=>e.type==='sticker'&&e.date.startsWith(y+'-'+pad(m+1))).length+' stickers';
}
function openDB(){return new Promise((resolve,reject)=>{const request=indexedDB.open('star-calendar-v1',1);request.onupgradeneeded=()=>request.result.createObjectStore('events',{keyPath:'id'});request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});}
function readAll(){return new Promise((resolve,reject)=>{const r=db.transaction('events','readonly').objectStore('events').getAll();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
function write(action){return new Promise((resolve,reject)=>{const tx=db.transaction('events','readwrite');tx.oncomplete=()=>{resolve();if(typeof window.calendarDeviceChanged==='function')window.calendarDeviceChanged();};tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||new Error('Save interrupted'));try{action(tx.objectStore('events'));}catch(e){tx.abort();reject(e);}});}
function refreshPhotos(){const container=$('image-previews');container.replaceChildren();photos.forEach((src,i)=>{const wrap=element('div','preview');const img=element('img');img.src=src;img.alt='Image '+(i+1);const remove=element('button','','×');remove.type='button';remove.setAttribute('aria-label','Remove image '+(i+1));remove.addEventListener('click',()=>{photos.splice(i,1);refreshPhotos();});wrap.append(img,remove);container.append(wrap);});}
function openEditor(s,e=null){if(typeof googleSyncBusy!=='undefined'&&googleSyncBusy){status('Google Calendar sync is in progress. Try again in a moment.');return;}if(!ready){status('Calendar storage is unavailable or still loading.');return;}editing=e;photos=e?[...e.images]:[];$('event-form').reset();$('dialog-title').textContent=e?'Edit event':'Add event';$('event-date').value=s;$('date-label').textContent=dateText(s);$('event-title').value=e?.title||'';$('event-category').value=eventCategory(e);$('event-time').value=e?.time||'';$('event-notes').value=e?.notes||'';$('event-color').value=e?.color||'violet';populateReminderFields(e);$('delete').hidden=!e;$('form-message').textContent='';refreshPhotos();$('event-dialog').showModal();$('event-title').focus();}
function closeEditor(){if(!busy)$('event-dialog').close();}
$('close').onclick=closeEditor;$('cancel').onclick=closeEditor;$('event-dialog').addEventListener('cancel',e=>{if(busy)e.preventDefault();});$('event-date').onchange=()=>{$('date-label').textContent=$('event-date').value?dateText($('event-date').value):'';};
function lock(v){busy=v;['save','delete','close','cancel','image-input'].forEach(id=>$(id).disabled=v);}
function convertImage(file){return new Promise((resolve,reject)=>{if(!file.type.startsWith('image/'))return reject(new Error('Choose an image file.'));const reader=new FileReader();reader.onerror=reject;reader.onload=()=>{const img=new Image();img.onerror=()=>reject(new Error('This image format could not be opened. Try PNG, JPG or WebP.'));img.onload=()=>{const scale=Math.min(1,1200/Math.max(img.width,img.height));const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(img.width*scale));canvas.height=Math.max(1,Math.round(img.height*scale));canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);resolve(canvas.toDataURL('image/webp',.88));};img.src=reader.result;};reader.readAsDataURL(file);});}
$('image-input').onchange=async e=>{const files=[...e.target.files];e.target.value='';lock(true);$('form-message').textContent='Preparing images…';try{for(const f of files)photos.push(await convertImage(f));$('form-message').textContent='';}catch(err){$('form-message').textContent=err.message||'Could not load an image.';}finally{refreshPhotos();lock(false);}};
$('event-form').onsubmit=async e=>{e.preventDefault();if(busy)return;const title=$('event-title').value.trim(),notes=$('event-notes').value.trim(),date=$('event-date').value;if(!title&&!notes&&!photos.length){$('form-message').textContent='Add a title, notes, or at least one image.';return;}const reminderMinutes=readReminderField();if(reminderMinutes===false){$('form-message').textContent='Enter a valid reminder time (0–10080 minutes before).';return;}const durationMinutes=readDurationField();if(durationMinutes===false){$('form-message').textContent='Enter a valid event duration (1–10080 minutes).';return;}const allDayNotice=readAllDayField();if(allDayNotice===false){$('form-message').textContent='Choose a valid all-day notification time.';return;}const item={...editing,googleConflict:false,allDayReminder:allDayNotice,category:eventCategory({category:$('event-category').value}),reminderMinutes,durationMinutes,id:editing?.id||globalThis.crypto?.randomUUID?.()||Date.now()+'-'+Math.random(),date,title,notes,time:formAllDay()?'':$('event-time').value.slice(0,5),color:$('event-color').value,images:[...photos]};lock(true);try{await write(store=>store.put(item));events=await readAll();const d=parseDate(date);navigate(d.getFullYear(),d.getMonth());lock(false);closeEditor();status('Event saved on this device.');checkReminders();if(typeof queueWindowsSync==='function')queueWindowsSync();if(typeof queueGoogleSync==='function')queueGoogleSync();}catch(err){$('form-message').textContent='Could not save the event. Free up browser storage and try again.';}finally{lock(false);}};
$('delete').onclick=async()=>{if(!editing||!confirm('Delete this event?'))return;lock(true);try{if(typeof queueGoogleDeletion==='function')queueGoogleDeletion(editing);await write(store=>store.delete(editing.id));events=await readAll();render();lock(false);closeEditor();status('Event deleted.');checkReminders();if(typeof queueWindowsSync==='function')queueWindowsSync();if(typeof queueGoogleSync==='function')queueGoogleSync();}catch(err){$('form-message').textContent='Could not delete the event.';}finally{lock(false);}};
$('previous').onclick=()=>navigate(displayed.getFullYear(),displayed.getMonth()-1);$('next').onclick=()=>navigate(displayed.getFullYear(),displayed.getMonth()+1);$('month').onchange=()=>navigate(displayed.getFullYear(),Number($('month').value));$('year').onchange=()=>navigate(Number($('year').value),displayed.getMonth());$('today').onclick=()=>navigate(today.getFullYear(),today.getMonth());$('new-event').onclick=()=>openEditor(displayed.getFullYear()===today.getFullYear()&&displayed.getMonth()===today.getMonth()?key(today):key(displayed));$('print').onclick=()=>window.print();
$('backup').onclick=()=>{if(!ready)return;const blob=new Blob([JSON.stringify({version:1,events},null,2)],{type:'application/json'});const url=URL.createObjectURL(blob),a=element('a');a.href=url;a.download='Star-Calendar-Backup-'+key(new Date())+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);status('Backup downloaded.');};
$('restore').onclick=()=>{if(ready)$('restore-file').click();};
function validItem(e){return e&&typeof e.id==='string'&&typeof e.date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(e.date)&&key(parseDate(e.date))===e.date&&typeof e.title==='string'&&typeof e.notes==='string'&&typeof e.time==='string'&&(!e.time||/^([01]\d|2[0-3]):[0-5]\d$/.test(e.time))&&Object.hasOwn(palette,e.color)&&validAllDayReminder(e.allDayReminder)&&(e.category==null||Object.hasOwn(eventCategories,e.category))&&(!e.type||(e.type==='sticker'&&['x','y','w','h'].every(k=>Number.isFinite(e[k])&&e[k]>=0&&e[k]<=1)&&e.w>=.12&&e.h>=.12&&e.x+e.w<=1.00001&&e.y+e.h<=1.00001&&e.images?.length===1&&(e.rotation===undefined||Number.isFinite(e.rotation))))&&(e.reminderMinutes==null||(Number.isInteger(e.reminderMinutes)&&e.reminderMinutes>=0&&e.reminderMinutes<=10080&&!!e.time&&e.type!=='sticker'))&&(e.durationMinutes==null||(Number.isInteger(e.durationMinutes)&&e.durationMinutes>=1&&e.durationMinutes<=10080&&!!e.time))&&Array.isArray(e.images)&&e.images.every(i=>typeof i==='string'&&/^data:image\/(png|jpeg|webp|gif);base64,/.test(i));}
$('restore-file').onchange=async e=>{if((typeof googleSyncBusy!=='undefined'&&googleSyncBusy)||window.calendarDeviceBusy?.()){status('Wait for sync before restoring.');e.target.value='';return;}const f=e.target.files[0];e.target.value='';if(!f)return;try{const data=JSON.parse(await f.text());if(data.version!==1||!Array.isArray(data.events)||!data.events.every(validItem))throw new Error('This is not a valid Star Calendar backup.');if(!confirm('Restore '+data.events.length+' events? This merges backup events with existing events. Matching events are replaced.'))return;window.calendarDevicePause?.();await write(store=>data.events.forEach(item=>store.put(item)));events=await readAll();render();status('Calendar backup restored.');checkReminders();if(typeof queueWindowsSync==='function')queueWindowsSync();if(typeof queueGoogleSync==='function')queueGoogleSync();}catch(err){status(err.message||'Could not restore backup.');}};
// Stickers are separate records in the same database, so old backups still work.
const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
function setStickerMode(on){stickerMode=on;$('sticker-hint').hidden=!on;$('add-sticker').classList.toggle('active',on);$('add-sticker').setAttribute('aria-pressed',String(on));$('calendar-grid').classList.toggle('placing-sticker',on);}
$('add-sticker').onclick=()=>{if(ready){clearStickerSelection();setStickerMode(!stickerMode);}};
$('cancel-sticker').onclick=()=>setStickerMode(false);
$('calendar-grid').addEventListener('click',ev=>{if(!stickerMode)return;const cell=ev.target.closest('.day');if(!cell)return;ev.preventDefault();ev.stopImmediatePropagation();stickerDate=cell.dataset.date;setStickerMode(false);$('sticker-file').click();},true);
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
 }catch(err){status(err.message||'Could not add sticker.');}finally{stickerSaving=false;}
}
function syncStickerSelection(){document.querySelectorAll('.sticker').forEach(el=>el.classList.toggle('selected',el.dataset.stickerId===selectedSticker));}
function clearStickerSelection(){selectedSticker=null;syncStickerSelection();}
function selectSticker(id){selectedSticker=id;syncStickerSelection();}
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
async function persistSticker(item){
 try{await write(store=>store.put(item));events=events.map(e=>e.id===item.id?item:e);render();status('Sticker saved · Rotation: '+rotationDegrees(item.rotation)+'°');}
 catch(err){render();status('Could not save the sticker. Please try again.');}
}
function stickerCard(item){
 const el=element('div','sticker');el.dataset.stickerId=item.id;el.tabIndex=0;el.setAttribute('role','group');el.setAttribute('aria-label','Image sticker. Use arrow keys to move, plus or minus to resize, R to rotate.');if(item.id===selectedSticker)el.classList.add('selected');positionSticker(el,item);
 const img=element('img');img.src=item.images[0];img.alt='Calendar sticker';img.draggable=false;
 const remove=element('button','sticker-remove','×');remove.type='button';remove.title='Delete sticker';remove.setAttribute('aria-label','Delete sticker');
 const resize=element('button','sticker-resize','');resize.type='button';resize.title='Drag to resize';resize.setAttribute('aria-label','Resize sticker; drag corner or use plus and minus keys');
 const rotate=element('button','sticker-rotate','↻');rotate.type='button';rotate.title='Drag to rotate freely, or click to rotate 45°';rotate.setAttribute('aria-label','Rotate sticker; drag to rotate, click to turn 45 degrees');
 const angleLabel=element('span','sticker-angle',rotationDegrees(item.rotation)+'°');
 el.append(img,remove,resize,rotate,angleLabel);updateRotationLabel(el,item);
 rotate.addEventListener('click',ev=>{ev.stopPropagation();if(ev.detail===0)persistSticker({...item,rotation:normalizeRotation((item.rotation||0)+45)}).then(()=>document.querySelector('.sticker.selected .sticker-rotate')?.focus({preventScroll:true}));});
 el.addEventListener('click',ev=>{ev.stopPropagation();selectSticker(item.id);});
 el.addEventListener('focusin',()=>selectSticker(item.id));
 remove.addEventListener('pointerdown',ev=>ev.stopPropagation());
 remove.addEventListener('click',async ev=>{ev.stopPropagation();if(!confirm('Delete this sticker?'))return;try{await write(store=>store.delete(item.id));events=events.filter(e=>e.id!==item.id);selectedSticker=null;render();status('Sticker deleted.');}catch{status('Could not delete sticker.');}});
 el.addEventListener('pointerdown',ev=>{if(ev.target===remove||stickerMode||ev.button!==0)return;ev.stopPropagation();ev.preventDefault();el.focus({preventScroll:true});selectSticker(item.id);startStickerGesture(ev,el,item,ev.target===resize?'resize':ev.target===rotate?'rotate':'move');});
 el.addEventListener('keydown',ev=>{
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
function startStickerGesture(ev,el,item,mode){
 const x0=ev.clientX,y0=ev.clientY,rect=el.getBoundingClientRect(),layer=el.parentElement,area=layer.getBoundingClientRect();
 const next={...item};let moved=false,ghost=null;const pointer=ev.pointerId;
 const cx=rect.left+rect.width/2,cy=rect.top+rect.height/2;const angle=(x,y)=>Math.atan2(y-cy,x-cx)*180/Math.PI;const startAngle=angle(x0,y0);
 el.setPointerCapture(pointer);
 const move=e=>{
  if(e.pointerId!==pointer)return;
  const dx=e.clientX-x0,dy=e.clientY-y0;if(!moved&&Math.abs(dx)+Math.abs(dy)<4)return;moved=true;
  if(mode==='rotate'){next.rotation=normalizeRotation((item.rotation||0)+angle(e.clientX,e.clientY)-startAngle);positionSticker(el,next);}
  else if(mode==='resize'){next.w=clamp(item.w+dx/area.width,.12,1-item.x);next.h=clamp(item.h+dy/area.height,.12,1-item.y);positionSticker(el,next);}
  else{
   if(!ghost){ghost=element('img','sticker-ghost');ghost.src=item.images[0];ghost.style.width=rect.width+'px';ghost.style.height=rect.height+'px';ghost.style.transform='rotate('+normalizeRotation(item.rotation||0)+'deg)';document.body.append(ghost);el.classList.add('dragging');}
   ghost.style.left=rect.left+dx+'px';ghost.style.top=rect.top+dy+'px';
   document.querySelectorAll('.sticker-drop').forEach(d=>d.classList.remove('sticker-drop'));
   document.elementFromPoint(e.clientX,e.clientY)?.closest('.day')?.classList.add('sticker-drop');
  }
 };
 const cleanup=()=>{el.removeEventListener('pointermove',move);el.removeEventListener('pointerup',end);el.removeEventListener('pointercancel',cancel);el.removeEventListener('lostpointercapture',cancel);ghost?.remove();el.classList.remove('dragging');document.querySelectorAll('.sticker-drop').forEach(d=>d.classList.remove('sticker-drop'));};
 const cancel=()=>{cleanup();positionSticker(el,item);};
 const end=e=>{if(e.pointerId!==pointer)return;
  if(moved&&mode==='move'){
   const target=document.elementFromPoint(e.clientX,e.clientY)?.closest('.day');
   if(target){const a=target.querySelector('.sticker-layer').getBoundingClientRect();next.date=target.dataset.date;next.x=clamp((rect.left+e.clientX-x0-a.left)/a.width,0,1-next.w);next.y=clamp((rect.top+e.clientY-y0-a.top)/a.height,0,1-next.h);}
   else{cleanup();positionSticker(el,item);return;}
  }
  cleanup();if(mode==='rotate'&&!moved){next.rotation=normalizeRotation((item.rotation||0)+45);positionSticker(el,next);}if(moved||mode==='rotate')persistSticker(next);
 };
 el.addEventListener('pointermove',move);el.addEventListener('pointerup',end);el.addEventListener('pointercancel',cancel);el.addEventListener('lostpointercapture',cancel);
}
document.addEventListener('click',ev=>{if(!ev.target.closest('.sticker')&&!ev.target.closest('#add-sticker'))clearStickerSelection();});
document.addEventListener('keydown',ev=>{if(ev.key==='Escape'){setStickerMode(false);clearStickerSelection();}});

render();
(async()=>{try{db=await openDB();events=await readAll();ready=true;render();status('Ready • Events are saved on this device.');if(typeof checkReminders==='function')checkReminders();}catch(err){status('Unable to open local storage. Try opening the calendar in a regular browser window.');}})();
