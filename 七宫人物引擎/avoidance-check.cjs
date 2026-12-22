const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {root,bind}=require('./b-local.cjs'),{meta,lib,rig,ctl}=bind()
const kit=require('./action-kit.js'),pack=require('./avoidance-examples.json')
const version=require('./package.json').version,folder=path.join(root,'Reports',version)
const stats={grid:0,legacy:0,frames:0,cuts:0,jump:0,rateError:0,peakStep:0,peakChange:0,peakPin:0,seam:0,poses:{}}
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
const points=q=>[...q.points.slice(2),...q.left]
const error=(a,b)=>Math.max(...points(a).map((pt,i)=>dist(pt,points(b)[i])))
const original=structuredClone(pack)
const {model,engine,checks}=kit.install(rig,meta,lib,pack)
assert.deepEqual(pack,original)
const solve=pose=>rig.solve(model,pose)
const rest=ctl.pose('idle',0)
// Sweep the full raw arm channels, including values that fit within
// individual limits but bring the elbow inside the moving torso.
for(const side of ['L','R']){
 const L=side==='L'
 for(let u=L?-98:-70;u<=(L?84:40);u+=7)for(let f=L?-80:-144;f<=(L?135:112);f+=10){
   const q=solve({...rest,...(L?{Bshow:1,upperL:u,foreL:f,palmL:48}:{Boffer:1,upper:u,fore:f})})
   const [shoulder,elbow,wrist,palm]=L?q.left:q.points.slice(2)
   const mid=(q.points[2][0]+q.left[0][0])/2
   for(const pt of [elbow,wrist,palm])if(pt[1]>shoulder[1]+12)
     assert((pt[0]-mid)*(L?1:-1)>38,JSON.stringify({side,u,f,pt}))
   stats.grid++
 }
}
// No release of a planted hand on an authored gesture.
for(const [id,a]of Object.entries(lib.actions)){
 if(a.extension)continue
 for(let i=0;i<=a.duration*30;i++){
   const q=rig.solve(meta,ctl.pose(id,i/30))
   assert(q.avoidance.body<1e-6&&q.avoidance.pair<1e-6,id+' '+i)
   stats.legacy++
 }
}
for(const {id,avoidance}of checks){
 assert(avoidance&&avoidance.amount>5,id)
 let last,v,gap=Infinity,before=Infinity,unlinkedGap=Infinity,unlinkedBefore=Infinity
 for(let i=0;i<=252;i++){
   const pose=engine.pose(id,i/60),q=solve(pose),a=q.avoidance
   const pts=points(q)
   assert(!a.blocked)
   if(last){
     const velocity=pts.map((pt,j)=>pt.map((x,k)=>x-last[j][k]))
     for(const [j,d]of velocity.entries()){
       stats.peakStep=Math.max(stats.peakStep,Math.hypot(...d))
       if(v)stats.peakChange=Math.max(stats.peakChange,dist(d,v[j]))
     }
     v=velocity
   }
   last=pts
   for(const side of ['R','L']){
     const R=side==='R',arm=R?q.points.slice(2):q.left
     const transform=R?q.hand:q.handL,guard=q.armLimits[side]
     stats.seam=Math.max(stats.seam,dist(arm[2],rig.xy(transform,model.joints['wrist'+side])))
     assert(guard.shoulder>=-60.001&&guard.shoulder<=144.001&&guard.elbow>=-.001&&guard.elbow<=guard.maxElbow+.001)
   }
   for(const c of q.actionContacts)if(c.amount>=.999999){
     const R=c.hand==='R'
     const tip=kit.probe(model,R?q.hand:q.handL,R?q.rightHand:q.leftHand,c.hand,c.point)
     stats.peakPin=Math.max(stats.peakPin,dist(tip,c.position))
   }
   gap=Math.min(gap,a.gap);before=Math.min(before,a.gapBefore)
   // Keep the original stress case. A moving chest can itself reduce
   // penetration before the two-arm solver has even run.
   if(avoidance.kind==='pair'){
     const ref=solve({...pose,spineFlow:null}).avoidance
     unlinkedGap=Math.min(unlinkedGap,ref.gap)
     unlinkedBefore=Math.min(unlinkedBefore,ref.gapBefore)
   }
   stats.frames++
 }
 if(avoidance.kind==='pair'){
   const sample={before,gap,unlinkedBefore,unlinkedGap}
   assert(unlinkedBefore< -4&&unlinkedGap>2,JSON.stringify({id,...sample}))
   assert(before<0&&gap>2&&gap-before>8,JSON.stringify({id,...sample}))
   stats.poses[id]=sample
 }else{
   const q=solve(engine.pose(id,2))
   const separation=Math.abs(q.points[3][0]-q.left[1][0])
   assert(separation>90)
   stats.poses[id]={separation}
 }
}
assert(stats.peakStep<10&&stats.peakChange<2&&stats.seam<1e-6&&stats.peakPin<1e-6,JSON.stringify(stats))
for(const src of pack.actions)for(const dest of ['think','listen','wave','idle','clearWaist','clearScarf','clearHand']){
 if(src.id===dest)continue
 for(const time of [1.18,2.12,3.21]){
   function run(fps){
     const player=engine.player(src.id);player.seek(time)
     const start=solve(player.sample())
     player.play(dest)
     stats.jump=Math.max(stats.jump,error(start,solve(player.sample())))
     for(let k=0;k<fps/5;k++)player.advance(1/fps)
     return solve(player.sample())
   }
   stats.rateError=Math.max(stats.rateError,error(run(30),run(120)))
   stats.cuts++
 }
}
assert(stats.jump<1e-6&&stats.rateError<1e-6,JSON.stringify(stats))
// Two fixed tips cannot occupy the same point. Confirm transactional
// failure without changing the user's action library or either target.
const invalid=structuredClone(require('./spatial-examples.json'))
invalid.actions=invalid.actions.slice(2,3)
for(const c of invalid.actions[0].contacts){
 invalid.anchors[c.target].at=[240,155]
 c.point='index'
}
assert.throws(()=>kit.install(rig,meta,lib,invalid),/固定落点冲突/)
assert(!Object.hasOwn(lib.actions,'offerStage'))
stats.conflict=true
fs.mkdirSync(folder,{recursive:true})
fs.writeFileSync(path.join(folder,'avoidance-check.json'),JSON.stringify(stats,null,2))
console.log('PASS',JSON.stringify(stats))
