// Contacts in 480 x 720 portrait coordinates. R means the character's
// right side. The foreground forearm passes in front of the short scarf;
// its upper sleeve touches the scarf, its cuff can touch the skirt.
;(function(global){
'use strict'
const posture=typeof module==='object'?require('./posture.js'):global.QigongPosture
const skin=typeof module==='object'?require('./skin.js'):global.QigongSkin
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x))
// C1 positive part, an upper bound on max(x,0) in the contact band.
const ramp=(x,w)=>x<=-w?0:x>=w?x:(x+w)**2/(4*w)
// Relative mobilities of the free ends, the lining and the heavier hem.
// Two surfaces share the reaction at the narrow gap beside the skirt.
const groups=[
 {bones:{frontRibbon:.38,shortFold:1,shortTip:1},dir:[-1,.15],limit:14,w:24},
 {bones:{tuckTorso:1,tuckPelvis:1,pleatR:.48},dir:[.74,.68],limit:9,w:25},
 {bones:{longFold:1,longTip:.74,pleatL:-.32},dir:[1,0],limit:8,w:19},
 {bones:{longTip:1},dir:[1,0],limit:26,w:18}
]
const cache=new WeakMap()
function bind(model){
 if(cache.has(model))return cache.get(model)
 // Measure the exact displacement per unit bone translation with the
 // same barycentric interpolation as the rendered material point.
 const fields=groups.map(({bones})=>new Proxy({},{
   get:(_,key)=>[0,0,0,0,bones[key]||0,0]
 }))
 function mark(pt,layer='coat'){
   const pin=skin.pin(model,layer,pt)
   return {pin,gain:fields.map(field=>pin(field)[0])}
 }
 const rules=[]
 function sleeve(group,point,radius){
   rules.push({group,probe:mark(point),margin:radius,band:1.4})
 }
 function pair(group,a,b,margin,layer){
   rules.push({group,probe:mark(b),edge:mark(a,layer),margin,band:group===2 ? .18 : 1})
 }
 sleeve(0,[122,262],21.5)
 sleeve(0,[120,274],22)
 sleeve(0,[125,289],21)
 sleeve(1,[177,324],26.5)
 sleeve(1,[170,333],26)
 sleeve(1,[164,342],25)
 // Facing edges of the hem and long scarf share one painted layer.
 // Preserve their order, even when a turn compresses the whitespace.
 pair(2,[351,356],[360,356],8)
 pair(2,[353,362],[360,362],6.35)
 pair(2,[350,368],[360,368],8.8)
 pair(2,[343,380],[359,380],13.7)
 pair(3,[278,448],[308,448],14,'legs')
 pair(3,[272,464],[303,464],14,'legs')
 pair(3,[271,510],[302,510],14,'legs')
 cache.set(model,rules)
 return rules
}
function nearest([x,y],[a,b],[c,d]){
 const u=c-a,v=d-b
 const s=clamp(((x-a)*u+(y-b)*v)/Math.max(1e-9,u*u+v*v),0,1)
 return [a+s*u,b+s*v]
}
function measure(model,q){
 const [shoulder,elbow,cuff]=q.points.slice(2)
 return bind(model).map(({group,probe,edge,margin,band})=>{
   const pt=probe.pin(q)
   const other=edge?edge.pin(q):group===0?nearest(pt,shoulder,elbow):nearest(pt,elbow,cuff)
   const dx=pt[0]-other[0],dy=pt[1]-other[1]
   const gap=edge?dx:Math.hypot(dx,dy,posture.clearance(q.pose))
   const [u,v]=groups[group].dir
   // Project along the outward normal of the capsule. The distance to a
   // convex capsule can only increase faster than this supporting plane.
   const slope=edge?1:(u*dx+v*dy)/Math.max(1e-9,gap)
   const gain=(probe.gain[group]-(edge?edge.gain[group]:0))*slope
   const shared=group===3?probe.gain[2]:0
   return {group,pt,other,gap,margin,band,gain,shared}
 })
}
function required(rows,soft){
 const target=groups.map(()=>0)
 for(const {group:i,gap,margin,band,gain,shared} of rows){
   if(gain<=0)continue
   const extra=soft?band:0
   // Resolve the facing edges first. Their displacement already moves the
   // long tail away from the leg, so only project the remaining deficit.
   const amount=ramp(margin+extra-gap-shared*target[2],band)/gain
   target[i]=Math.min(groups[i].limit,Math.max(target[i],amount))
 }
 return target
}
// Predict compression at 120 Hz. Retain velocity on interruptions so a
// lifted sleeve can release the cloth instead of resetting its shape.
function simulator(model,hz,seed){
 const x=seed?seed.origin.pressure.slice():groups.map(()=>0)
 const v=x.map((a,i)=>seed?(a-seed.prev.pressure[i])/seed.dt:0)
 return q=>{
   const target=required(measure(model,q),true)
   for(const [i,{w,limit}] of groups.entries()){
     v[i]+=((target[i]-x[i])*w*w-1.65*w*v[i])/hz
     x[i]=clamp(x[i]+v[i]/hz,0,limit)
     if(x[i]===0||x[i]===limit)v[i]=0
   }
   return x.slice()
 }
}
// Project again after the breathing and cut overlays. Only translate the
// compliant bones, leaving the collar, skeleton and hand targets intact.
function solve(model,q){
 if(q.pose.collision===false)return {values:groups.map(()=>0),contacts:[]}
 const rows=measure(model,q),floor=required(rows,false)
 const values=groups.map(({limit},i)=>{
   const held=q.pose.pressure?.[i]||0
   const d=floor[i]>0&&held>0?Math.min(.7,held,floor[i]):0
   return clamp(d?held+ramp(floor[i]-held,d):Math.max(held,floor[i]),0,limit)
 })
 for(const [i,{bones,dir:[u,v]}] of groups.entries()){
   for(const [key,weight] of Object.entries(bones)){
     const amount=weight*values[i]
     if(!amount)continue
     const m=q[key].slice()
     m[4]+=u*amount;m[5]+=v*amount;q[key]=m
   }
 }
 const contacts=[]
 rows.forEach(({group,margin,gap},i)=>{
   if(gap<margin)contacts.push({group,point:bind(model)[i].probe.pin(q),depth:margin-gap})
 })
 return {values,contacts}
}
const api={simulator,solve,measure}
if(typeof module==='object')module.exports=api
else global.QigongCollision=api
})(globalThis)
