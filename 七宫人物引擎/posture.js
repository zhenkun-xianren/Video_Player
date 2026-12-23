// Load transfer in portrait coordinates. Shared by the live rig and the
// baked mesh. Footwork adds knee flex and independent ankle placement.
;(function(global){
'use strict'
const feet=typeof module==='object'?require('./footwork.js'):global.QigongFootwork
const ease=x=>{x=Math.max(0,Math.min(1,x));return x*x*(3-2*x)}
// Project the authored load separately onto hip and neck. The stance
// stays in model space. Camera, shadows and grounded feet never track
// the moving hair, extended hand or scarf silhouette.
function balance(model,p){
 const rest=model.scarfB?.stance
 if(!rest)return {weight:p.weight,lean:p.lean,drop:p.drop,roll:p.roll}
 // At the beginning of a step the heel is free. Transfer the pelvis
 // only as the travelling foot approaches the ground.
 const phase=p.stride||0
 const plant=Math.sign(phase)*ease((Math.abs(phase)-.41)/.59)
 const shift=.60*p.weight+5.6*plant
 const u=Math.min(1,Math.abs(phase)),sign=Math.sign(phase)
 const swing=rest.transfer?feet.swing(u):0
 // Separate the support from the direction of a gesture. The
 // travelling foot cannot carry the pelvis until it has landed.
 if(rest.footPlant){
   const {push,hold,bias,rest:quiet}=feet.support(p)
   // Prepare the supporting side during the heel roll. Hold most of
   // the load there through swing, then settle onto both feet.
   const prepare=2.5*push+2.05*quiet
   const toward=(-6.55*sign-shift)*(.8*hold)+(1-hold)*prepare
   const weight=rest.hip+shift+toward
   const neck=rest.neck+.56*(p.weight+p.lean)+.32*toward
   const yieldKnee=.68*push*push+.41*quiet*quiet
   // Both the knee solver and the trunk use the same vertical origin.
   const absorb=(p.preparation?.[5]||0)*(1-.85*push*push)
   const drop=p.drop+swing*(3.5-4.35*swing)+(yieldKnee+absorb)*(1-hold)
   return {weight,lean:neck-weight,drop,roll:p.roll+.94*bias}
 }
 const toward=(-6.5*sign-shift)*(.80*swing)
 const weight=rest.hip+shift+toward
 const neck=rest.neck+.56*(p.weight+p.lean)+.36*toward
 const drop=p.drop+swing*(3.4-4.25*swing)
 const roll=p.roll-1.05*sign*swing
 return {weight,lean:neck-weight,drop,roll}
}
function stance(model,p,torso,translate,mul,about,load=balance(model,p)){
 const {kneeFollow,kneeBend}=model.balance
 const flex=load.drop
 const rest=model.scarfB?.stance
 const dx=(rest?rest.knees+(load.weight-rest.hip)*kneeFollow:p.weight*kneeFollow)-.28*flex+.84*load.roll
 const dy=flex*kneeBend
 // Counter-turn the waist between the collar and the pelvis. The neck,
 // shoulder sockets and both hand targets stay on their original chains.
 const twist=p.support?.twist||0
 const curve=.27*p.weight-.09*p.lean-1.55*twist
 const waist=about(mul(translate(curve,-.15*flex),torso),[246,292],-.17*p.turn-.32*load.roll-1.5*twist)
 return {knees:translate(dx,dy),waist}
}
// A sustained pose settles into support once. No periodic body-rocking
// loop and no reset of the hand placement while the user is talking.
function sustain(p,id,t){
 const land=ease(t/.83)-.68*ease((t-.87)/1.6)
 const release=ease((t-.38)/1.3)
 if(id==='listen'){
   p.weight-=1.42*land;p.lean+=.8*land;p.drop+=.63*land
   p.turn+=.48*release;p.roll-=.31*land
   p.upper-=1.9*release;p.fore-=1.45*release;p.palm+=1.42*release
   p.clavR+=.35*release
 }else if(id==='think'){
   p.weight+=1.28*land;p.lean-=.82*land;p.drop+=.55*land
   p.roll+=.33*land;p.turn-=.37*release
 }
}
// Forearm travels in front of the skirt, then folds towards the elbow.
const clearance=p=>34*ease((-p.fore-1)/16)*ease((-p.upper+.7)/6)
const reach=new Set(['clavR','upper','fore','palm','palmTurn','palmPitch','cup','fanR',
  'thumbBend','indexBend','middleBend','ringBend','littleBend'])
const api={balance,stance,sustain,clearance,isReach:key=>reach.has(key)}
if(typeof module==='object')module.exports=api
else global.QigongPosture=api
})(globalThis)
