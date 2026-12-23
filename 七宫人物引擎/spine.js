// Shoulder loads for B, in the character's projected torso frame.
// Right/left always mean the character's right/left. Positive x is screen right.
;(function(global){
'use strict'
const feet=typeof module==='object'?require('./footwork.js'):global.QigongFootwork
const clamp=x=>Math.min(1,Math.max(0,x))
const ease=x=>(x=clamp(x),x*x*(3-2*x))
const soft=(x,limit)=>limit*Math.tanh(x/limit)
// The painted neutral elbows are asymmetric. Ignore their small resting
// elevation, and distinguish spreading the arms from folding them in.
function demand({R:r,L:l}){
 const lift=d=>d.lift*ease((d.lift-.045)/.14)
 const fold=d=>Math.max(0,d.forward-.42*d.reach)
 // An explicit shrug also loads the spine, even with the elbows down.
 // Fade that component out when the raised arm already accounts for it.
 const shrug=d=>.24*(1-d.lift)*Math.tanh((d.rise||0)/3.8)
 const a=lift(l)+shrug(l),b=lift(r)+shrug(r),u=fold(l),v=fold(r)
 const raise=a-b,open=l.reach-r.reach,cross=v-u,back=l.back-r.back
 const reach=open+.82*cross-.38*back
 const gather=.5*(u+v),extend=.5*(a+b)+.34*(l.reach+r.reach)
 // Upper ribs counter-bend under an elevated shoulder. A reaching
 // hand instead carries the chest towards its target. Waist and hips
 // distribute the effort in opposite directions around the support.
 return [
   soft(-3.9*raise+2.65*reach,4.2),
   soft(5.2*gather-4.3*extend,5.2),
   soft(2.55*raise+.85*reach,3),
   soft(1.55*raise-1.55*reach,2),
   soft(-2.9*raise-2.75*reach,3.8)
 ]
}
// Exact critical damping at the simulation clock. The predictor reads
// the previous state, then measures both solved shoulders once. Carry
// position and velocity through a cut, seek or speech hold.
const rates=[30,26,19,15,14]
function simulator(hz,seed){
 const h=1/hz,decay=rates.map(w=>Math.exp(-w*h))
 let current=seed?.origin.spineFlow||Array(2*rates.length).fill(0)
 return {
   get state(){return current},
   step(girdle){
     const target=demand(girdle),next=[]
     for(let i=0;i<rates.length;i++){
       const z=current[i]-target[i],w=rates[i],v=current[i+rates.length],k=v+w*z
       next[i]=target[i]+(z+k*h)*decay[i]
       next[i+rates.length]=(v-w*k*h)*decay[i]
     }
     return current=next
   }
 }
}
// A travelling foot cannot support additional lateral load. Re-evaluate
// the available room at presentation time (also while scrubbing a step).
function support(p,offset){
 const f=feet.support(p)
 return (1-f.hold)*(1-.64*f.push*f.push)/(1+(offset/6.7)**4)
}
// Hinges in world coordinates preserve the original bow, lean and step.
// The lumbar transform touches the pelvis at the hip and the rib cage
// at the lower ribs. Keep the authored waist counter-turn inside it.
function project(model,p,load,original,translate,mul,about,xy){
 // Add a short, authored-clock effort to the damped shoulder response.
 // The support gate below applies to both before solving legs and arms.
 const lead=p.preparation
 const [chest,flex,lumbar,bank,shift]=lead?
   lead.slice(0,5).map((v,i)=>v+p.spineFlow[i]):p.spineFlow
 const j=model.joints,room=support(p,load.weight-model.scarfB.stance.hip)
 const dx=room*shift,roll=room*bank
 const hip=xy(original,j.hip)
 const center=t=>j.hip.map((x,i)=>x+(j.neck[i]-x)*t)
 const joint=center(.47),hinge=xy(original,joint)
 const lower=about(translate(dx,0),hip,lumbar)
 const upper=about(lower,hinge,chest-lumbar)
 const length=joint[1]-j.neck[1],scale=1-flex/length
 const torso=mul(mul(upper,original),[1,0,0,scale,0,joint[1]*(1-scale)])
 const pelvis=about(translate(load.weight+dx,load.drop),j.hip,load.roll+roll)
 const ribs=xy(torso,center(.69))
 const state={chest,flex,lumbar,roll,dx,room,hip:xy(pelvis,j.hip),waist:xy(lower,hinge),
   ribs,sternum:xy(torso,[240,192]),joint}
 return {torso,pelvis,lower,state}
}
function overlay(g,q,xy,model){
 const {hip,waist,ribs,sternum}=q.spine
 const mark=(pts,color)=>{
   g.beginPath()
   for(const pt of pts)g.lineTo(...pt)
   g.lineWidth=5;g.strokeStyle='#361931';g.stroke()
   g.lineWidth=2.6;g.strokeStyle=color;g.stroke()
   for(const pt of pts){
     g.beginPath();g.arc(...pt,3.3,0,2*Math.PI);g.fillStyle=color;g.fill()
     g.lineWidth=1.3;g.strokeStyle='#361931';g.stroke()
   }
 }
 g.save();g.lineJoin=g.lineCap='round'
 mark([q.points[1],sternum,ribs,waist],'#74f4dc')
 const bar=(at,m,r)=>[-r,r].map(d=>[at[0]+d*m[0],at[1]+d*m[1]])
 mark(bar(ribs,q.torso,36),'#74f4dc')
 mark([waist,hip],'#ffafc6')
 mark(['R','L'].map(s=>xy(q.pelvis,model.joints['hip'+s])),'#ffafc6')
 g.restore()
}
const api={demand,simulator,project,overlay,support}
if(typeof module==='object')module.exports=api
else global.QigongSpine=api
})(globalThis)
