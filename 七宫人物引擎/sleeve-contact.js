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
 // Blend pressure across the width of the fold. A single line contact
 // has a cusp when a bent arm sweeps directly over the fabric marker.
 const r=Math.hypot(dx,dy),band=radius*.38
 const distance=r>=band?r:(r*r+band*band)/(2*band)
 return positive(radius-distance,3.5)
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
 // A raised forearm compresses the cape at its opening. Resolve the
 // load from the projected upper arm, with a grazing release as it
 // approaches horizontal. An arm hanging down or behind stays covered.
 const raised=ease(outward,12,48)*ease(upper,44,63)*ease(uy,-.08,.57)
 const rise=raised*ease(-fy,-.56,.74)*(1-ease(q.armDepth?.[side]||0,.03,.51))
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
 // As the elbow turns inward to support the opposite arm, the loose
 // upper sleeve hangs out of the side opening instead of going through
 // the vest. The shoulder and elbow stay fixed at the ends of this bow.
 const fullness=right?16*ease(q.pose.Bbrace,.45,1)*ease(ex-sx,-21,5):0
 const ring=[wx+dx-9*(a*fx-b*fy),wy+dy-9*(b*fx+a*fy)]
 return {sign,rise,lift,flare,press,fold,compact,tuck,bend,deflection,opening,fullness,ring,
   fx,fy,ux,uy,ex,ey,fore,upper}
}
// Damped followers at the controller's fixed rate. Position is stored
// relative to the current input so final IK/breathing changes remain live.
// The two free edges are slower than the gathered wrist and sleeve body.
const modes=[[19,.77],[15,.73],[22,.70],[22,.70],[24,.68],[11,.94]]
const stride=modes.length*3
function simulator(model,hz,seed){
 const state=seed?.origin.sleeveFlow?.slice()||[]
 return q=>{
   for(const [i,side] of ['R','L'].entries()){
     const d=solveSide(model,q,side)
     const [x,y]=side==='R'?q.points[4]:q.left[2]
     const goals=[d.lift,d.flare,(d.ex+x)/2,(d.ey+y)/2,d.deflection,d.rise]
     for(let j=0;j<goals.length;j++){
       const k=i*stride+3*j,goal=goals[j],[w,z]=modes[j]
       const lag=(state[k]??0)+((state[k+2]??goal)-goal)
       const speed=state[k+1]??0
       const next=speed-(lag*w*w+speed*2*z*w)/hz
       state[k]=lag+next/hz
       state[k+1]=next
       state[k+2]=goal
     }
   }
   return state.slice()
 }
}
function response(d,flow,i){
 const at=j=>flow?.[i*stride+3*j]||0
 // An ascending arm pushes the lining out immediately. On release,
 // let the outer ruffles coast, capped by the cut of the garment.
 const offset=at(0)
 const lift=offset>0?8*Math.tanh(offset/8):2.4*Math.tanh(offset/2.4)
 // Read the integrated value, including the previous pose at a cut.
 // The rising lining and the blouse share this single damped displacement.
 const opening=i*stride+15
 if(flow?.[opening+2]!==undefined)d.rise=clamp(flow[opening+2]+flow[opening])
 d.trail=lift
 d.flareLag=2.9*Math.tanh(at(1)/3.3)
 // Project the motion perpendicular to the forearm. The sleeve ends
 // stay sewn to the elbow and the moving wrist opening.
 d.sway=3.8*Math.tanh((d.fx*at(3)-d.fy*at(2))/16)
 d.frill=1.6*Math.tanh((at(4)*.56+d.sway*.37)/1.45)
}
function deform(k,x,y,u,v){
 if(k==='coat'||k==='bodice'||k==='tailB'){
   const d=x<240?this.R:this.L
   const across=d.sign*(x-240)
   const sail=ease(across,31,108)*(1-ease(across,87,160))*
     ease(y,127,261)*(1-ease(y,283,334))
   if(k==='tailB'){
     const root=ease(across,30,75)*(1-ease(across,100,155))*(1-ease(y,234,338))
     return [u,v-(d.lift+.57*d.trail)*.51*root]
   }
   const lining=ease(y,199,287)
   const lift=d.lift+d.trail*lining
   const out=d.flare*(1-.67*lining)+lift*(.31-.56*lining)+d.flareLag*lining
   // The neck and the centre bow stay pinned. Gather the lining
   // towards the shoulder, leaving the outside flounce free to swing.
   const opening=ease(across,28,72)*(1-ease(across,94,157))*
     ease(y,152,294)*(1-ease(y,294,366))
   // Only the upper ruffle is shared with the bodice. Leave the belt
   // and satchel on the torso instead of hauling them up with the hem.
   const raise=23*d.rise*opening*(k==='bodice'?1-ease(y,218,284):1)
   return [u+d.sign*(sail*out+.08*raise),v-sail*lift*(1-.11*lining)-raise]
 }
 const d=this[k.at(-1)],dx=u-d.ex,dy=v-d.ey
 const {ux,uy,fx,fy}=d
 if(k.startsWith('under')){
   const t=1+(dx*ux+dy*uy)/d.upper,n=dy*ux-dx*uy
   const gather=ease(t,.3,.96)
   const bell=ease(t,.25,.65)*(1-ease(t,.69,1.08))
   const shift=gather*(d.tuck*.72-n*(d.compact*.08+.16*d.bend))+
     bell*d.fullness*(.32+.68*ease(n,-12,10))
   // The inside of the sleeve hangs below the shoulder-to-elbow
   // axis. Leave the elbow socket fixed under the forearm.
   const puff=ease(t,.24,.75)*(1-ease(t,.82,1.19))
   const fabric=d.sign*16*d.rise*puff*(.26+.74*ease(d.sign*n,-7,10))
   // Taper the underside into the elbow instead of projecting beyond it.
   const amount=ease(d.rise,.04,.66)*ease(uy,.01,.52)
   const along=-.32*d.upper*positive(t-.92,.08)*amount
   return [u-uy*(shift+fabric)+ux*along,v+ux*(shift+fabric)+uy*along]
 }
 const t=(fx*dx+fy*dy)/d.fore,n=fy*-dx+fx*dy
 const elbow=1-ease(t,0,.53),tip=ease(t,.51,.79)
 const drape=4*clamp(t)*(1-clamp(t))*(1-tip)
 const shift=elbow*(d.tuck+n*(d.bend*.12-.085*d.compact))+d.sway*drape
 const ripple=tip*ease(Math.abs(n),9,18)*d.frill*Math.sign(n)
 const [pu,pv]=point(d.opening,x,y)
 return [u+tip*(pu-u)-fy*shift+fx*ripple,
         v+tip*(pv-v)+fx*shift+fy*ripple+drape*2.8*fx*fx]
}
function solve(model,q){
 if(q.pose.collision===false)return
 const contact={R:solveSide(model,q,'R'),L:solveSide(model,q,'L'),deform}
 const flow=q.pose.sleeveMotion===false?null:q.pose.sleeveFlow
 response(contact.R,flow,0)
 response(contact.L,flow,1)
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
const api={solve,simulator,liftOpening:true}
if(node)module.exports=api
else global.QigongSleeveContact=api
})(globalThis)
