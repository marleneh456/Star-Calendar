/* Keep a bottom horizontal control synchronized with the real calendar grid. */
(()=>{
'use strict';
const grid=document.getElementById('calendar-scroll');
const bar=document.getElementById('calendar-scrollbar');
const slider=document.getElementById('calendar-scroll-position');
const left=document.getElementById('calendar-scroll-left');
const right=document.getElementById('calendar-scroll-right');
let max=0;
function update(){
 max=Math.max(0,grid.scrollWidth-grid.clientWidth);
 const visible=max>1;
 bar.hidden=!visible;
 document.body.classList.toggle('has-calendar-scrollbar',visible);
 slider.max=String(Math.max(1,max));
 slider.value=String(Math.min(max,Math.max(0,grid.scrollLeft)));
 slider.style.setProperty('--scroll-thumb',Math.max(4,Math.min(100,100*grid.clientWidth/Math.max(1,grid.scrollWidth)))+'%');
 slider.setAttribute('aria-valuetext',Math.round(max?100*grid.scrollLeft/max:0)+'% from left');
 left.disabled=grid.scrollLeft<=1;
 right.disabled=grid.scrollLeft>=max-1;
}
function move(delta){
 if(max<=1)return false;
 grid.scrollLeft=Math.max(0,Math.min(max,grid.scrollLeft+delta));
 update();return true;
}
slider.addEventListener('input',()=>{grid.scrollLeft=Number(slider.value);update();});
left.addEventListener('click',()=>move(-120));
right.addEventListener('click',()=>move(120));
grid.addEventListener('scroll',update,{passive:true});
document.addEventListener('keydown',e=>{
 if(e.defaultPrevented||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||!['ArrowLeft','ArrowRight'].includes(e.key))return;
 if(document.querySelector('dialog[open]'))return;
 const target=e.target;
 if(target?.closest?.('input:not(#calendar-scroll-position),textarea,select,[contenteditable]:not([contenteditable="false"]),.sticker,[role="slider"]:not(#calendar-scroll-position)'))return;
 if(move(e.key==='ArrowLeft'?-120:120))e.preventDefault();
});
window.addEventListener('resize',update,{passive:true});
if(window.ResizeObserver){const observer=new ResizeObserver(update);observer.observe(grid);observer.observe(document.getElementById('calendar-grid'));}
update();
})();
