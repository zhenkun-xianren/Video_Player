// Regression gates for deforming contact points, inverse kinematics, ground
// support, deterministic seeking, preset overrides and interrupted movement.
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path')
const {root,model}=require('./local.cjs')
const rig=require('./engine.js'),skin=require('./skin.js')
const meta=require(path.join(model,'model.json')),lib=require('./motions.json')
const ctl=rig.create(meta,lib),cfg=meta.contact
const dist=([x,y],[a,b])=>Math.hypot(x-a,y-b)
const diff=([x,y],[a,b])=>[x-a,y-b]
const stats={sampleRate:60,holds:{},maxHoldError:0,peakStep:0,peakAccel:0,cutStep:0,cutAccel:0,cutJump:0,contactWeightStep:0,minSupportMargin:Infinity,samples:0,cuts:0}
const fingers=q=>cfg.fingers.map(id=>{
 const f=q.leftHand.joints.find(j=>j.name===id)
 return rig.handModel.world(meta,q.handL,f.world[3],'L')
})
const points=q=>[...q.points.slice(2,5),...q.left.slice(0,3),...fingers(q)]
const idle=rig.solve(meta,ctl.pose('idle',0))
const reference=fingers(idle).map(v=>skin.pin(meta,'coat',v))
function slip(q){return Math.max(...fingers(q).map((v,j)=>dist(v,reference[j](q))))}
function limits(q){
 for(const [k,[lo,hi]]of Object.entries(meta.limits)){
   assert(q.pose[k]>=lo-1e-7&&q.pose[k]<=hi+1e-7,'resolved '+k)
 }
 assert(q.grip.weight>=0&&q.grip.weight<=1)
}
function sample(id,n,pose,cut=false){
 let prev,last,hold=0,w=0
 for(let i=0;i<=n;i++){
   const raw=pose(i),q=rig.solve(meta,raw)
   limits(q)
   const pts=points(q)
   const hip=rig.xy(q.pelvis,meta.joints.hip)
   const margin=Math.min(hip[0]-meta.joints.footR[0],meta.joints.footL[0]-hip[0])
   stats.minSupportMargin=Math.min(margin,stats.minSupportMargin)
   if(!cut&&['idle','wave','lift','greet','confirm','nod','tilt','talk'].includes(id)){
     assert.equal(q.grip.weight,1,'unexpected release '+id+' '+i)
     hold=Math.max(hold,slip(q))
   }
   if(prev){
     const velocity=pts.map((v,j)=>diff(v,prev[j]))
     const k=cut?'cutStep':'peakStep',a=cut?'cutAccel':'peakAccel'
     stats[k]=Math.max(stats[k],...pts.map((v,j)=>dist(v,prev[j])))
     if(last)stats[a]=Math.max(stats[a],...velocity.map((v,j)=>dist(v,last[j])))
     last=velocity
     stats.contactWeightStep=Math.max(stats.contactWeightStep,Math.abs(w-q.grip.weight))
   }
   prev=pts;w=q.grip.weight
   stats.samples++
 }
 if(!cut&&hold){stats.holds[id]=hold;stats.maxHoldError=Math.max(stats.maxHoldError,hold)}
}
for(const [id,a] of Object.entries(lib.actions)){
 sample(id,Math.round(a.duration*60),i=>ctl.decorate(ctl.pose(id,i/60),i/60))
 const pl=ctl.player(id)
 for(const u of [0,.4,.17,.98,.5,1]){
   pl.seek(a.duration*u)
   assert.deepEqual(pl.sample(),ctl.pose(id,a.duration*u))
 }
 assert.deepEqual(ctl.pose(id,0),ctl.pose(id,a.duration),'loop '+id)
}
for(const id of ['both','guide','left']){
 const q=rig.solve(meta,ctl.pose(id,1.3))
 assert.equal(q.grip.weight,0,'hand held during '+id)
 assert(slip(q)>50)
}
for(const id of ['wave','left','both','guide','lift']){
 for(const next of ['wave','left','both','guide','lift','listen']){
   for(const u of [.12,.23,.33,.51,.69,.82,.93]){
     const pl=ctl.player(id)
     pl.seek(lib.actions[id].duration*u-1/60)
     sample(id+'>'+next,60,i=>{
       if(i)pl.advance(1/60)
       if(i===1){
         const before=points(rig.solve(meta,pl.sample()))
         pl.play(next)
         const after=points(rig.solve(meta,pl.sample()))
         stats.cutJump=Math.max(stats.cutJump,...before.map((p,j)=>dist(p,after[j])))
         stats.cuts++
       }
       return ctl.decorate(pl.sample(),pl.elapsed)
     },true)
     // Opposite steps may need a final toe landing beyond the arm blend.
     if(pl.changing){
       assert.equal(next,'listen')
       pl.advance(.18)
     }
     assert(!pl.changing)
   }
 }
}
const pose=ctl.pose('wave',1.35),override=ctl.hands()
for(const id of Object.keys(lib.handPoses)){
 override.set(id,pose)
 override.advance(.8)
 assert.equal(rig.solve(meta,override.sample(pose)).grip.weight,0)
 override.set('auto',pose);override.advance(.8)
 assert.deepEqual(override.sample(pose),pose)
 assert(slip(rig.solve(meta,override.sample(pose)))<.5)
}
for(const chain of Object.values(rig.motion.arms(meta))){
 const zero=ctl.pose('idle',0),{keys,bounds,forward}=chain
 for(const angle of [.01,-.01,.065]){
   const goal=forward([angle,-angle*.8,0]).b
   const out=rig.motion.fit(chain,zero,[{offset:[0,0],target:goal}])
   assert(dist(forward(keys.map(k=>out[k]*Math.PI/180)).b,goal)<.12,'reachable target '+chain.side)
 }
 const far=rig.motion.fit(chain,zero,[{offset:[0,0],target:[1000,-1000]}])
 for(const [i,k]of keys.entries()){
   const a=far[k]*Math.PI/180
   assert(a>=bounds[i][0]-1e-8&&a<=bounds[i][1]+1e-8)
 }
}
assert.throws(()=>rig.validate({...meta,contact:{...cfg,fingers:['unknown']}},lib))
assert.throws(()=>rig.validate(meta,{...lib,response:{bad:[5,1]}}))
// Measure both hands during every ordered pair of manual presets and
// automatic following. Start a new change midway through release as well.
{
 const p=ctl.pose('wave',1.2)
 const points=p=>{const q=rig.solve(meta,p);return ['R','L'].flatMap(side=>(side==='R'?q.rightHand:q.leftHand).joints.map(f=>rig.handModel.world(meta,side==='R'?q.hand:q.handL,f.world[3],side)))}
 let peakStep=0,peakAcc=0,worst,step
 for(const src of ['auto',...Object.keys(lib.handPoses)])for(const end of ['auto',...Object.keys(lib.handPoses)]){
  const ov=ctl.hands();ov.set(src,p,true);ov.set(end,p)
  let prev=points(ov.sample(p)),vel=prev.map(()=>[0,0])
  for(let i=1;i<=51;i++){
   ov.advance(1/60)
   const pts=points(ov.sample(p))
   const speeds=pts.map(([x,y],j)=>[x-prev[j][0],y-prev[j][1]])
   speeds.forEach(([x,y],j)=>{
    const d=Math.hypot(x,y),a=Math.hypot(x-vel[j][0],y-vel[j][1])
    if(d>peakStep){peakStep=d;step=[src,end,i,j]}
    if(a>peakAcc){peakAcc=a;worst=[src,end,i,j]}
   });vel=speeds;prev=pts
  }
 }
 stats.handTransitions={peakAcc,worst,peakStep,step}
 assert(peakAcc<1&&peakStep<4)
 const test=ctl.hands()
 for(const [id,time]of [['gather',.1],['auto',.08],['open',.23],['guide',.11],['hold',.2],['auto',.82]]){
  const a=points(test.sample(p))
  test.set(id,p)
  assert.deepEqual(a,points(test.sample(p)))
  test.advance(time)
 }
 assert.deepEqual(test.sample(p),p)
}
console.log(stats)
assert(stats.maxHoldError<.5&&stats.minSupportMargin>10)
assert(stats.cutJump<1e-6&&stats.cutStep<10&&stats.peakStep<9)
assert(stats.peakAccel<1.1&&stats.cutAccel<2&&stats.contactWeightStep<.3)
const dir=path.join(root,'Reports','0.7.11')
fs.mkdirSync(dir,{recursive:true})
fs.writeFileSync(path.join(dir,'foundation-check.json'),JSON.stringify(stats,null,2)+'\n')
console.log('PASS')
