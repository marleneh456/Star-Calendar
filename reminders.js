'use strict';
// Local reminders run only while the page is open. No server or network is used.
const reminderPresets=['none','0','5','10','15','30','60','120','1440'];
const reminderStorageKey='star-calendar-reminder-state-v1';
const soundStorageKey='star-calendar-reminder-sound-v1';
function storageRead(k,fallback){try{const v=localStorage.getItem(k);return v===null?fallback:JSON.parse(v);}catch{return fallback;}}
function storageWrite(k,v){try{localStorage.setItem(k,JSON.stringify(v));}catch{/* Reminders still work for this open tab. */}}
let reminderRecords=storageRead(reminderStorageKey,{})||{};
let soundEnabled=storageRead(soundStorageKey,false)===true;
let audioContext=null, testAlert=false;
let renderedReminderSignature='';
const activeReminders=new Map();

function populateReminderFields(event){
 const val=event?(Number.isInteger(event.reminderMinutes)?String(event.reminderMinutes):'none'):'30';
 $('event-reminder').value=reminderPresets.includes(val)?val:'custom';
 if(!reminderPresets.includes(val))$('custom-reminder').value=val;
 else $('custom-reminder').value='30';
 populateDuration(eDuration(event));
 refreshReminderFields();
}
function refreshReminderFields(){
 const timed=!!$('event-time').value;
 const custom=$('event-reminder').value==='custom';
 $('event-reminder').disabled=!timed;
 $('custom-reminder-field').hidden=!custom||!timed;
 $('custom-reminder').disabled=!custom||!timed;
 $('custom-reminder').required=custom&&timed;
 $('reminder-help').textContent=timed?'Enter the actual event start above. The reminder is calculated separately.':'Choose an event start time to enable reminders.';
 refreshDurationFields();refreshTimingPreview();
}
$('event-time').addEventListener('input',refreshReminderFields);
$('event-time').addEventListener('change',refreshReminderFields);
$('event-reminder').addEventListener('change',refreshReminderFields);
$('custom-reminder').addEventListener('input',refreshTimingPreview);
$('event-date').addEventListener('input',refreshTimingPreview);
$('event-date').addEventListener('change',refreshTimingPreview);
const durationPresets=['none','15','30','45','60','90','120'];
// Preserve durations synced by the earlier version, but new events have no duration by default.
function eDuration(e){
 if(!e?.time)return null;
 if(Object.hasOwn(e,'durationMinutes'))return Number.isFinite(e.durationMinutes)&&e.durationMinutes>0?Math.round(e.durationMinutes):null;
 return Number.isFinite(e.googleDuration)&&e.googleDuration>0?Math.round(e.googleDuration):null;
}
function populateDuration(minutes){
 const val=minutes===null?'none':String(minutes);
 $('event-duration').value=durationPresets.includes(val)?val:'custom';
 $('custom-duration').value=durationPresets.includes(val)?'30':val;
}
function refreshDurationFields(){
 const timed=!!$('event-time').value,custom=$('event-duration').value==='custom';
 $('event-duration').closest('.duration-field').hidden=!timed;
 $('event-duration').disabled=!timed;
 $('custom-duration-field').hidden=!timed||!custom;
 $('custom-duration').disabled=!timed||!custom;
 $('custom-duration').required=timed&&custom;
}
function readDurationField(){
 if(!$('event-time').value||$('event-duration').value==='none')return null;
 const raw=$('event-duration').value==='custom'?$('custom-duration').value:$('event-duration').value,n=Number(raw);
 return raw.trim()!==''&&Number.isInteger(n)&&n>=1&&n<=10080?n:false;
}
function displayTiming(date,ms){
 const d=new Date(ms),clock=d.toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});
 return key(d)===date?clock:d.toLocaleDateString([],{month:'short',day:'numeric',year:'numeric'})+' · '+clock;
}
function refreshTimingPreview(){
 const preview=$('timing-preview'),date=$('event-date').value,time=$('event-time').value;
 if(!date){preview.hidden=true;return;}
 if(!time){preview.hidden=false;preview.replaceChildren(element('div','','All day · no start or end time'),element('div','timing-notice','Notification: off (set a start time to enable)'));return;}
 const start=eventStart({date,time});
 if(!Number.isFinite(start)){preview.hidden=true;return;}
 const duration=readDurationField(),notice=readReminderField();
 preview.hidden=false;preview.replaceChildren();
 preview.append(element('div','','Starts: '+displayTiming(date,start)));
 if(duration!==null)preview.append(element('div','',duration===false?'Ends: enter a valid duration':'Ends: '+displayTiming(date,start+duration*60000)));
 preview.append(element('div','timing-notice',notice===false?'Notification: enter a valid reminder':notice===null?'Notification: off':'Notification: '+displayTiming(date,start-notice*60000)));
}
$('event-duration').addEventListener('change',()=>{refreshDurationFields();refreshTimingPreview();});
$('custom-duration').addEventListener('input',refreshTimingPreview);
function readReminderField(){
 if(!$('event-time').value||$('event-reminder').value==='none')return null;
 const raw=$('event-reminder').value==='custom'?$('custom-reminder').value:$('event-reminder').value;
 const n=Number(raw);
 return raw.trim()!==''&&Number.isInteger(n)&&n>=0&&n<=10080?n:false;
}

// Separate reminder history prevents repeat notifications on reload.
// A change to date, time, or notice period creates a fresh schedule.
function eventStart(e){const t=String(e.time||'');return new Date(e.date+'T'+(/^\d{2}:\d{2}$/.test(t)?t+':00':t)).getTime();}
function reminderKey(e){return JSON.stringify([e.id,e.date,e.time,e.reminderMinutes]);}
function reminderEligible(e){return e.type!=='sticker'&&Number.isInteger(e.reminderMinutes)&&e.reminderMinutes>=0&&e.reminderMinutes<=10080&&!!e.time&&Number.isFinite(eventStart(e));}
function reminderTransition(e,record,now){
 const start=eventStart(e),due=start-e.reminderMinutes*60000;
 if(record?.state==='dismissed')return 'none';
 if(record?.state==='snoozed')return now>=record.until?'fire':'none';
 if(record?.state==='active')return 'show';
 // Catch up if the browser was throttled; never notify about long-past events.
 if(now>=due&&now<=start+5*60000)return 'fire';
 return 'none';
}
function reminderMessage(e,now=Date.now()){
 const diff=eventStart(e)-now;
 const time=new Date(eventStart(e)).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});
 const min=Math.ceil(diff/60000);
 if(diff>60000)return 'Starts in '+min+' minute'+(min===1?'':'s')+' · '+time;
 if(diff>0)return 'Starts in less than a minute · '+time;
 if(diff>=-60000)return 'Starts now · '+time;
 return 'Started at '+time+'.';
}
function reminderTitle(e){return e.title||e.notes?.slice(0,70)||'Calendar event';}
function saveReminderRecords(){storageWrite(reminderStorageKey,reminderRecords);}
function desktopStatus(){
 const p=$('desktop-notification-status'),b=$('enable-notifications');
 if(!('Notification' in window)){p.textContent='Desktop notifications are not supported in this browser. On-screen reminders still work.';b.disabled=true;return;}
 if(Notification.permission==='granted'){p.textContent='Desktop notifications enabled. On-screen alerts remain available.';b.disabled=true;return;}
 if(Notification.permission==='denied'){p.textContent='Notifications are blocked. Allow them in your browser’s site settings, then reopen the calendar.';b.disabled=true;return;}
 p.textContent='Allow browser notifications to receive desktop alerts while the calendar is open.';b.disabled=false;
}
function desktopAlert(title,body,tag){
 if(!('Notification' in window)||Notification.permission!=='granted')return false;
 try{const n=new Notification('Star Calendar · '+title,{body,tag,renotify:true});n.onclick=()=>{try{window.focus();}catch{}n.close();};return true;}
 catch{return false;}
}
async function prepareAudio(){
 try{
  const Audio=window.AudioContext||window.webkitAudioContext;
  if(!Audio)return false;
  if(!audioContext)audioContext=new Audio();
  if(audioContext.state==='suspended')await audioContext.resume();
  return audioContext.state==='running';
 }catch{return false;}
}
async function playSound(){
 if(!await prepareAudio())return false;
 try{
  const start=audioContext.currentTime;
  [660,880,990].forEach((f,i)=>{
   const tone=audioContext.createOscillator(),volume=audioContext.createGain();
   tone.type='sine';tone.frequency.value=f;tone.connect(volume);volume.connect(audioContext.destination);
   const t=start+i*.19;volume.gain.setValueAtTime(.0001,t);volume.gain.exponentialRampToValueAtTime(.18,t+.025);volume.gain.exponentialRampToValueAtTime(.0001,t+.19);
   tone.start(t);tone.stop(t+.2);
  });return true;
 }catch{return false;}
}
$('reminder-settings').onclick=()=>{desktopStatus();$('reminder-sound').checked=soundEnabled;$('reminder-dialog').showModal();};
$('close-reminder-settings').onclick=()=>$('reminder-dialog').close();
$('enable-notifications').onclick=async()=>{
 try{
  const permission=await Notification.requestPermission();desktopStatus();
  if(permission==='granted'){
   const ok=desktopAlert('Notifications enabled','Your calendar can now send desktop reminders while open.','star-calendar-enabled');
   if(!ok)$('desktop-notification-status').textContent='Permission granted, but this browser could not display the desktop alert. On-screen reminders still work.';
  }else if(permission!=='denied')$('desktop-notification-status').textContent='Permission was not granted. Try again or use on-screen reminders.';
 }catch{$('desktop-notification-status').textContent='Desktop notifications are unavailable here. Try a supported browser on an HTTPS website or use on-screen reminders.';}
};
$('reminder-sound').onchange=async e=>{
 soundEnabled=e.target.checked;storageWrite(soundStorageKey,soundEnabled);
 if(soundEnabled&&!await prepareAudio())status('Sound may be blocked until you interact with the calendar.');
};
$('test-sound').onclick=async()=>{
 soundEnabled=true;$('reminder-sound').checked=true;storageWrite(soundStorageKey,true);
 const ok=await playSound();status(ok?'Reminder sound played.':'Could not play sound. Check browser audio permissions and volume.');
};
document.addEventListener('pointerdown',()=>{if(soundEnabled)prepareAudio();},{passive:true});
document.addEventListener('keydown',()=>{if(soundEnabled)prepareAudio();});
$('test-reminder').onclick=()=>{
 $('reminder-dialog').close();testAlert=true;renderReminderAlerts();desktopAlert('Test reminder','Your event starts in 30 minutes.','star-calendar-test');if(soundEnabled)playSound();
};

function setReminderState(k,state,extra={}){
 reminderRecords[k]={state,...extra};saveReminderRecords();
}
function snoozeReminder(k){
 setReminderState(k,'snoozed',{until:Date.now()+5*60000});activeReminders.delete(k);renderReminderAlerts();status('Reminder snoozed for 5 minutes.');
}
function dismissReminder(k){
 setReminderState(k,'dismissed');activeReminders.delete(k);renderReminderAlerts();status('Reminder dismissed.');
}
function reminderCard(k,e,test=false){
 const card=element('article','reminder-card');card.append(element('span','reminder-kicker','🔔 '+(test?'Test reminder':'Event reminder')),element('h3','',test?'Sample event':reminderTitle(e)));
 const message=element('p','reminder-message',test?'Your event starts in 30 minutes.':reminderMessage(e));
 card.append(message);
 const buttons=element('div','reminder-buttons');
 if(!test){
  const snooze=element('button','','Snooze 5 min');snooze.type='button';snooze.onclick=()=>snoozeReminder(k);buttons.append(snooze);
 }
 const dismiss=element('button','','Dismiss');dismiss.type='button';dismiss.onclick=()=>{if(test){testAlert=false;renderReminderAlerts();}else dismissReminder(k);};buttons.append(dismiss);card.append(buttons);return card;
}
function renderReminderAlerts(){
 const container=$('reminder-alerts');
 const entries=[...activeReminders.entries()];
 const signature=JSON.stringify([testAlert,...entries.map(([k,e])=>[k,e.title,e.notes])]);
 if(signature!==renderedReminderSignature){
  container.replaceChildren(...(testAlert?[reminderCard('',null,true)]:[]),...entries.map(([k,e])=>reminderCard(k,e)));
  renderedReminderSignature=signature;
 }else{
  const cards=[...container.querySelectorAll('.reminder-card')].slice(testAlert?1:0);
  entries.forEach(([,e],i)=>{const label=cards[i]?.querySelector('.reminder-message');if(label){const text=reminderMessage(e);if(label.textContent!==text)label.textContent=text;}});
 }
 container.hidden=!testAlert&&!entries.length;
}
function checkReminders(now=Date.now()){
 if(!ready)return;
 const eligible=events.filter(reminderEligible), liveKeys=new Set(eligible.map(reminderKey));
 let altered=false;
 for(const k of Object.keys(reminderRecords))if(!liveKeys.has(k)){delete reminderRecords[k];altered=true;}
 if(altered)saveReminderRecords();
 activeReminders.clear();
 for(const e of eligible){
  const k=reminderKey(e),action=reminderTransition(e,reminderRecords[k],now);
  if(action==='fire'){
   setReminderState(k,'active');activeReminders.set(k,e);
   if(!storageRead('star-calendar-windows-desktop',false))desktopAlert(reminderTitle(e),reminderMessage(e,now),'star-calendar-'+k);
   if(soundEnabled)playSound();
  }else if(action==='show')activeReminders.set(k,e);
 }
 renderReminderAlerts();
}
// Real timestamps rather than countdown decrements handle throttling and sleep.
setInterval(checkReminders,5000);
window.addEventListener('focus',()=>checkReminders());
document.addEventListener('visibilitychange',()=>{if(!document.hidden)checkReminders();});
window.addEventListener('storage',ev=>{if(ev.key===reminderStorageKey){reminderRecords=storageRead(reminderStorageKey,{})||{};checkReminders();}});
checkReminders();
