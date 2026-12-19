// Plan in outward/down coordinates so that both arms use the same pole.
// The projected length of a limb varies when it reaches in depth. Its
// physical length, binding, and position of the requested fingertip do not.
;(function(global){
'use strict'
const rad=Math.PI/180
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x))
const ease=x=>(x=clamp(x),x*x*(3-2*x))
function lowering(shoulder,target,side){
 const dy=target[1]-shoulder[1]
 const out=(side==='R'?-1:1)*(target[0]-shoulder[0])
 // Keep face, scarf and cross-body contacts on their authored branch.
 return ease((dy+35)/83)*ease((out-8)/43)
}
function depth(shoulder,target){
 return ease((133-size(shoulder,target))/42)
}
function size(a,b){return Math.hypot(a[0]-b[0],a[1]-b[1])}
// Project the two bones on a common, tilted reach plane. Solve the
// remaining triangle including the actual hand offset instead of pushing
// the wrist back to the original target after clamping the elbow.
function project(radius,heading,upper,lower,ox,oy,low){
 if(!low)return {upper,lower,stop:148*rad}
 const wish=clamp((73-heading/rad)*1.20,26,58)*rad
 const outward=Math.cos(wish)
 const distance=(u,f)=>Math.sqrt(u*u+f*f+2*u*f*outward)
 const fore=Math.hypot(lower+ox,oy)
 // At the far end use the original reach. At the near end keep enough
 // projected sleeve length to avoid crushing the cuff against the cape.
 const near=ease((120-radius)/32)
 const foreMin=44-12*near
 const distanceAt=k=>distance(Math.max(41.5,upper*k),Math.hypot(Math.max(foreMin,lower*k)+ox,oy))
 let lo=.43,hi=1
 if(distance(upper,fore)>radius){
   for(let i=0;i<20;i++){
     const k=(lo+hi)/2
     const r=distanceAt(k)
     if(r<radius)lo=k
     else hi=k
   }
   const ratio=1-low*(1-hi)
   upper=Math.max(41.5,upper*ratio)
   lower=Math.max(foreMin,lower*ratio)
 }
 const stop=(148-64*low)*rad
 // When the preferred projection puts the elbow inside the waist, give
 // the forearm additional depth before declaring a point unreachable.
 // The resulting wrist-to-tip vector remains part of the same triangle.
 if(heading<stop){
   const angle=Math.max(0,stop-heading-3*rad)
   const span2=radius*radius+upper*upper-2*upper*radius*Math.cos(angle)
   const minimum=Math.max(0,radius-upper+2)
   const limit=Math.sqrt(Math.max(0,Math.max(span2,minimum*minimum)-oy*oy))-ox
   lower=clamp(limit,32,lower)
 }
 return {upper,lower,stop}
}
const api={lowering,depth,project}
if(typeof module==='object')module.exports=api
else global.QigongReachPlane=api
})(globalThis)
