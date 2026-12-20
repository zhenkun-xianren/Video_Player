// B has one continuous hair layer. Sample and displace that same mesh,
// in the final arm frame, without the cutout coordinates of the first rig.
;(function(global){
'use strict'
const skin=typeof module==='object'?require('./skin.js'):global.QigongSkin
const fingers=typeof module==='object'?require('./hand.js'):global.QigongHand
const locks=typeof module==='object'?require('./locks.js'):global.QigongLocks
const clamp=x=>Math.max(0,Math.min(x,1))
function ease(t){const u=clamp(t);return u*u*(3-2*u)}
// Head UV, parent along the curl (-1 anchors the root), spring frequency.
// The two sides have different silhouettes, especially the long lower loop.
const nodes=[
 [142,114,-1,24],[132,148,0,22],[146,187,1,18],
 [98,151,0,20],[76,190,3,17],[91,228,4,14],[42,195,4,15],
 [322,121,-1,24],[312,158,7,22],[304,184,8,20],
 [329,209,9,17],[359,215,10,16],[377,176,7,20],
 [386,196,12,18],[388,242,11,15],[379,264,14,13]
]
// Two short scarf edges followed by the upper slopes of the cape.
const seams=[[[213,156],[194,174],[186,195],[168,215],[143,232]],
             [[283,170],[292,188],[304,204],[310,218],[320,244]]]
const bindings=new WeakMap()
function bind(model){
 if(bindings.has(model))return bindings.get(model)
 // Local, overlapping patches. Zero weight at the ties, forehead, eyes,
 // jaw and roots. Precompute the sparse weights once per atlas.
 for(const vertex of skin.mesh(model,'head').verts){
   const [x,y]=vertex,outer=x<240?184-x:x-286
   const mask=ease(outer/48)*ease((y-71)/69)
   if(!mask)continue
   const row=[]
   let sum=0
   for(let i=0;i<nodes.length;i++){
     const [a,b]=nodes[i]
     const r=1-((x-a)/83)**2-((y-b)/79)**2
     if(r<=0)continue
     row.push(i,r**3);sum+=r**3
   }
   if(!sum)continue
   for(let k=1;k<row.length;k+=2)row[k]*=mask/(sum+.17)
   vertex[4]=row
 }
 const hair=nodes.map(([x,y])=>skin.pin(model,'head',[x,y]))
 const cloth=seams.map(side=>side.map(uv=>skin.pin(model,'coat',uv)))
 const result={hair,cloth,roots:locks.attach(skin,null,model)}
 bindings.set(model,result)
 return result
}
// A brush acts in depth. Use a soft capsule instead of separating the hand
// and hair in the image plane when the hand is supposed to pass in front.
function pressure([x,y],[a,b],[c,d],r){
 const dx=c-a,dy=d-b,t=clamp(((x-a)*dx+(y-b)*dy)/(dx*dx+dy*dy+1e-8))
 const u=x-a-t*dx,v=y-b-t*dy
 return Math.max(0,1-(u*u+v*v)/(r*r))**2
}
function measure(model,q,contacts){
 const {hair,cloth}=bind(model)
 const loads=[]
 for(let i=0;i<2;i++){
   const side=i?'L':'R',limb=i?q.left:q.points.slice(2)
   const [,elbow,wrist,palm]=limb
   const sleeve=q.sleeveContact?.[side]
   const cuff=sleeve?.ring||wrist
   const digits=i?q.leftHand:q.rightHand
   const tips=digits.joints.slice(1).map(f=>fingers.world(model,i?q.handL:q.hand,f.world.at(-1),side))
   const edge=cloth[i].map(pin=>pin(q))
   for(let j=i?7:0;j<(i?nodes.length:7);j++){
     const p=hair[j](q)
     const scarf=pressure(p,edge[0],edge[1],32)
     const shoulder=Math.max(pressure(p,edge[1],edge[2],32),
        pressure(p,edge[2],edge[3],33),pressure(p,edge[3],edge[4],36))
     const arm=pressure(p,elbow,cuff,41)
     const ring=pressure(p,cuff,wrist,34)
     const hand=pressure(p,wrist,palm,34)
     let brush=0
     for(const tip of tips)brush=Math.max(brush,pressure(p,palm,tip,22))
     // Combine adjacent loads without adding the same push twice.
     const near=1-Math.min(1,(q.armDepth?.[side]||0)**2)
     const touch=near*(1-(1-arm)*(1-ring)*(1-hand)*(1-.66*brush))
     const support=1-(1-.79*shoulder)*(1-.74*scarf)
     loads.push(1-(1-touch)*(1-.86*support))
     if(contacts)for(const [type,load] of [['scarf',scarf],['shoulder',shoulder],
         ['arm',near*arm],['cuff',near*ring],['palm',near*hand],['finger',near*brush]]){
       if(load>.05)contacts.push({id:j,side,type,load})
     }
   }
 }
 return loads
}
function simulator(model,hz,seed){
 const x=seed?seed.origin.hairLoad.slice():nodes.map(()=>0)
 const v=x.map((a,i)=>seed?(a-seed.prev.hairLoad[i])/seed.dt:0)
 return q=>{
   const load=measure(model,q)
   // Travel from root to tip. A soft underdamped release keeps moving
   // when the cuff clears the hair. Preserve both samples through cuts.
   for(let i=0;i<nodes.length;i++){
     const [,,parent,w]=nodes[i]
     const drive=parent<0?load[i]:.77*load[i]+.23*x[parent]
     v[i]+=((drive-x[i])*w*w-1.28*w*v[i])/hz
     x[i]+=v[i]/hz
   }
   return x.slice()
 }
}
function solve(model,q){
 const p=q.pose,weight=clamp(p.wind||0)
 const contacts=[],bend=Array(7).fill(0)
 if(!weight||p.hairCollision===false)return {contacts,bend}
 const sensed=measure(model,q,contacts)
 const cos=q.head[0]/Math.hypot(q.head[0],q.head[1]),sin=q.head[1]/Math.hypot(q.head[0],q.head[1])
 const offsets=[],loads=[]
 for(let i=0;i<nodes.length;i++){
   const [x,y]=nodes[i],sign=x<240?-1:1
   const load=weight*(.24*sensed[i]+.76*(p.hairLoad?.[i]??sensed[i]))
   loads.push(load)
   const reach=ease((y-100)/130)
   const u=sign*(7+7*reach)*load,v=-(9+7*reach)*load
   offsets.push([cos*u-sin*v,sin*u+cos*v])
 }
 const result={contacts,bend,offsets}
 q.hairContact=result
 const {hair}=bind(model)
 for(const contact of contacts)contact.point=hair[contact.id](q)
 for(const [i,j] of [3,5,2,12,8,13,15].entries())bend[i]=(i<3?1:-1)*.092*loads[j]
 return result
}
function looseHair(model,q){return locks.geometry(q,bind(model).roots)}
const api={bind,nodes,seams,solve,measure,simulator,looseHair}
if(typeof module==='object')module.exports=api
else global.QigongBHair=api
})(globalThis)
