// Short cape and blouse contacts in B's own atlas. Solve after scarf, ear,
// chin and elbow IK. Cloth may yield but cannot move any hand landmark.
;(function(global){
'use strict'
const node=typeof module==='object'
const skin=node?require('./skin.js'):global.QigongSkin
const cache=new WeakMap()
const clamp=x=>Math.max(0,Math.min(1,x))
const ease=(x,a,b)=>{const u=clamp((x-a)/(b-a));return u*u*(3-2*u)}
const positive=(x,w)=>x<=-w?0:x>=w?x:(x+w)*(x+w)/(4*w)
const point=([a,b,c,d,x,y],u,v)=>[a*u+c*v+x,b*u+d*v+y]
// The inner fold, the gold piping, and the free hem in the selected drawing.
const seams={R:[[167,277],[177,246],[141,255]],L:[[309,279],[313,248],[335,262]]}
function pins(model,side){
 if(!cache.has(model))cache.set(model,{})
 const list=cache.get(model)
 return list[side]??=seams[side].map(pt=>skin.pin(model,'coat',pt))
}
function capsule([x,y],[a,b],[c,d],radius){
 const u=c-a,v=d-b
 const along=clamp(((x-a)*u+(y-b)*v)/(u*u+v*v+1e-9))
 const dx=x-a-u*along,dy=y-b-v*along
 return positive(radius-Math.hypot(dx,dy),2)
}
function solveSide(model,q,side){
 const right=side==='R',sign=right?-1:1
 const [shoulder,elbow,wrist]=right?q.points.slice(2):q.left
 const [sx,sy]=shoulder,[ex,ey]=elbow,[wx,wy]=wrist
 const upper=Math.hypot(ex-sx,ey-sy)||1,fore=Math.hypot(wx-ex,wy-ey)||1
 const ux=(ex-sx)/upper,uy=(ey-sy)/upper,fx=(wx-ex)/fore,fy=(wy-ey)/fore
 const free=pins(model,side).map(get=>get(q))
 const [lip,braid,edge]=free
 // A short sleeve threaded through an opening. The elbow lifts the
 // underside of the hem only when it reaches the lip from below.
 const outward=sign*(ex-sx),release=ease(outward,-6,35)
 const travel=positive(lip[1]-ey+6,4)*(.36+.64*release)
 const reach=positive(sign*(ex-lip[0])-3,3)
 const shoulderLoad=capsule(edge,shoulder,elbow,23)
 const press=capsule(braid,elbow,wrist,25)
 const fold=capsule(lip,elbow,wrist,23)
 const lift=49*Math.tanh((travel*.61+reach*.34+shoulderLoad*.32+press*.092+fold*.08)/49)
 const flare=12*Math.tanh((reach*.26+press*.07+fold*.12+shoulderLoad*.33)/12)
 const compact=clamp((press+fold)/32)
 // The proximal bell of the sleeve gathers on the inside of the elbow.
 // A straight elbow leaves no crease. Keep the wrist ring independent.
 const turn=ux*fy-uy*fx,bend=.5*(1-ux*fx-uy*fy)
 const tuck=turn*(2.7+3*bend)
 const sleeve=q['sleeve'+side]
 const hand=right?q.rightHand:q.leftHand
 // A wrist inside a fabric ring of radius 8.5. Project both sides of
 // its capsule 12 px into the sleeve, leaving 1.5 px free travel.
 const angle=hand.cuff*sign*-Math.PI/180
 const shear=12*Math.sin(angle)
 const deflection=positive(shear-1.5,.6)-positive(-shear-1.5,.6)
 const alpha=.43*Math.atan2(deflection,12)
 const a=Math.cos(alpha),b=Math.sin(alpha)
 const dx=-fy*deflection*.24,dy=fx*deflection*.24
 const [m,n,r,s,x,y]=sleeve
 const opening=[a*m-b*n,b*m+a*n,a*r-b*s,b*r+a*s,
   wx+dx+a*(x-wx)-b*(y-wy),wy+dy+b*(x-wx)+a*(y-wy)]
 return {sign,lift,flare,press,fold,compact,tuck,bend,deflection,opening,
   fx,fy,ux,uy,ex,ey,fore,upper}
}
function deform(k,x,y,u,v){
 if(k==='coat'||k==='tailB'){
   const d=x<240?this.R:this.L
   const across=d.sign*(x-240)
   const sail=ease(across,31,108)*(1-ease(across,87,160))*
     ease(y,127,261)*(1-ease(y,283,334))
   if(k==='tailB'){
     const root=ease(across,30,75)*(1-ease(across,100,155))*(1-ease(y,234,338))
     return [u,v-d.lift*.51*root]
   }
   const lining=ease(y,199,287)
   const out=d.flare*(1-.67*lining)+d.lift*(.31-.56*lining)
   return [u+d.sign*sail*out,v-sail*d.lift*(1-.11*lining)]
 }
 const d=this[k.at(-1)],dx=u-d.ex,dy=v-d.ey
 const {ux,uy,fx,fy}=d
 if(k.startsWith('under')){
   const t=1+(dx*ux+dy*uy)/d.upper,n=dy*ux-dx*uy
   const gather=ease(t,.3,.96)
   const shift=gather*(d.tuck*.72-n*(d.compact*.08+.16*d.bend))
   return [u-uy*shift,v+ux*shift]
 }
 const t=(fx*dx+fy*dy)/d.fore,n=fy*-dx+fx*dy
 const elbow=1-ease(t,0,.53),tip=ease(t,.51,.79)
 const shift=elbow*(d.tuck+n*(d.bend*.12-.085*d.compact))
 const drape=4*clamp(t)*(1-clamp(t))*(1-tip)
 const [pu,pv]=point(d.opening,x,y)
 return [u+tip*(pu-u)-fy*shift,
         v+tip*(pv-v)+fx*shift+drape*2.8*fx*fx]
}
function solve(model,q){
 if(q.pose.collision===false)return
 const contact={R:solveSide(model,q,'R'),L:solveSide(model,q,'L'),deform}
 q.sleeveContact=contact
 for(const side of ['R','L']){
   const d=contact[side],mark=pins(model,side)
   const report=(type,point,depth)=>{
     if(depth>.05)q.clothContact.contacts.push({group:4,side,type,point,depth})
   }
   report('hem',mark[0](q),d.lift)
   report('sleeve',mark[1](q),d.press)
   report('cuff',side==='R'?q.points[4]:q.left[2],Math.abs(d.deflection))
 }
}
const api={solve}
if(node)module.exports=api
else global.QigongSleeveContact=api
})(globalThis)
