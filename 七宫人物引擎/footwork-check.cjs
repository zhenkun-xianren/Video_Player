// Validate articulated legs against the actual foot contacts, including
// mid-step interruptions. No wall-clock input and no fixed camera crop.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {read,root}=require('./local.cjs'),skin=require('./skin.js'),dialogue=require('./conversation.js')
const distance=([x,y],[u,v])=>Math.hypot(x-u,y-v)
const hz=60,sides=['R','L']
async function test(){
 const {meta,ctl,lib,rig}=await read(),j=meta.joints
 const foot=sides.map(side=>({
   side,toe:skin.pin(meta,'leg'+side,j['toe'+side]),
   ankle:skin.pin(meta,'leg'+side,j['ankle'+side]),
   knee:skin.pin(meta,'leg'+side,j['knee'+side]),
   bow:skin.pin(meta,'leg'+side,side==='R'?[220,642]:[277,637])
 }))
 const stats={samples:0,interruptions:0,landingError:0,seam:0,cutJump:0,peakStep:0,peakCutStep:0,
   peakAccel:0,toeDrift:0,minShoeSeparation:Infinity,maxLift:[0,0],maxStride:[0,0],maxHeel:[0,0]}
 const points=q=>foot.flatMap(({toe,ankle,bow,knee})=>[toe(q),ankle(q),bow(q),knee(q)])
 function check(q){
   const a=q.groundR,b=q.groundL
   assert(Math.min(a.lift,b.lift)<1e-7,'both feet airborne')
   for(const [i,{side,toe}] of foot.entries()){
     const contact=q['ground'+side],shoe=q['shoe'+side]
     const {dx,lift,floor,heel}=contact
     const [x,y]=j['toe'+side],v=toe(q)
     assert(v[1]>645&&v[1]<705)
     stats.maxLift[i]=Math.max(stats.maxLift[i],lift)
     stats.maxStride[i]=Math.max(stats.maxStride[i],Math.abs(dx))
     stats.maxHeel[i]=Math.max(stats.maxHeel[i],heel)
     // Heel pitch must leave the toe at one of the two floor marks.
     if(lift<1e-7){
       const planted=i?[x+19,y+6]:[x-22,y-5]
       stats.toeDrift=Math.max(stats.toeDrift,Math.min(distance(v,[x,y]),distance(v,planted)))
     }
     stats.landingError=Math.max(stats.landingError,distance(v,[x+dx,y+floor-lift]))
     const shank=q['shin'+side],knee=q['knee'+side]
     for(const [joint,parent]of [['knee',knee],['ankle',shoe]]){
       const pivot=j[joint+side]
       stats.seam=Math.max(stats.seam,distance(rig.xy(parent,pivot),rig.xy(shank,pivot)))
     }
   }
   const pts=points(q)
   stats.minShoeSeparation=Math.min(stats.minShoeSeparation,pts[6][0]-pts[2][0])
   stats.samples++
   return pts
 }
 const max=(p,q)=>Math.max(...p.map((v,i)=>distance(v,q[i])))
 function track(poses,cut){
   let prev,velocity
   for(const p of poses){
     const now=check(rig.solve(meta,p))
     if(prev){
       const key=cut?'peakCutStep':'peakStep'
       stats[key]=Math.max(stats[key],max(now,prev))
       const v=now.map((pt,i)=>pt.map((x,j)=>x-prev[i][j]))
       if(velocity&&!cut)stats.peakAccel=Math.max(stats.peakAccel,max(v,velocity))
       velocity=v
     }
     prev=now
   }
 }
 for(const [id,{duration}]of Object.entries(lib.actions)){
   track(Array.from({length:1+Math.round(hz*duration)},(_,i)=>ctl.decorate(ctl.pose(id,i/hz),i/hz)),false)
 }
 const reel=dialogue.rehearsal(ctl,meta,lib,require('./take.cjs').take())
 track(Array.from({length:1+hz*reel.duration},(_,i)=>{
   const s=reel.sample(i/hz)
   return ctl.decorate(s.raw,s.elapsed,{articulation:s.voice,delivery:s.delivery,deliveryGain:s.gain})
 }),false)
 for(const [id,other]of [['listen','wave'],['wave','listen'],['listen','idle'],['wave','think'],['think','listen'],['listen','listen']]){
   for(const t of [.24,.42,.54,.65,.76,.93,1.17,1.67,1.93,2.19,2.24,3.3]){
     const pl=ctl.player(id)
     pl.seek(t)
     const before=points(rig.solve(meta,pl.sample()))
     pl.play(other)
     stats.cutJump=Math.max(stats.cutJump,max(before,points(rig.solve(meta,pl.sample()))))
     const series=[]
     for(let i=0;i<=hz*1.5;i++){series.push(pl.sample());pl.advance(1/hz,false,true)}
     track(series,true)
     stats.interruptions++
   }
 }
 console.log(stats)
 assert(stats.seam<1e-7&&stats.landingError<1e-7&&stats.toeDrift<1e-7)
 assert(stats.minShoeSeparation>44)
 assert(stats.maxLift.every(y=>y>12)&&stats.maxStride.every(x=>x>=19)&&stats.maxHeel.every(x=>x>.23))
 assert(stats.cutJump<1e-6&&stats.peakStep<3.3&&stats.peakAccel<1)
 assert(stats.peakCutStep<5)
 const dir=path.join(root,'Reports',require('./package.json').version)
 fs.mkdirSync(dir,{recursive:true})
 fs.writeFileSync(path.join(dir,'footwork-check.json'),JSON.stringify(stats,null,2)+'\n')
}
test().catch(e=>{console.error(e);process.exitCode=1})
