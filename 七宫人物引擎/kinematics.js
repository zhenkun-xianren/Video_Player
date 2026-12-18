// Portrait-space kinematics. All angles in the serialized pose are degrees.
// Both arm paths use the same projected length and the same bounded solver.
;(function(global){
'use strict'
const skin=typeof module==='object'?require('./skin.js'):global.QigongSkin
const hand=typeof module==='object'?require('./hand.js'):global.QigongHand
const rad=Math.PI/180
const clamp=(x,lo,hi)=>Math.min(hi,Math.max(lo,x))
const smooth=t=>{t=clamp(t,0,1);return t*t*(3-2*t)}
const add=([x,y],[a,b])=>[x+a,y+b]
const sub=([x,y],[a,b])=>[x-a,y-b]
const rot=([x,y],a)=>[Math.cos(a)*x-Math.sin(a)*y,Math.sin(a)*x+Math.cos(a)*y]
function inverse([a,b,c,d,u,v],[x,y]){
 const inv=1/(a*d-b*c)
 return [((x-u)*d-(y-v)*c)*inv,((y-v)*a-(x-u)*b)*inv]
}
const binds=new WeakMap()
function arms(model){
 if(binds.has(model))return binds.get(model)
 const data={}
 for(const side of ['R','L']){
   const j=model.joints,s=side==='R'?'':'L'
   const shoulder=j['shoulder'+side],elbow=j['elbow'+side],wrist=j['wrist'+side]
   const upper=sub(elbow,shoulder),fore=sub(wrist,elbow)
   const size=Math.hypot(...fore),axis=fore.map(x=>x/size)
   const keys=['upper'+s,'fore'+s,'palm'+s]
   const bounds=keys.map(k=>model.limits[k].map(x=>x*rad))
   const [a,b]=model.arms['depth'+side],limit=(side==='R'?65:82)*rad
   function projection(angle){
     // When the near hand reaches the chin the forearm turns into
     // the picture plane. Preserve the length and the IK derivative.
     // The free hand crosses the body in front of the skirt. Its
     // foreshortening peaks midway and vanishes at both endpoints.
     if(side==='R'&&angle<0){
       const span=-135*rad,t=clamp(angle/span,0,1)
       const depth=(a+12*Math.sin(Math.PI*t)**2)*rad
       const length=model.arms.length*Math.cos(depth)
       const slope=-model.arms.length*Math.sin(depth)*12*rad*Math.PI*Math.sin(2*Math.PI*t)/span
       return {length,slope,delta:axis.map(x=>x*(length-size))}
     }
     const inward=side==='L'&&angle< -12*rad
     const span=inward?-56*rad:limit,delta=inward?10-a:b-a
     const t=clamp((angle+(inward?12*rad:0))/span,0,1),depth=(a+delta*smooth(t))*rad
     const length=model.arms.length*Math.cos(depth)
     const slope=-model.arms.length*Math.sin(depth)*delta*rad*6*t*(1-t)/span
     return {length,slope,delta:axis.map(x=>x*(length-size))}
   }
   function forward([u,f,w],depth=0){
     const e=add(shoulder,rot(side==='L'&&depth?upper.map(x=>x*(1-depth)):upper,u))
     const {length,slope}=projection(f),dir=rot(axis,u+f)
     return {e,b:add(e,dir.map(x=>x*length)),stretch:dir.map(x=>x*slope),angle:u+f+w}
   }
   const neutral=forward([0,0,0])
   data[side]={side,shoulder,elbow,wrist,keys,bounds,projection,forward,neutral}
 }
 binds.set(model,data)
 return data
}
// Damped least squares over upper arm, elbow and wrist. Multiple finger pads
// can share a target surface. Jacobians include derivative of foreshortening.
function fit(chain,pose,targets,weight=1){
 const {keys,bounds,shoulder,forward}=chain
 const base=keys.map(k=>pose[k]*rad),angles=base.slice()
 for(let iter=0;iter<6;iter++){
   const {e,b,stretch,angle}=forward(angles,pose.reachDepthL)
   const A=[[0,0,0],[0,0,0],[0,0,0]],rhs=[0,0,0]
   for(const {offset,target} of targets){
     const point=add(b,rot(offset,angle))
     const [x,y]=point,[dx,dy]=sub(target,point)
     const jx=[shoulder[1]-y,e[1]-y+stretch[0],b[1]-y]
     const jy=[x-shoulder[0],x-e[0]+stretch[1],x-b[0]]
     for(let i=0;i<3;i++){
       rhs[i]+=jx[i]*dx+jy[i]*dy
       for(let j=0;j<3;j++)A[i][j]+=jx[i]*jx[j]+jy[i]*jy[j]
     }
   }
   // Keep the authored elbow branch near a folded or fully extended arm.
   for(let i=0;i<3;i++){
     const penalty=[2.6,1.6,1.4][i]*targets.length
     A[i][i]+=penalty+.05
     rhs[i]+=penalty*(base[i]-angles[i])
   }
   for(let i=0;i<3;i++)for(let j=i+1;j<3;j++){
     const r=A[j][i]/A[i][i]
     for(let k=i+1;k<3;k++)A[j][k]-=r*A[i][k]
     rhs[j]-=r*rhs[i]
   }
   let moved=0
   for(let i=2;i>=0;i--){
     for(let k=i+1;k<3;k++)rhs[i]-=A[i][k]*rhs[k]
     rhs[i]=clamp(rhs[i]/A[i][i],-.115,.115)
     const next=clamp(angles[i]+rhs[i],...bounds[i])
     rhs[i]=next-angles[i];moved+=Math.abs(rhs[i]);angles[i]=next
   }
   if(moved<1e-8)break
 }
 return Object.fromEntries(keys.map((k,i)=>[k,clamp(pose[k]+weight*(angles[i]-base[i])/rad,bounds[i][0]/rad,bounds[i][1]/rad)]))
}
const pins=new WeakMap()
function fingertips(model,chain,digits){
 return model.contact.fingers.map(name=>{
   const finger=digits.joints.find(j=>j.name===name)
   return hand.local(model.hand,[0,0],finger.world.at(-1),chain.side)
 })
}
function anchors(model,chain){
 if(pins.has(model))return pins.get(model)
 const cfg=model.contact,rest=hand.solve(model.hand,cfg.rest,cfg.side)
 const samples=fingertips(model,chain,rest).map(offset=>
   skin.pin(model,cfg.layer,add(chain.neutral.b,offset)))
 pins.set(model,samples)
 return samples
}
// Evaluate contact after body motion, hand overrides and transition blending.
// The activation envelope and distance guard let a free hand pass the collar.
function contact(model,raw,body){
 const cfg=model.contact,chain=arms(model)[cfg.side],collar=body['collar'+cfg.side]
 const {b,angle}=chain.forward(chain.keys.map(k=>raw[k]*rad),raw.reachDepthL)
 const free=hand.solve(model.hand,raw,cfg.side)
 const targets=anchors(model,chain).map(pin=>pin(body))
 const local=targets.map(v=>inverse(collar,v))
 const offsets=fingertips(model,chain,free)
 const error=Math.max(...offsets.map((offset,i)=>Math.hypot(...sub(add(b,rot(offset,angle)),local[i]))))
 const weight=smooth(raw[cfg.channel])*(1-smooth((error-cfg.near)/(cfg.far-cfg.near)))
 if(weight<=0)return {pose:raw,digits:free,targets,weight}
 const pose={...raw}
 for(const [k,x] of Object.entries(cfg.rest))pose[k]+=weight*(1-cfg.give)*(x-pose[k])
 const digits=hand.solve(model.hand,pose,cfg.side)
 const pairs=fingertips(model,chain,digits).map((offset,i)=>({offset,target:local[i]}))
 Object.assign(pose,fit(chain,pose,pairs,weight))
 return {pose,digits,targets,weight}
}
// Estimate arm load shifts relative to the source stance. Use a small
// counter-shift on top of authored weight transfer, leaving both soles planted.
function balance(model,p){
 const tuning=model.balance
 let horizontal=0,lift=0
 for(const chain of Object.values(arms(model))){
   const {neutral,keys,forward}=chain
   const {e,b}=forward(keys.map(k=>p[k]*rad),p.reachDepthL)
   horizontal+=.38*(e[0]-neutral.e[0])+.62*(b[0]-neutral.b[0])
   lift+=neutral.b[1]-b[1]
 }
 const shift=2.1*Math.tanh(-horizontal*tuning.loadArm/2.1)
 const bend=1.1*Math.tanh(lift*tuning.bend/1.1)
 return {weight:shift,roll:shift*tuning.counterRoll,drop:bend}
}
const api={arms,fit,contact,balance}
if(typeof module==='object')module.exports=api
else global.QigongKinematics=api
})(globalThis)
