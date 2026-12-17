// Contact in portrait space. R and L refer to the character. Use positions
// on the actual moving curls and scarf, not the bounding boxes of the layers.
;(function(global){
'use strict'
const skin=typeof module==='object'?require('./skin.js'):global.QigongSkin
const parts=typeof module==='object'?require('./bunches.js').parts:global.QigongBunches.parts
const layout={layers:Object.fromEntries(parts.map(({id,box})=>[id,{box}]))}
const clamp=x=>Math.max(0,Math.min(1,x))
const ease=x=>clamp(x)**2*(3-2*clamp(x))
const xy=([a,b,c,d,u,v],[x,y])=>[a*x+c*y+u,b*x+d*y+v]
function nearest([x,y],[a,b],[c,d]){
 const u=c-a,v=d-b,t=clamp(((x-a)*u+(y-b)*v)/Math.max(1e-8,u*u+v*v))
 return [a+t*u,b+t*v]
}
// A directed support plane keeps curls on the outside of the scarf and
// shoulder even if their 2D projection crosses the edge. The forearm can
// sweep in front, so only a soft brush acts there, without changing sides.
const rules=[
 ['arcR',[101,223],'scarf', [95,242],[136,222], 12,16],
 ['coilR',[145,205],'scarf',[132,224],[177,191], 6,14],
 ['rollR',[167,181],'scarf',[171,195],[197,166], 9,9],
 ['coilR',[144,205],'shoulder',[156,220],[193,198],15,16],
 ['arcR',[97,221],'arm',null,null,31,0],
 ['coilR',[123,197],'arm',null,null,33,0],
 ['coilL',[319,176],'scarf',[300,173],[325,204],11,9],
 ['coilL',[350,229],'shoulder',[310,214],[338,236],11,13],
 ['coilL',[371,236],'arm',null,null,34,0],
 ['loopL',[389,181],'arm',null,null,29,0]
]
// Distribute support over the loose end and its underpaint. Each probe's
// Jacobian is measured once from the actual skin weights, including shared
// roots. Adjacent supports on the same side move in compatible directions.
const supports={
 arcR:{arcRB:.6,arcRC:1,outerR1:.21,outerR2:1,innerR2:.41},
 coilR:{coilRB:.6,coilRC:1,innerR1:.22,innerR2:1,outerR2:.45},
 rollR:{rollRB:.5,rollRC:1,innerR1:.24},
 coilL:{coilLB:.7,coilLC:1,innerL1:.21,innerL2:1,outerL2:.62}
}
const cache=new WeakMap()
function bind(model){
 if(cache.has(model))return cache.get(model)
 const probes=rules.map(([id,uv,type,a,b,margin,band])=>{
   const pin=skin.pin(layout,id,uv),side=id.at(-1)
   let edge
   if(type==='scarf'){
     const start=skin.pin(model,'coat',a),end=skin.pin(model,'coat',b)
     edge=q=>[start(q),end(q)]
   }else if(type==='shoulder'){
     edge=q=>[xy(q['collar'+side],a),xy(q['collar'+side],b)]
   }else edge=q=>side==='R'?[q.points[3],q.points[4]]:[q.left[1],q.left[2]]
   const field=supports[id]
   const gain=type==='arm'?0:pin(new Proxy({},{
     get:(_,key)=>[0,0,0,0,field[key]||0,0]
   }))[0]
   return {id,uv,type,margin,band,edge,pin,field,gain}
 })
 cache.set(model,probes)
 return probes
}
function measure(model,q){
 return bind(model).map(({id,type,margin,band,edge,pin})=>{
   const p=pin(q),[a,b]=edge(q),near=nearest(p,a,b)
   const dx=p[0]-near[0],dy=p[1]-near[1]
   if(type==='arm'){
     const gap=Math.hypot(dx,dy)
     return {id,type,gap,load:clamp(1-gap**2/margin**2)**2}
   }
   const u=b[0]-a[0],v=b[1]-a[1]
   const gap=(dx*v-dy*u)/Math.max(1e-8,Math.hypot(u,v))
   return {id,type,gap,load:ease((margin-gap)/band)}
 })
}
// Store compression and release velocities separately from wind and hair
// inertia. Re-seed at the instant of a cut, including a second interruption.
function simulator(model,hz,seed){
 const x=seed?seed.origin.hairLoad.slice():rules.map(()=>0)
 const v=x.map((a,i)=>seed?(a-seed.prev.hairLoad[i])/seed.dt:0)
 return q=>{
   const sensed=measure(model,q)
   for(let i=0;i<x.length;i++){
     const {type,load}=sensed[i]
     const w=type==='arm'?19:type==='shoulder'?17:15
     v[i]+=((load-x[i])*w*w-1.55*w*v[i])/hz
     x[i]=clamp(x[i]+v[i]/hz)
     if(x[i]===0||x[i]===1)v[i]=0
   }
   return x.slice()
 }
}
// Work on the shared bone matrices so the mesh, fine strand anchors, CPU
// and GPU renderers, and Blender receive exactly the same displacement.
function solve(model,q){
 const p=q.pose,weight=clamp(p.wind||0)
 if(!weight||p.hairCollision===false)return {contacts:[],bend:[0,0,0,0,0,0,0]}
 const sensed=measure(model,q)
 // The fixed-step pass carries momentum. Sample again at the actual wind,
 // breathing and cloth pose, without injecting a discontinuous correction.
 const load=sensed.map(({load},i)=>weight*(.71*(p.hairLoad?.[i]??load)+.29*load))
 const [tail,neck,inner,shoulder,outerArm,wrist,scarf,pad,sleeve,loop]=load
 const soft=(x,m)=>m*Math.tanh(x/m)
 function shift(k,x,y){
   const m=q[k].slice()
   m[4]+=x;m[5]+=y;q[k]=m
 }
 function curl(id,x,y){
   shift(id+'A',x*.13,y*.13)
   shift(id+'B',x*.72,y*.72)
   shift(id+'C',x,y)
 }
 const near=soft(6.8*neck+7.6*shoulder+5.1*wrist,10)
 const far=soft(6.5*pad+6.4*sleeve+3*scarf,9)
 curl('arcR',-4.2*tail-5.6*outerArm-1.1*wrist,-7*tail-4*outerArm-1.2*near/10)
 curl('coilR',-.69*near-2.6*wrist,-.89*near-1.2*wrist)
 curl('rollR',-3.8*inner-1.2*neck,-4.2*inner-1.6*neck)
 curl('coilL',.74*far+3*scarf,-.83*far-2.7*scarf)
 curl('loopL',1.7*sleeve+5*loop,-2.1*sleeve-6.4*loop)
 curl('rollL',2.1*scarf,-2.3*scarf)
 // Share diminishing motion across the underpaint and adjacent curls.
 // Neither the face nor the rigid roots receive a translation.
 for(const [side,sign,core,outer] of [['R',-1,near,tail*5+outerArm*4],['L',1,far,sleeve*5+loop*4]]){
   for(const [i,s] of [0,.26,.56].entries()){
     if(!s)continue
     shift('inner'+side+i,sign*.61*s*core,-.8*s*core)
     shift('outer'+side+i,sign*s*(.32*core+.49*outer),-s*(.31*core+.71*outer))
   }
 }
 // Resolve any remaining inward displacement after the wind and spring
 // passes. Smooth the onset over a few pixels to avoid catching on the edge.
 for(const {gain,field,edge,pin} of bind(model)){
   if(!gain)continue
   const [a,b]=edge(q),[x,y]=pin(q)
   const u=b[0]-a[0],v=b[1]-a[1],len=Math.hypot(u,v)
   const nx=v/len,ny=-u/len
   const depth=(a[0]-x)*nx+(a[1]-y)*ny
   const band=4
   if(depth<=-band)continue
   const lift=depth>=band?depth:(depth+band)**2/(4*band)
   const step=Math.min(19,lift/gain)*weight
   for(const [key,w]of Object.entries(field))shift(key,nx*w*step,ny*w*step)
 }
 const contacts=[]
 sensed.forEach(({id,type,load},i)=>{
   if(load>.05)contacts.push({id,type,point:bind(model)[i].pin(q),load})
 })
 // Each free filament bends at its own links. Positive angles turn
 // clockwise in this coordinate system.
 const bend=[outerArm*.027,.068*tail+.064*outerArm,.055*neck+.03*inner,
   -.03*loop,-.055*scarf,-.05*loop-.044*sleeve,-.07*sleeve-.055*pad]
 return {contacts,bend}
}
const api={bind,measure,simulator,solve}
if(typeof module==='object')module.exports=api
else global.QigongHairContact=api
})(globalThis)
