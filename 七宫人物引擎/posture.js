// Load transfer in portrait coordinates. Shared by the live rig and the
// baked mesh. Feet are independent of the pelvis and stay on the floor.
;(function(global){
'use strict'
const ease=x=>{x=Math.max(0,Math.min(1,x));return x*x*(3-2*x)}
function stance(model,p,torso,translate,mul,about){
 const {kneeFollow,kneeBend}=model.balance
 const load=Math.tanh(p.weight/6.8),flex=p.drop
 const dx=p.weight*kneeFollow-.28*flex+.84*p.roll
 const dy=flex*kneeBend
 // The unloaded knee yields towards the other leg. The signed part of
 // the bend transfers gradually as the supporting foot changes.
 const tuck=1.65*load*load+.28*flex
 const kneeR=translate(dx+tuck+.24*p.turn,dy-load*1.64)
 const kneeL=translate(dx-tuck-.24*p.turn,dy+load*1.64)
 // Counter-turn the waist between the collar and the pelvis. The neck,
 // shoulder sockets and both hand targets stay on their original chains.
 const curve=.27*p.weight-.09*p.lean
 const waist=about(mul(translate(curve,-.15*flex),torso),[246,292],-.17*p.turn-.32*p.roll)
 return {knees:translate(dx,dy),kneeR,kneeL,waist}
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
const api={stance,sustain,clearance,isReach:key=>reach.has(key)}
if(typeof module==='object')module.exports=api
else global.QigongPosture=api
})(globalThis)
