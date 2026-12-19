// Offline-only instrumentation. The normal desktop player only runs
// the solver. Angles are read from the same final pose as the artwork.
;(function(global){
'use strict'
const {describe}=global.QigongArmLimits
function setup($,id,jump){
 const root=$(id+'Joints'),summary=document.createElement('summary')
 const title=document.createElement('strong'),status=document.createElement('span')
 title.textContent='关节检查';summary.append(title,status)
 const grid=document.createElement('div'),cells={}
 grid.className='jointTable'
 for(const side of ['R','L']){
   const label=document.createElement('b')
   label.textContent=side==='R'?'右臂':'左臂'
   grid.append(label)
   cells[side]=['shoulder','elbow','wrist'].map(key=>{
     const el=document.createElement('span');grid.append(el);return [key,el]
   })
 }
 const seek=document.createElement('button'),help=document.createElement('small')
 seek.type='button';seek.hidden=true
 help.textContent='显示画面中的投影角度。* 表示前臂从身体前方交叉经过。'
 root.append(summary,grid,seek,help)
 let current,peak,last
 function update(){
   if(!current)return
   const rows=['R','L'].flatMap(s=>current[s].changes)
   const msg=rows.length?'已调整 '+rows.map(describe).join(' · '):'当前姿势正常'
   if(last!==msg){
     status.textContent=msg;root.dataset.active=String(!!rows.length);last=msg
   }
   if(!root.open)return
   for(const side of ['R','L'])for(const [key,el]of cells[side]){
     const a=current[side],value=key==='elbow'&&a.projected&&a.elbow>180?360-a.elbow:a[key]
     const name={shoulder:'肩',elbow:'肘',wrist:'腕'}[key]
     el.textContent=name+' '+Math.round(value)+'°'+(key==='elbow'&&a.projected&&a.elbow>180?' *':'')
     el.classList.toggle('changed',a.changes.some(c=>c.key===key))
   }
 }
 root.ontoggle=update
 seek.onclick=()=>{if(peak)jump(peak.time)}
 return {
   pose(q){current=q.armLimits;update()},
   review(check){
     peak=check?.peak
     seek.hidden=!peak
     seek.textContent=peak?'定位最大调整  ·  '+peak.time.toFixed(2)+' s  ·  '+describe(peak):''
   }
 }
}
global.QigongArmInspector={setup}
})(globalThis)
