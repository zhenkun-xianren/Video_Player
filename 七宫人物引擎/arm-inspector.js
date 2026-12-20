// Offline-only instrumentation. The normal desktop player only runs
// the solver. Angles are read from the same final pose as the artwork.
;(function(global){
'use strict'
const {describe}=global.QigongArmLimits
const visible=c=>Math.round(c.before*10)!==Math.round(c.after*10)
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
 const reroute=document.createElement('button'),space=document.createElement('small')
 reroute.type='button';reroute.className='avoidSeek';space.className='armSpace'
 root.insertBefore(space,help)
 const readout=document.createElement('small')
 readout.className='depthReadout';readout.hidden=true
 root.insertBefore(readout,space)
 const hair=document.createElement('small')
 hair.className='hairReadout';hair.hidden=true;root.insertBefore(hair,space)
 const guard=document.createElement('small')
 guard.className='curlGuard';guard.hidden=true;root.insertBefore(guard,space)
 let current,peak,last,avoidance,info,depth,curls,order
 reroute.onclick=()=>{if(avoidance)jump(avoidance.time)}
 const label=kind=>kind==='pair'?'双臂让位':'躯干避让'
 function update(){
   if(!current)return
   const rows=['R','L'].flatMap(s=>current[s].changes.filter(visible))
   const active=Math.max(info.body,info.pair)>.1
   const statusText=info.blocked?'固定落点冲突':active?label(info.pair>info.body?'pair':'body'):'当前姿势正常'
   const msg=rows.length?'已调整 '+rows.map(describe).join(' · '):statusText
   if(last!==msg){
     status.textContent=msg;root.dataset.active=String(!!rows.length||active||info.blocked);last=msg
   }
   if(!root.open)return
   const state=x=>x>=.75?'身后':x>=.55?'绕向背后':x>=.29?'身侧':'身前'
   readout.hidden=!depth.R&&!depth.L
   if(!readout.hidden)readout.textContent=['R','L'].map(k=>(k==='R'?'右臂':'左臂')+' · '+state(depth[k])+' '+Math.round(100*depth[k])+'%').join('　')
   hair.hidden=!curls
   if(curls)hair.textContent='目标 · '+['R','L'].map(k=>(k==='R'?'右臂':'左臂')+' · '+(curls[k]<.06?'发前':curls[k]>.68?'发后':'发束间')+' '+Math.round(100*curls[k])+'%').join('　')
   const locked=['R','L'].filter(k=>order?.desired&&((order[k]^order.desired[k])&order.busy[k]))
   guard.hidden=!locked.length
   if(locked.length)guard.textContent=locked.map(k=>k==='R'?'右臂':'左臂').join('、')+'与发束重叠，暂时保持原有前后位置'
   const values=['body','pair'].filter(k=>info[k]>.1).map(k=>label(k)+' '+info[k].toFixed(1)+'°')
   if(info.pair>.1&&Number.isFinite(info.gapBefore)&&Number.isFinite(info.gap))
     values.push('轮廓间距 '+info.gapBefore.toFixed(1)+' → '+info.gap.toFixed(1)+' px')
   space.textContent=values.join(' · ')
   space.hidden=!values.length
   for(const side of ['R','L'])for(const [key,el]of cells[side]){
     const a=current[side],value=key==='elbow'&&a.projected&&a.elbow>180?360-a.elbow:a[key]
     const name={shoulder:'肩',elbow:'肘',wrist:'腕'}[key]
     el.textContent=name+' '+Math.round(value)+'°'+(key==='elbow'&&a.projected&&a.elbow>180?' *':'')
     el.classList.toggle('changed',a.changes.some(c=>c.key===key&&visible(c)))
   }
 }
 root.ontoggle=update
 seek.onclick=()=>{if(peak)jump(peak.time)}
 return {
   pose(q){current=q.armLimits;info=q.avoidance;depth=q.armDepth;curls=q.hairDepth;order=q.curlOrder;update()},
   review(check){
     avoidance=check?.avoidance
     if(avoidance){
       reroute.textContent='定位最大避让 · '+avoidance.time.toFixed(2)+' s · '+label(avoidance.kind)
       root.insertBefore(reroute,space)
     }else reroute.remove()
     peak=check?.peak&&visible(check.peak)?check.peak:null
     seek.hidden=!peak
     seek.textContent=peak?'定位最大调整  ·  '+peak.time.toFixed(2)+' s  ·  '+describe(peak):''
   }
 }
}
global.QigongArmInspector={setup}
})(globalThis)
