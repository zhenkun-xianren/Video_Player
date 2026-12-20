// B has one continuous hair layer. Sample and displace that same mesh,
// in the final arm frame, without the cutout coordinates of the first rig.
;(function(global){
'use strict'
const skin=typeof module==='object'?require('./skin.js'):global.QigongSkin
const curl=typeof module==='object'?require('./curl-contact.js'):global.QigongCurlContact
const locks=typeof module==='object'?require('./locks.js'):global.QigongLocks
const clamp=x=>Math.max(0,Math.min(x,1))
function ease(t){const u=clamp(t);return u*u*(3-2*u)}
// Head UV, parent along the curl (-1 anchors the root), spring frequency.
// The two sides have different silhouettes, especially the long lower loop.
const {nodes}=curl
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
     const r=1-((x-a)/50)**2-((y-b)/49)**2
     if(r<=0)continue
     const w=r**3*(nodes[i][7]<0?1.3:1)
     row.push(i,w);sum+=w
   }
   if(!sum)continue
   for(let k=1;k<row.length;k+=2)row[k]*=mask/(sum+.38)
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
function sample(model,q,contacts,prior,route){
 const {hair,cloth}=bind(model)
 const state=curl.measure(model,q,hair,prior,contacts,route)
 const edge=cloth.map(line=>line.map(fn=>fn(q)))
 const scale=Math.hypot(q.head[0],q.head[1]),c=q.head[0]/scale,s=q.head[1]/scale
 for(let j=0;j<nodes.length;j++){
   const p=state.points[j],right=nodes[j][0]<240,side=right?'R':'L'
   const line=edge[right?0:1]
   const scarf=pressure(p,line[0],line[1],32)
   const shoulder=Math.max(pressure(p,line[1],line[2],32),
        pressure(p,line[2],line[3],33),pressure(p,line[3],line[4],36))
   const support=.86*(1-(1-.79*shoulder)*(1-.74*scarf))
   const x=state.flow[j*2],y=state.flow[j*2+1]
   // Keep the inertial channels in head space during a turn.
   state.flow[j*2]=c*x+s*y+(right?-1:1)*support*6.4
   state.flow[j*2+1]=c*y-s*x-support*8.2
   state.load[j]=1-(1-state.load[j])*(1-support)
   if(contacts){
     if(scarf>.05)contacts.push({id:j,side,type:'scarf',load:scarf})
     if(shoulder>.05)contacts.push({id:j,side,type:'shoulder',load:shoulder})
   }
 }
 return state
}
function measure(model,q,contacts){return sample(model,q,contacts).load}
function offsets(q,flow,gain){
 const scale=Math.hypot(q.head[0],q.head[1])
 const cos=q.head[0]/scale*gain,sin=q.head[1]/scale*gain
 const field=[]
 for(let i=0;i<flow.length;i+=2){
   const u=flow[i],v=flow[i+1]
   field.push([cos*u-sin*v,sin*u+cos*v])
 }
 return field
}
function simulator(model,hz,seed){
 const x=seed?seed.origin.hairLoad.slice():nodes.map(()=>0)
 const y=seed?.origin.hairFlow?.slice()||Array(2*x.length).fill(0)
 const v=x.map((a,i)=>seed?(a-seed.prev.hairLoad[i])/seed.dt:0)
 const speed=y.map((a,i)=>seed?.prev.hairFlow?(a-seed.prev.hairFlow[i])/seed.dt:0)
 let prior
 const route={current:seed?.origin.curlOrder}
 function step(q){
   // Predict at the previous deflection, without writing into a shared
   // pose. Keep the contact force stable at a resting fingertip.
   const free={...q,hairContact:{offsets:offsets(q,y,.55)}}
   const state=sample(model,free,null,prior,route)
   prior=state
   for(let i=0;i<nodes.length;i++){
     const [,,parent,w]=nodes[i]
     const drive=parent<0?state.load[i]:.77*state.load[i]+.23*x[parent]
     v[i]+=((drive-x[i])*w*w-1.28*w*v[i])/hz
     x[i]+=v[i]/hz
     for(let k=i*2;k<i*2+2;k++){
       const goal=parent<0?state.flow[k]:.78*state.flow[k]+.22*y[2*parent+k%2]
       speed[k]+=((goal-y[k])*w*w-1.47*w*speed[k])/hz
       y[k]+=speed[k]/hz
     }
   }
   return x.slice()
 }
 step.order=()=>route.current
 step.flow=()=>y.slice()
 return step
}
function solve(model,q){
 const p=q.pose,weight=clamp(p.wind||0)
 const contacts=[],bend=Array(7).fill(0)
 if(!weight||p.hairCollision===false)return {contacts,bend}
 // Recheck the actual decorated pose, including wind, loose cuffs,
 // finger overrides and the spring carried over from the previous clip.
 const predicted=p.hairFlow?{...q,hairContact:{offsets:offsets(q,p.hairFlow,weight)}}:q
 const sensed=sample(model,predicted,contacts)
 const flow=sensed.flow.map((x,i)=>p.hairFlow?x*.32+p.hairFlow[i]*.68:x)
 const result={contacts,bend,offsets:offsets(q,flow,weight)}
 q.hairContact=result
 const {hair}=bind(model)
 for(const contact of contacts)contact.point=hair[contact.id](q)
 for(const [i,j] of [3,5,2,12,8,13,15].entries()){
   const load=.32*sensed.load[j]+.68*(p.hairLoad?.[j]??sensed.load[j])
   bend[i]=(i<3?1:-1)*.092*weight*load
 }
 return result
}
function looseHair(model,q){return locks.geometry(q,bind(model).roots)}
const api={bind,nodes,seams,solve,measure,simulator,looseHair}
if(typeof module==='object')module.exports=api
else global.QigongBHair=api
})(globalThis)
