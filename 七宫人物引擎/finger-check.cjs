// B hand checks. Measure finger lengths in 3D and visible gaps in actor pixels.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {bind,root}=require('./b-local.cjs'),{meta,lib,rig,ctl}=bind()
const reel=require('./conversation.js').rehearsal(ctl,meta,lib,require('./take.cjs').take())
const hz=60
const stats={hz,samples:0,cuts:0,presets:0,segmentError:0,sleeveError:0,cutJump:0,tracks:{}}
const distance=([x,y],[u,v])=>Math.hypot(x-u,y-v)
const project=(q,h,v)=>rig.handModel.world(meta,h.side==='R'?q.hand:q.handL,v,h.side)
const tips=q=>[q.rightHand,q.leftHand].flatMap(h=>h.joints.map(j=>project(q,h,j.world[3])))
function checkSleeve(q){
 // Independent round trip from the hand through the sleeve texture to the stage.
 const [a,b,c,d,e,f]=q.rightHand.rim,[x,y]=meta.layers.sleeveR.box
 const [xx,xy,yx,yy,tx,ty]=q.sleeveContact.R.opening
 for(const [u,v] of [[-5,-7],[0,0],[5,-7]]){
   const i=x+(a+c*u+e*v)/2,j=y+(b+d*u+f*v)/2
   const point=[xx*i+yx*j+tx,xy*i+yy*j+ty]
   stats.sleeveError=Math.max(stats.sleeveError,distance(point,project(q,q.rightHand,[u,v])))
 }
}
function checkMotion(name,duration,sample){
 const r=stats.tracks[name]={edgeSamples:0,minGap:Infinity,peakRoll:0}
 let prev
 for(let f=0;f<=duration*hz;f++){
   const t=f/hz,q=rig.solve(meta,sample(t))
   stats.samples++
   checkSleeve(q)
   for(const h of [q.rightHand,q.leftHand]){
     assert(Math.abs(h.cuff)<=38)
     h.joints.forEach(({world},i)=>{
       meta.hand.fingers[i].lengths.forEach((length,j)=>{
         const size=Math.hypot(...world[j].map((v,k)=>v-world[j+1][k]))
         stats.segmentError=Math.max(stats.segmentError,Math.abs(length-size))
       })
     })
     if(Math.abs(Math.sin(h.yaw))>.85){
       const tip=i=>project(q,h,h.joints[i].world[3])
       r.edgeSamples++
       r.minGap=Math.min(r.minGap,distance(tip(0),tip(4)))
     }
   }
   const angle=q.rightHand.yaw
   if(f)r.peakRoll=Math.max(r.peakRoll,Math.abs(angle-prev)*hz*180/Math.PI)
   prev=angle
   if(q.pose.Bwave>.9){
     const {middleBend:m,ringBend:r,littleBend:l}=q.pose
     if(m<r&&r<l&&l-m>.09)stats.staggered=(stats.staggered||0)+1
   }
 }
 assert(r.edgeSamples>0&&r.minGap>3,name+' thumb/little gap '+r.minGap)
 assert(r.peakRoll<345,name+' degrees/s '+r.peakRoll)
}
checkMotion('dialogue',reel.duration,t=>{
 const s=reel.sample(t)
 return ctl.decorate(s.raw,s.elapsed,{articulation:s.voice,delivery:s.delivery,deliveryGain:s.gain})
})
checkMotion('wave',lib.actions.wave.duration,t=>ctl.decorate(ctl.pose('wave',t),t))
assert(stats.staggered>60)
assert(stats.segmentError<1e-6&&stats.sleeveError<1e-6)
for(const a of ['listen','think','wave']){
 for(const b of ['listen','think','wave','idle']){
   if(a===b)continue
   for(const t of [.29,.46,.69,1.24,2.8]){
     const player=ctl.player(a)
     player.seek(t)
     const before=tips(rig.solve(meta,player.sample()))
     player.play(b)
     tips(rig.solve(meta,player.sample())).forEach((p,i)=>{
       stats.cutJump=Math.max(stats.cutJump,distance(p,before[i]))
     })
     stats.cuts++
   }
 }
}
assert(stats.cutJump<1e-6)
const hands=ctl.hands(),base=ctl.pose('wave',.46)
for(const id of Object.keys(lib.handPoses)){
 hands.set(id,base,true)
 const q=rig.solve(meta,hands.sample(base))
 assert.equal(q.pose.bManual,1)
 const positions=h=>h.joints.flatMap(j=>j.world.flat())
 const right=positions(q.rightHand),left=positions(q.leftHand)
 const error=Math.max(...right.map((x,i)=>Math.abs(x-left[i])))
 assert(error<1e-9,id+' manual symmetry '+error)
 for(const h of [q.rightHand,q.leftHand]){
   assert.deepEqual(h.joints,rig.handModel.solve(meta.hand,q.pose,h.side).joints,id)
 }
 stats.presets++
}
const out=path.join(root,'Reports',require('./package.json').version)
fs.mkdirSync(out,{recursive:true})
fs.writeFileSync(path.join(out,'finger-check.json'),JSON.stringify(stats,null,2))
console.log(stats)
