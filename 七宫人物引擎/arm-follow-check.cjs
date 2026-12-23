// A loose arm follows the torso, while authored targets keep priority.
// Exercise the public player, the importer, and two rapid direction changes.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {root,bind}=require('./b-local.cjs'),kit=require('./action-kit.js')
const {meta,lib,rig}=bind()
const {model,engine}=kit.install(rig,meta,lib,{schema:1,rig:'daily-b',actions:[
 {id:'looseStudy',title:'移重心',duration:2.4,tracks:{
   lean:[[0,0],[.33,0],[.86,10],[1.54,-6],[2.13,0],[2.4,0]],
   bow:[[0,0],[.96,3],[2.4,0]]}}
]})
const stats={frames:0,cuts:0,locked:0,maxWristGap:0,maxLockError:0,maxCut:0,drift:0,moves:{}}
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
const delta=(a,b)=>Math.max(...a.map((v,i)=>Math.abs(v-b[i])))
const tip=q=>rig.handModel.world(model,q.handL,q.leftHand.joints.find(f=>f.name==='index').world.at(-1),'L')
const sample=q=>[...q.left.flat(),...tip(q),q.pose.palmTurnL,q.pose.littleBendL,...q.handL]
const solve=(p,t,on)=>rig.solve(model,engine.decorate(p,t,{armFollow:on,breath:false,blink:false}))
for(const id of ['wave','nod','tilt','talk','listen','think','both','akimbo','looseStudy']){
 const d=engine.player(id).duration,steps=Math.round(d*30)
 const m={tip:0,roll:0,curl:0,wrist:0,peakShift:0}
 let last
 for(let i=0;i<=steps;i++){
   const t=d*i/steps,p=engine.pose(id,t)
   const a=solve(p,t,false),b=solve(p,t,true)
   assert(!b.faceTurn)
   assert.deepEqual(a.head,b.head)
   assert.deepEqual(a.pose.voice,b.pose.voice)
   const gap=distance(rig.xy(b.handL,model.joints.wristL),b.left[2])
   stats.maxWristGap=Math.max(stats.maxWristGap,gap)
   const motion=tip(b).map((x,j)=>x-tip(a)[j])
   if(last)m.peakShift=Math.max(m.peakShift,distance(last,motion))
   last=motion
   m.tip=Math.max(m.tip,Math.hypot(...motion))
   m.roll=Math.max(m.roll,Math.abs(a.pose.palmTurnL-b.pose.palmTurnL))
   m.curl=Math.max(m.curl,Math.abs(a.pose.littleBendL-b.pose.littleBendL))
   m.wrist=Math.max(m.wrist,Math.abs(a.armLimits.L.wrist-b.armLimits.L.wrist))
   if(i===0||i===steps||Math.max(p.Bear,p.Bchin,p.Bshow,p.poseArmL)>.5){
     stats.maxLockError=Math.max(stats.maxLockError,delta(sample(a),sample(b)))
     stats.locked++
   }
   stats.frames++
 }
 stats.moves[id]=m
 assert(m.tip<22&&m.peakShift<6,JSON.stringify({id,m}))
}
const {wave,looseStudy}=stats.moves
assert(wave.tip>4&&wave.roll>3&&wave.curl>.015&&wave.wrist>2&&looseStudy.tip>4)
assert(stats.maxLockError<1e-6&&stats.maxWristGap<1e-6&&stats.locked>50)
function cuts(hz){
 const p=engine.player('wave'),frames=[]
 p.seek(.84)
 for(const [id,n]of [['listen',17],['nod',11],['think',39],['looseStudy',28],['wave',23],['idle',42]]){
   const at=()=>sample(solve(p.sample(),p.elapsed,true))
   const before=at()
   p.play(id)
   stats.maxCut=Math.max(stats.maxCut,delta(at(),before))
   stats.cuts++
   for(let j=1;j<=n*hz/30;j++){
     p.advance(1/hz)
     if(j%(hz/30)===0)frames.push(at())
   }
 }
 return frames
}
const baseline=cuts(30)
for(const hz of [60,120])cuts(hz).forEach((f,i)=>stats.drift=Math.max(stats.drift,delta(f,baseline[i])))
assert(stats.maxCut<1e-6&&stats.drift<1e-6,JSON.stringify(stats))
const dir=path.join(root,'Reports',require('./package.json').version)
fs.mkdirSync(dir,{recursive:true})
fs.writeFileSync(path.join(dir,'arm-follow-check.json'),JSON.stringify(stats,null,2))
console.log('PASS',stats)
