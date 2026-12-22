// Daily B. Project both knees between the solved hip sockets and the
// shoe anchors. All calculations use the same 480 x 720 portrait space.
;(function(global){
'use strict'
const xy=([a,b,c,d,u,v],[x,y])=>[a*x+c*y+u,b*x+d*y+v]
const sq=(a,b)=>(a[0]-b[0])**2+(a[1]-b[1])**2
const clamp=x=>Math.max(0,Math.min(1,x))
const ease=x=>(x=clamp(x),x*x*(3-2*x))
const offset=([x,y],dx)=>[x+dx,y]
const cache=new WeakMap()
function axis(h,a){
 const x=a[0]-h[0],y=a[1]-h[1],d=Math.hypot(x,y)
 return {x,y,d,pole:k=>((k[0]-h[0])*y-(k[1]-h[1])*x)/d}
}
function calibration(model){
 const j=model.joints,stance=model.scarfB.stance
 if(!cache.has(stance)){
   const rest={}
   for(const s of ['R','L']){
     const h=offset(j['hip'+s],stance.hip),k=offset(j['knee'+s],stance.knees)
     const a=offset(j['ankle'+s],stance[s].ankle)
     rest[s]={h,k,upper:sq(h,k),lower:sq(k,a),bend:axis(h,a).pole(k)}
   }
   rest.spacing=rest.L.k[0]-rest.R.k[0]
   // B stands slightly off the midpoint of the soles. The painted
   // neutral pose already accounts for that asymmetric support.
   const planted=s=>({toe:offset(j['toe'+s],stance[s].ankle),foot:{lift:0,heel:0}})
   rest.L.load=pressure(j.hip[0]+stance.hip,planted('R'),planted('L'))
   rest.R.load=1-rest.L.load
   cache.set(stance,rest)
 }
 return cache.get(stance)
}
// Support is a pose weight, not a pressure measurement. During toe-off
// the planted shoe takes over before horizontal travel begins.
function pressure(x,r,l){
 const width=Math.max(20,l.toe[0]-r.toe[0])
 const center=clamp((x-r.toe[0])/width)
 const contact=d=>(1-ease(d.foot.lift/2))*(1-.88*d.foot.heel)
 const a=(.18+.64*(1-center))*contact(r)
 const b=(.18+.64*center)*contact(l)
 return b/(a+b)
}
// At a given signed distance from the hip-ankle axis, solve analytically
// for an equal projected scale on both links. This stays continuous at
// full extension and does not switch IK branches near a straight knee.
function place(leg,bend){
 const {hip:h,axis:{x,y,d},rest:{upper:u,lower:v}}=leg
 const ratio=bend/d,delta=v-u
 const t=(u-delta*ratio*ratio)/(u+Math.sqrt(u*v-(delta*ratio)**2))
 return [h[0]+x*t+y*ratio,h[1]+y*t-x*ratio]
}
function pose(leg,weight){
 const {foot,axis,guide,rest}=leg
 const dir=Math.sign(rest.bend)
 // The authored knee remains a directional guide. An unloaded leg
 // folds into the step. The supporting leg lengthens without locking.
 const flex=.42*(dir*axis.pole(guide)-Math.abs(rest.bend))
 // Ease into knee flexion over the entire arc. Contact weight
 // changes faster than a knee can straighten in the last two pixels.
 const yielding=.12+.88*ease(foot.air+foot.heel)
 const extra=5.6*foot.air+3.2*foot.heel+2*(rest.load-weight)*yielding
 const base=Math.abs(rest.bend)
 const z=flex+extra,limit=z<0?base-.8:11
 leg.weight=weight
 leg.bend=dir*(base+limit*Math.tanh(z/limit))
 leg.knee=place(leg,leg.bend)
}
// Keep both painted knees clear during a reversal. Share clearance
// continuously, letting the swinging leg yield first.
function separate(r,l,spacing){
 const gap=l.knee[0]-r.knee[0],zone=2.4
 const deficit=spacing-gap
 if(deficit<=0)return
 const amount=deficit<zone?deficit*deficit/(2*zone):deficit-zone/2
 const room=d=>Math.max(0,Math.abs(d.bend)-.6)
 const cost=d=>room(d)*(.45+1-d.weight)
 const sum=cost(r)+cost(l)
 if(!sum)return
 const right=Math.max(0,amount-room(l),Math.min(room(r),amount*cost(r)/sum))
 for(const [leg,part]of [[r,right],[l,amount-right]]){
   leg.bend-=Math.sign(leg.bend)*Math.min(room(leg),part)
   leg.knee=place(leg,leg.bend)
 }
}
// Transform from B's calibrated neutral thigh, preserving its transverse
// width. Both endpoints land on the same joints used by the calf solver.
function thigh({rest:{h,k},hip,knee}){
 const x=k[0]-h[0],y=k[1]-h[1],u=knee[0]-hip[0],v=knee[1]-hip[1]
 const m=Math.hypot(x,y),n=Math.hypot(u,v)
 const a=(u*x+v*y*m/n)/(m*m),b=(v*x-u*y*m/n)/(m*m)
 const c=(u*y-v*x*m/n)/(m*m),d=(v*y+u*x*m/n)/(m*m)
 return [a,b,c,d,hip[0]-a*h[0]-c*h[1],hip[1]-b*h[0]-d*h[1]]
}
function solve(model,pelvis,out,translate,segment){
 const rest=calibration(model),j=model.joints
 function collect(s){
   const hip=xy(pelvis,j['hip'+s]),shoe=out['shoe'+s]
   const ankle=xy(shoe,j['ankle'+s]),toe=xy(shoe,j['toe'+s])
   return {hip,ankle,toe,rest:rest[s],axis:axis(hip,ankle),foot:out['ground'+s],
     guide:xy(out['knee'+s],j['knee'+s])}
 }
 const R=collect('R'),L=collect('L')
 const w=pressure(xy(pelvis,j.hip)[0],R,L)
 pose(R,1-w);pose(L,w)
 separate(R,L,rest.spacing)
 out.legs={}
 for(const [s,leg]of [['R',R],['L',L]]){
   const {hip,knee,ankle,toe,weight,bend,guide}=leg
   const k=j['knee'+s],dx=knee[0]-k[0],dy=knee[1]-k[1]
   out['knee'+s]=translate(dx,dy)
   out['shin'+s]=segment(k,j['ankle'+s],dx,dy,out['shoe'+s])
   const flex=Math.atan2(Math.abs(bend)*leg.axis.d,
     (knee[0]-hip[0])*(ankle[0]-knee[0])+(knee[1]-hip[1])*(ankle[1]-knee[1]))*180/Math.PI
   out.legs[s]={hip,knee,ankle,toe,weight,flex,bend,guide,thigh:thigh(leg)}
 }
}
const api={solve,calibration}
if(typeof module==='object')module.exports=api
else global.QigongLegChain=api
})(globalThis)
