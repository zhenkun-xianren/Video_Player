// Hand, cuff and arm enter a curl on one side and leave on that side.
// A depth request can be fulfilled only in a clear interval. Each bit
// belongs to a physical curl (0..6) or one of the two underlying masses.
;(function(global){
'use strict'
const node=typeof module==='object'
const cover=node?require('./curl-cover.json'):global.QG_CURL_COVER
const skin=node?require('./skin.js'):global.QigongSkin
const thresholds=[.32,.10,.43,.32,.10,.42,.50,.79,.79]
const extra=new WeakMap()
function mask(d){
 let m=0
 for(let i=0;i<thresholds.length;i++)if(d>=thresholds[i])m|=1<<i
 return m
}
function request(q){
 const d=q.hairDepth
 return {R:mask(d.R),L:mask(d.L)}
}
function resolve(q){return q.pose.curlOrder||request(q)}
function overlap(model,q,points,bodies,cells){
 if(!extra.has(model))extra.set(model,cover.extra.map(p=>skin.pin(model,'head',p)))
 const pins=extra.get(model)
 const busy={R:0,L:0}
 for(let i=0;i<cover.bounds.length;i++){
   const row=cover.bounds[i]
   if(!row.length)continue
   const pt=i<points.length?points[i]:pins[i-points.length](q)
   const x=pt[0],y=pt[1],list=cells.get(Math.floor(x/48)+Math.floor(y/48)*1024)
   if(!list)continue
   for(let j=0;j<row.length;j+=2){
     const bit=row[j],margin=row[j+1]*1.18+7
     for(const k of list){
       const s=bodies[k]
       if(busy[s.side]&bit)continue
       const r=margin+s.r,u=x-s.a[0],v=y-s.a[1]
       let sq
       if(s.a===s.b)sq=u*u+v*v
       else{
         const dx=s.b[0]-s.a[0],dy=s.b[1]-s.a[1]
         const t=Math.max(0,Math.min(1,(u*dx+v*dy)/(dx*dx+dy*dy+1e-8)))
         sq=(u-t*dx)**2+(v-t*dy)**2
       }
       if(sq<r*r)busy[s.side]|=bit
     }
   }
 }
 return busy
}
function advance(q,busy,prev){
 const desired=request(q)
 const state={busy,desired,trail:[busy,...(prev?.trail||[]).slice(0,5)]}
 for(const side of ['R','L']){
   const hold=state.trail.reduce((m,r)=>m|r[side],0)
   const current=prev?.[side]??desired[side]
   state[side]=current&hold|desired[side]&~hold
 }
 return state
}
// Resolve contact on the same side used by the compositor. When a
// blocked request pushes against the strand, stop at its near surface.
function limit(depth,z,id,order,side){
 if(!order)return depth
 return order[side]&(1<<cover.labels[id])?Math.max(depth,z+.04):Math.min(depth,z-.04)
}
const api={mask,resolve,overlap,advance,limit,request}
if(node)module.exports=api
else global.QigongCurlOrder=api
})(globalThis)
