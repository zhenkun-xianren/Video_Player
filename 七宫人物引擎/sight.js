// Attention in portrait coordinates. The eyes take the target first.
// Head and torso independently store position and velocity across cuts.
;(function(global){
'use strict'
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x))
const ease=x=>(x=clamp(x),x*x*(3-2*x))
function direction(x,y){
 const n=Math.max(1,Math.hypot(x,y))
 return [x/n,y/n]
}
// Hand contacts use the fitted hand, not a second keyframed approximation.
// A directed look can also be authored without a hand or expression.
function target(p,ray){
 const x=p.sightX||0,y=p.sightY||0,w=ease(Math.hypot(x,y)/.48)
 const [a,b]=ray||[0,0]
 const scale=.64*(1-w)
 return direction(x+scale*a,y+scale*b)
}
function simulator(hz,seed){
 let state=seed?.origin.sightFlow?.slice()||Array(8).fill(0)
 const h=1/hz,rates=[18,18,12,12],decay=rates.map(w=>Math.exp(-w*h))
 function step(x,y){
   // A short glance has little time to recruit the body. The support
   // leg only follows once the head has actually turned far enough.
   const gain=ease((Math.hypot(state[0],state[1])-.21)/.52)
   const goal=[x,y,gain*state[0],gain*state[1]],next=[]
   for(let i=0;i<4;i++){
     const z=state[i]-goal[i],v=state[i+4],k=v+rates[i]*z
     next[i]=goal[i]+(z+h*k)*decay[i]
     next[i+4]=(v-h*rates[i]*k)*decay[i]
   }
   return state=next
 }
 return {step,get state(){return state}}
}
function apply(model,p){
 if(!p.sightFlow)return p
 const manual=p.tracking,weight=p.look?.[2]||0
 const from=p.sightFlow
 const axis=i=>from[i]*(1-weight)+(manual?.[i]||0)
 const hx=axis(0),hy=axis(1),tx=axis(2),ty=axis(3)
 if(!(hx||hy||tx||ty))return p
 // A stage reach already owns the head and weight; a viewer override
 // may still turn the head without disturbing the hand's anchor.
 const room=1-(1-weight)*(p.attention?.[2]||0)
 const face=room*(1-.65*Math.max(p.Bear||0,p.Bchin||0))
 const spine=room/(1+(p.lean/12)**2+(p.turn/7)**2)
 const feet=spine*(1-ease(Math.abs(p.stride||0)*2.5))
 const out={...p}
 const add=(key,delta)=>{out[key]=clamp(p[key]+delta,...model.limits[key])}
 out.followYaw=hx*face
 add('tilt',5.9*hx*face)
 add('bow',5.1*hy*face)
 add('turn',5.8*tx*spine)
 add('lean',8.8*tx*spine)
 add('weight',4.1*tx*feet)
 add('roll',1.35*tx*feet)
 add('drop',2.15*ty*feet)
 return out
}
// Filter pointer motion on the same fixed clock as the skeletal solver.
// A paused character can still look around. No camera input is used.
function preview(){
 const hz=120
 let current=[0,0,0],goal=[0,0,0],carry=0,filter=simulator(hz),moving=false
 function aim(x,y,weight=1){
   const [a,b]=direction(x,y)
   if(Math.hypot(a-goal[0],b-goal[1])<.0003&&weight===goal[2])return
   goal=[a,b,weight];moving=true
 }
 function advance(dt){
   if(!moving||!(dt>0))return
   carry+=Math.min(dt,2)*hz
   const n=Math.floor(carry+1e-9)
   carry-=n
   for(let i=0;i<n;i++){
     const u=-Math.expm1(-31/hz)
     current=current.map((v,j)=>v+u*(goal[j]-v))
     const [x,y,w]=current
     const state=filter.step(x*w,y*w)
     if(current.every((v,j)=>Math.abs(v-goal[j])<.0001)&&state.slice(4).every(v=>Math.abs(v)<.00025)){
       current=goal.slice();moving=false;carry=0
       if(!goal[2]||(!goal[0]&&!goal[1]))filter=simulator(hz)
       break
     }
   }
 }
 return {aim,advance,
   reset(){current=goal=[0,0,0];carry=0;moving=false;filter=simulator(hz)},
   get moving(){return moving},get value(){return current.slice()},get flow(){return filter.state.slice()}}
}
const api={target,simulator,apply,preview}
if(typeof module==='object')module.exports=api
else global.QigongSight=api
})(globalThis)
