// Resolve the next reachable pose from its curves. No clip names, action
// pairs, rendered images or author-supplied transition frames are needed.
;(function(global){
'use strict'
const layers=typeof module==='object'?require('./action-layers.js'):global.QigongActionLayers
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x))
const ease=x=>(x=clamp(x),x*x*(3-2*x))
// The B rig uses one normalized mix per arm. A supported elbow and
// an outward reach on the right use different forearm branches.
const reach={R:['Bwave','Boffer','Bbrace'],L:['Bear','Bchin','Bshow']}
// Convert a channel key to the same clock used by engine.keyed, including
// the local delay after a layer was moved or stretched.
function cueTime(c,k,lib,t){
 const lag=c.delays?.[k]??lib.delays[k]??0
 if(!lag||!t)return t
 const d=c.keys.at(-1)[0]
 // Stable positive root of t = x - 4*lag*(x/d)*(1-x/d).
 const b=1-4*lag/d
 return 2*t/(b+Math.sqrt(b*b+16*lag*t/(d*d)))
}
// A preparatory toe tap must not inherit the landing of a later step.
// Look at the first actual excursion, including waits inside a curve.
function firstStep(lib,a){
 let found=null
 for(const [at,key]of a.parts){
   const c=lib.curves[key],col=c.tracks.indexOf('stride')+1
   if(!col)continue
   const i=c.keys.findIndex(row=>row[col]!==0)
   if(i<=0)continue
   const time=j=>at+cueTime(c,'stride',lib,c.keys[j][0])
   const start=time(i-1)
   if(start>=(a.hold??a.duration)||found&&start>=found.start)continue
   const sign=Math.sign(c.keys[i][col])
   let j=i
   while(j+1<c.keys.length&&sign*(c.keys[j+1][col]-c.keys[j][col])>0)j++
   const end=time(j)
   const full=Math.abs(c.keys[j][col])===1&&end<=(a.hold??a.duration)
   found={start,at:end,side:full?sign:0}
 }
 return found
}
function index(model,lib,keyed){
 const contacts=model.scarfB.bindings.map(b=>b.channel)
 const spatial=model.scarfB.bindings.filter(b=>b.spatial)
 const cues=new Set([...reach.R,...reach.L,...contacts,'poseArmR','poseArmL'])
 const cache=new Map()
 function inspect(id){
   if(cache.has(id))return cache.get(id)
   const a=lib.actions[id],first=new Map()
   for(const [start,name]of a.parts){
     const c=lib.curves[name]
     if(start>1.65)continue
     c.tracks.forEach((k,i)=>{
       if(!cues.has(k))return
       const full=c.keys.find(row=>Math.abs(row[i+1])>=.99999)
       if(!full)return
       const at=start+cueTime(c,k,lib,full[0])
       if(at>1.65||at>(a.hold??a.duration)||first.get(k)?.at<=at)return
       first.set(k,{at,value:full[i+1],start})
     })
   }
   cache.set(id,first)
   return first
 }
 return function plan(id,origin,velocity){
   const first=inspect(id),arms=[],matches=[]
   let end=0
   for(const side of ['R','L']){
     const controls=reach[side]
     const raised=controls.reduce((n,k)=>n+origin[k],0)
     if(raised<=.25)continue
     const key=controls.filter(k=>first.has(k)).sort((a,b)=>first.get(a).at-first.get(b).at)[0]
     if(!key)continue
     const {at,start}=first.get(key)
     if(start>.55||at<.3)continue
     const target=keyed(id,at)
     // Leave incompatible folds to the existing elbow-clearance path.
     if(side==='R'&&Math.abs(origin.Bbrace-target.Bbrace)>.45)continue
     const strength=ease((raised-.25)/.6)
     const keys=layers.zones['arm'+side]
     arms.push({side,at,target,strength,keys,controls})
     end=Math.max(end,at)
   }
   for(const k of contacts){
     const cue=first.get(k)
     if(!cue||cue.start>.55||origin[k]<=.25)continue
     matches.push({key:k,at:cue.at,strength:ease((origin[k]-.25)/.6)})
     end=Math.max(end,cue.at)
   }
   // A spatial reach has no authored upper-arm curve. Its channel is
   // the entire arm excursion, so a neutral-pose crossfade would retract
   // a fully extended arm in the minimum duration. Use the destination's
   // clock when possible and otherwise allow the hand time to come home.
   const releases=[]
   for(const side of ['R','L']){
     const group=spatial.filter(b=>b.hand===side)
     const active=group.filter(b=>origin[b.channel]>0)
     if(!active.length)continue
     const next=group.filter(b=>first.has(b.channel)&&first.get(b.channel).start<=.55)
       .sort((a,b)=>first.get(a.channel).at-first.get(b.channel).at)[0]
     const arm=reach[side].map(k=>first.get(k)).filter(c=>c&&c.start<=.55).sort((a,b)=>a.at-b.at)[0]
     let horizon=0
     for(const b of active){
       const [x,y]=model.scarfB.targets[b.target].at
       const distance=Math.hypot(x-(side==='R'?226:392),y-(side==='R'?166:362))
       horizon=Math.max(horizon,.56+.52*clamp(distance/260)*Math.sqrt(origin[b.channel]))
     }
     const at=next?first.get(next.channel).at:Math.max(horizon,arm?.at||0)
     for(const b of active){
       if(next===b)continue
       releases.push({key:b.channel,at,delay:arm&&!next ? at*.22:0})
     }
     if(next&&!active.includes(next))matches.push({key:next.channel,at,strength:1})
     end=Math.max(end,at)
   }
   // A pose owns all the joints in its arm. Sample the destination once
   // near the first accent instead of folding through the bind pose on
   // every change. The other arm may continue following a regular clip.
   const gestures=[]
   for(const side of ['R','L']){
     const drive='poseArm'+side,entry=first.get(drive)
     const incoming=entry&&entry.start<.55
     if(!(origin[drive]>0||incoming))continue
     const keys=layers.zones['arm'+side]
     const travel=reach[side].reduce((sum,k)=>sum+origin[k],0)
     if(!origin[drive]&&travel<.02)continue
     const at=Math.min(1.34,lib.actions[id].duration*.64)
     const target=keyed(id,at)
     gestures.push({side,drive,keys,incoming,at,target})
     end=Math.max(end,at)
   }
   return {arms,gestures,matches,releases,end,origin,velocity}
 }
}
// Carry the measured launch velocity briefly, then follow the destination
// before the hand settles. The live sample owns both value and slope at
// the join, including the incoming wrist rotation and finger articulation.
function apply(plan,p,live,t,limits){
 const {origin,velocity}=plan
 function guide(k,value,at,strength,control){
   if(t>=at){
     p[k]+=(live[k]-p[k])*strength
     return
   }
   const u=t/at
   const [lo,hi]=limits[k]
   const brake=Math.min(.38,at)
   const v=clamp(velocity[k],8*(lo-origin[k])/brake,8*(hi-origin[k])/brake)
   const coast=t*Math.max(0,1-t/brake)**3
   const target=control?value:value+(live[k]-value)*ease((u-.50)/.50)
   const x=origin[k]+(target-origin[k])*ease(u)+v*coast
   p[k]+=(clamp(x,lo,hi)-p[k])*strength
 }
 if(t<=0||t>=plan.end)return
 for(const {at,target,strength,keys,controls,clearance=0}of plan.arms){
   for(const k of keys){
     // Across the face, the existing depth arc drives the elbow. Keep
     // the raised-hand weights, without flattening the foreshortening.
     const elbow=k==='upperL'||k==='foreL'||k==='reachDepthL'||k==='clavL'
     guide(k,target[k],at,strength*(elbow?1-clearance:1),controls.includes(k))
   }
 }
 for(const {side,drive,keys,incoming,at,target} of plan.gestures){
   if(t>=at)continue
   const u=t/at
   for(const k of keys){
     const pose=/^(poseArm|raiseArm|foldArm|bendHand|upperSpan|lowerSpan|inward)/.test(k)
     if(!incoming&&!pose)continue
     const old=/^(B|upper[L]?$|fore|palm[L]?$|reachDepth|pin)/.test(k)
     const [lo,hi]=limits[k]
     const v=clamp(velocity[k],8*(lo-origin[k])/.34,8*(hi-origin[k])/.34)
     const from=origin[k]+v*t*Math.max(0,1-t/.34)**3
     // Retain the old hinge until the overlay has taken its weight.
     const enter=old?ease((u-.55)/.45):ease(u)
     const goal=target[k]+(live[k]-target[k])*ease((u-.53)/.47)
     const weight=!incoming&&k!==drive?ease((u-.62)/.38):enter
     p[k]=clamp(from+(goal-from)*weight,lo,hi)
   }
 }
 for(const {key,at,delay}of plan.releases){
   const u=clamp((t-delay)/(at-delay))
   const coast=t*Math.max(0,1-t/.30)**3
   p[key]=t>=at?live[key]:clamp(origin[key]*(1-ease(u))+velocity[key]*coast)
 }
 for(const {at,key,strength}of plan.matches){
   guide(key,1,at,strength,true)
 }
}
// Use the runtime player for editor scrubbing as well as video export.
// The lead-in is for viewing only and never changes either authored clip.
function preview(engine,from,at,to){
 const player=engine.player(from)
 player.seek(at)
 const lead=Math.min(at,.65)
 player.play(to)
 return {lead,sample(t){
   return t<lead?engine.pose(from,at+(t-lead)):player.sample(t-lead)
 }}
}
const api={index,apply,preview,firstStep}
if(typeof module==='object')module.exports=api
else global.QigongTransition=api
})(globalThis)
