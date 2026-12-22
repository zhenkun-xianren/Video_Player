// Verify the solver through a real imported action, held poses and cuts.
const {bind,root}=require('./b-local.cjs'),{meta,ctl,rig,lib}=bind()
const spine=require('./spine.js'),kit=require('./action-kit.js')
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const version=require('./package.json').version
const dist=(u,v)=>Math.hypot(...u.map((x,i)=>x-v[i]))
const equal=(a,b)=>assert(dist(a,b)<1e-7,JSON.stringify({a,b}))
const quiet={rise:0,lift:0,forward:0,back:0,reach:0}
const mirror=([a,b,c,d,e])=>[-a,b,-c,-d,-e]
const high={...quiet,lift:1}
for(const active of [high,{...quiet,rise:4},{...quiet,forward:1},{...quiet,reach:1,forward:.42},{...quiet,back:1}]){
 const left=spine.demand({L:active,R:quiet}),right=spine.demand({R:active,L:quiet})
 equal(left,mirror(right));assert(Math.abs(left[0])>.4)
 const both=spine.demand({L:active,R:active})
 equal(both,mirror(both))
}
assert(spine.demand({R:high,L:high})[1]<-2)
const fold={...quiet,forward:1}
assert(spine.demand({R:fold,L:fold})[1]>2)
assert.equal(spine.support({stride:-.5},0),0)
assert.equal(spine.support({stride:.5},0),0)
assert.equal(spine.support({stride:0},0),1)
const sim=spine.simulator(120),times=[],target=spine.demand({R:quiet,L:high})
for(let i=0;i<120;i++){
 const values=sim.step({R:quiet,L:high})
 for(const j of [0,2,4])if(!times[j]&&values[j]/target[j]>.5)times[j]=(i+1)/120
 if(i===23){
   const cut=spine.simulator(120,{origin:{spineFlow:values}})
   equal(cut.step({R:quiet,L:high}),sim.step({R:quiet,L:high}))
 }
}
assert(times[0]<times[2]&&times[2]<times[4])
for(let i=0;i<240;i++)sim.step({R:quiet,L:quiet})
equal(sim.state,Array(10).fill(0))
const stats={frames:0,clips:0,cuts:0,halfResponse:[times[0],times[2],times[4]],step:0,acceleration:0,cutJump:0,rateError:0,soleDrift:0,hingeGap:0,peaks:[0,0,0,0,0],neck:0}
const {xy}=rig,j=meta.joints
function sample(raw){
 const q=rig.solve(meta,raw),d=q.spine
 const off=rig.solve(meta,{...raw,spineFlow:null})
 stats.frames++
 stats.neck=Math.max(stats.neck,dist(off.points[1],q.points[1]))
 for(const [i,key]of ['chest','flex','lumbar','roll','dx'].entries())stats.peaks[i]=Math.max(stats.peaks[i],Math.abs(d[key]))
 stats.hingeGap=Math.max(stats.hingeGap,dist(d.waist,xy(q.torso,d.joint)),dist(d.hip,xy(q.pelvis,j.hip)),dist(d.sternum,q.girdle.L.sternum),dist(d.sternum,q.girdle.R.sternum),dist(q.points[1],xy(q.neckB,j.neck)))
 for(const s of ['R','L']){
   stats.soleDrift=Math.max(stats.soleDrift,dist(q['shoe'+s],off['shoe'+s]))
   equal(xy(q['shin'+s],j['ankle'+s]),xy(q['shoe'+s],j['ankle'+s]))
 }
 const points=[d.hip,d.waist,d.ribs,d.sternum,q.points[1]].flat()
 assert(points.every(Number.isFinite)&&d.room>=0&&d.room<=1)
 return points
}
for(const [id,clip]of Object.entries(lib.actions)){
 let prev,vel
 stats.clips++
 for(let i=0;i<=clip.duration*30;i++){
   const x=sample(ctl.pose(id,i/30))
   if(prev){
     const v=x.map((a,k)=>a-prev[k])
     stats.step=Math.max(stats.step,...v.map(Math.abs))
     if(vel)stats.acceleration=Math.max(stats.acceleration,...v.map((a,k)=>Math.abs(a-vel[k])))
     vel=v
   }
   prev=x
 }
 equal(ctl.pose(id,0).spineFlow,Array(10).fill(0))
 equal(ctl.pose(id,clip.duration).spineFlow,Array(10).fill(0))
}
function play(fps){
 const player=ctl.player('idle'),out=[]
 for(const id of ['wave','listen','think','both','bashful','conjure','idle']){
   const last=sample(player.sample())
   player.play(id)
   stats.cutJump=Math.max(stats.cutJump,dist(last,sample(player.sample())));stats.cuts++
   for(let n=0;n<44;n++){
     for(let k=0;k<fps/30;k++)player.advance(1/fps)
     out.push(sample(player.sample()))
   }
 }
 return out
}
const reference=play(30)
for(const hz of [60,120])play(hz).forEach((x,k)=>stats.rateError=Math.max(stats.rateError,dist(x,reference[k])))
const shrug={id:'singleShrug',title:'单侧耸肩',duration:2.6,tracks:{clavR:[[0,0],[.6,4],[1.65,4],[2.6,0]]}}
const pack={schema:1,rig:'daily-b',actions:[shrug]}
const {engine,model}=kit.install(rig,meta,lib,pack)
const posed=rig.solve(model,engine.pose(shrug.id,1.4))
stats.importedChest=posed.spine.chest
assert(stats.importedChest>.25)
const pose=sample(ctl.pose('listen',1.5))
sample(ctl.pose('think',1.2))
equal(pose,sample(ctl.pose('listen',1.5)))
console.log(stats)
assert(stats.rateError<1e-6&&stats.cutJump<1e-6&&stats.soleDrift<1e-8&&stats.hingeGap<1e-7)
assert(stats.peaks.every((v,i)=>v>[2,3,1,.6,1][i])&&stats.neck<13)
assert(stats.step<6&&stats.acceleration<3)
const folder=path.join(root,'Reports',version)
fs.mkdirSync(folder,{recursive:true})
fs.writeFileSync(path.join(folder,'spine-check.json'),JSON.stringify(stats,null,2))
