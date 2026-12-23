// Gaze cues are local to a gesture, shared by single and composite clips.
// Each window contains departure, fixation, return and eye contact times.
// All targets use the same five channels: pointing ray, two palms, and a
// small screen-space offset. Zero means looking at the viewer.
;(function(global){
'use strict'
const sight=typeof module==='object'?require('./sight.js'):global.QigongSight
const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v))
const ease=x=>{x=clamp(x);return x*x*x*(10+x*(-15+6*x))}
const cues={
 guideBody:[[.10,.32,1.52,1.81,1,0,0,0,0]],
 showBody:[[.13,.39,1.22,1.53,0,.89,0,0,0]],
 presentBody:[[.09,.38,1.06,1.35,0,0,.83,0,0]],
 waveBody:[[.14,.40,.53,.84,0,0,.35,0,0]],
 raiseBody:[[.08,.33,.54,.82,0,0,.55,0,0]],
 tilt:[[.035,.26,.81,1.14,0,0,0,.59,-.46]],
 listen:[[.025,.22,.34,.63,0,0,0,-.23,.12],[.34,.84,1.61,2.25,0,0,0,-.081,.118]],
 ponder:[[.045,.29,2.31,2.69,0,0,0,.77,-.61]],
 talk:[[.94,1.15,1.45,1.73,0,0,0,.27,.10]],
 nod:[[.10,.33,.61,.94,0,0,0,0,.26]],
 answer:[[1.19,1.46,1.82,2.08,0,0,0,0,.24]],
 dualNod:[[1.34,1.56,1.80,2.13,0,0,0,0,.22]]
}
function at(action,t){
 const weights=[0,0,0,0,0]
 for(const [start,key]of action.parts){
   const windows=cues[key],age=t-start
   if(!windows)continue
   for(const cue of windows){
     const [a,b,c,d]=cue
     if(age<=a||age>=d)continue
     const f=ease((age-a)/(b-a))*ease((d-age)/(d-c))
     for(let j=0;j<weights.length;j++)weights[j]+=cue[j+4]*f
   }
 }
 return weights
}
// A cut inherits the current gaze, including a bounded outgoing tangent.
// Release eye contact independently from the slower arm transition.
function transition(p,blend,t){
 const seconds=.23
 if(t>=seconds)return
 const u=t/seconds,weight=ease(u)
 for(const key of ['sightX','sightY'])if(key in p){
   const src=blend.origin[key],prior=blend.prior[key]
   const v=clamp((src-prior)/blend.dt,-7,7)
   p[key]=clamp(src+(p[key]-src)*weight+v*t*(1-u)**3,-1,1)
 }
 p.focus=p.focus.map((goal,j)=>{
   const src=blend.origin.focus[j],prev=blend.prior.focus[j]
   const speed=clamp((src-prev)/blend.dt,-7,7)
   const out=src+speed*seconds*u*(1-u)**3
   return src+(goal-src)*weight+(out-src)
 })
}
// Use the actual index after wrist and finger solving. Until it unfolds,
// anticipate the destination instead of following the hand off the collar.
function ray(q,indexTip,base){
 const p=q.pose,[a,b,c,d,u,v]=q.head
 if(!p.focus)return [0,0,0]
 const [point,left,right,x,y]=p.focus
 const cx=241*a+114*c+u,cy=241*b+114*d+v
 let dx=x,dy=y,follow=0
 const add=(target,amount,side,aim)=>{
   if(!amount)return
   const rx=target[0]-cx,ry=target[1]-cy
   const open=ease((side*rx-60)/69)
   const len=Math.max(1,Math.hypot(rx,ry))
   dx+=amount*(side*(1-open)+open*rx/len)
   dy+=amount*((aim?-.27:.38)*(1-open)+open*ry/len)
   follow+=amount
 }
 if(point)add(indexTip.map((v,i)=>v+2.6*(v-base[i])),point,1,true)
 add(q.left[3],left,1,false)
 add(q.points[5],right,-1,false)
 return [dx,dy,follow]
}
function solve(q,indexTip,base){
 const p=q.pose,[a,b,c,d]=q.neckB||q.head
 if(!p.focus)return p.feeling?p.feeling.slice(4,6):[0,0]
 let [dx,dy,follow]=q.eyeRay||ray(q,indexTip,base)
 // Small counter-motion preserves eye contact while the torso turns.
 // The counter-rotation is only for the eyes, never a new body target.
 const lock=clamp(1-follow)
 dx-=lock*(.037*p.turn+.005*(p.weight+p.lean))
 dy-=lock*.024*p.bow
 // A spatial target takes precedence over the torso counter-rotation.
 // User-directed gaze (viewer or pointer) still has final authority.
 if(p.sightX||p.sightY){
   const x=p.sightX||0,y=p.sightY||0,release=1-ease(Math.hypot(x,y)/.48)
   dx=x+release*dx;dy=y+release*dy
 }
 if(p.attention){
   const [x,y,w]=p.attention
   dx+=(x-dx)*w;dy+=(y-dy)*w
 }
 if(p.look){
   const [x,y,w]=p.look
   dx+=(x-dx)*w;dy+=(y-dy)*w
 }
 // Convert once into the sloped eye line of this portrait. Both eyes
 // share a bounded displacement; the corners and skull remain pinned.
 const localX=a*dx+b*dy,localY=c*dx+d*dy
 const horizontal=.956*localX-.294*localY,vertical=.294*localX+.956*localY
 const norm=Math.max(1,Math.hypot(horizontal,vertical))
 return [horizontal/norm,vertical/norm]
}
const api={at,transition,solve,ray,preview:sight.preview}
if(typeof module==='object')module.exports=api
else global.QigongGaze=api
})(globalThis)
