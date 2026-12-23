// Secondary motion in rig space. All angles are local degrees. This layer
// leaves the action keys, hand constraints and the head track independent.
;(function(global){
'use strict'
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x))
// Root attachments move with different sides of the shoulder girdle. The two
// skirt panels share the pelvis but respond oppositely to its vertical motion.
function drives(p){
 return [
   .46*p.turn+.22*(p.weight+p.lean)-.48*p.bow+.72*p.clavR,
   .36*p.turn+.23*p.lean+.08*p.weight+.19*p.bow-.26*p.clavL,
   .78*p.roll+.32*p.weight-.34*p.drop-.12*p.turn,
   .85*p.roll+.29*p.weight+.39*p.drop-.07*p.turn
 ]
}
// Short scarf, long scarf, right and left hem, then the two free tips.
// The tips trail their own segment. Bound the forcing, not the output, so
// a sudden reversal does not flatten the motion at the angular limit.
const modes=[[17,.72,2.7],[13,.72,2.2],[18,.78,1.8],[16,.81,1.9],[13,.66,4.2],[10,.65,3.7]]
function simulator(hz,seed){
 const x=seed?seed.origin.fabric.slice():modes.map(()=>0)
 const v=x.map((a,k)=>seed?(a-seed.prev.fabric[k])/seed.dt:0)
 let last=seed?drives(seed.origin):null
 return p=>{
   const d=drives(p)
   const rate=d.map((a,k)=>last?(last[k]-a)*hz:0)
   last=d
   const force=[rate[0]*.087,rate[1]*.070,rate[2]*.081,rate[3]*.083,x[0]*1.56,x[1]*1.68]
   for(const [i,[w,z,limit]] of modes.entries()){
     const target=limit*Math.tanh(force[i]/limit)
     v[i]+=((target-x[i])*w*w-2*z*w*v[i])/hz
     x[i]+=v[i]/hz
   }
   return x.slice()
 }
}
// Sample from the continuous player clock so a cut does not restart a breath.
// A shorter intake and a more relaxed release, with a delayed shoulder lift.
// The 16 s demo closes at the same position and speed.
function breathe(p,t,limits){
 const phase=t%16*Math.PI/8
 const cycle=4*phase+.12*Math.sin(phase)
 const wave=a=>Math.sin(a)+.135*Math.sin(2*a)
 const chest=wave(cycle),shoulders=wave(cycle-.19)-wave(-.19)
 const activity=Math.hypot(p.lean/10,p.bow/6,p.fore/85,p.foreL/100)
 const strength=.32+.68/(1+activity*activity)
 const sway=.76*Math.sin(2*phase)+.21*Math.sin(phase)
 function add(key,delta){p[key]=clamp(p[key]+strength*delta,...limits[key])}
 add('bow',-1.65*chest)
 add('clavR',.38*shoulders)
 add('clavL',-.33*shoulders)
 add('weight',sway)
 add('lean',-.55*sway+.24*chest)
 add('tilt',.21*sway-.10*shoulders)
 // Air displaced by the moving shoulder reaches the loose ends last.
 const trail=Math.sin(cycle-.56)-Math.sin(-.56)
   if(p.armFlow)p.armBreath=[strength*shoulders,strength*trail]
 p.fabric=p.fabric.slice()
 p.fabric[0]+=.24*strength*shoulders
 p.fabric[1]-=.14*strength*shoulders
 p.fabric[4]+=.42*strength*trail
 p.fabric[5]-=.26*strength*trail
}
function solve(q,p,about,stance){
 const [front,back,r,l,shortTip,longTip]=p.fabric||[0,0,0,0,0,0]
 q.shortFold=about(q.frontRibbon,[149,216],front)
 q.shortTip=about(q.shortFold,[107,248],shortTip)
 q.longFold=about(q.backRibbon,[359,317],back)
 q.longTip=about(q.longFold,[367,404],longTip)
 // The B scarf trails behind the right shoulder. Project its outward
 // fold into depth, retaining the original attachment and tip motion.
 if(stance){
   const sweep=.16,axis=303
   for(const key of ['longFold','longTip']){
     const m=q[key].slice()
     m[4]+=m[0]*sweep*axis;m[5]+=m[1]*sweep*axis
     m[0]*=1-sweep;m[1]*=1-sweep
     q[key]=m
   }
 }
 q.pleatR=about(q.skirt,[219,300],r)
 q.pleatL=about(q.skirt,[273,300],l)
}
const api={simulator,breathe,solve}
if(typeof module==='object')module.exports=api
else global.QigongCloth=api
})(globalThis)
