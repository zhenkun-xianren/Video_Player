// Run without an old checkout. Compare motion-on and motion-off against
// identical landmarks. Exercise the live player, seeks, loops and cuts.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const skin=require('./skin.js'),{bind,root}=require('./b-local.cjs')
const {meta,lib,ctl,rig}=bind()
const reel=require('./conversation.js').rehearsal(ctl,meta,lib,require('./take.cjs').take())
const hz=60,report={samples:0,hz,cutJump:0,cuts:0,holds:0,clockError:0,peaks:{}}
const pins=[[141,255],[167,277],[309,279],[335,262]].map(a=>skin.pin(meta,'coat',a))
const maxDelta=(a,b)=>Math.max(...a.map((n,i)=>Math.abs(n-b[i])))
const output=q=>pins.map(f=>f(q)).flat().concat(...['R','L'].map(k=>{
 const d=q.sleeveContact[k]
 return [d.trail,d.flareLag,d.sway,d.frill]
}))
const read=p=>rig.solve(meta,p)
let last,speed
for(let f=0;f<=hz*reel.duration;f++){
 const t=f/hz,s=reel.sample(t)
 const options={articulation:s.voice,delivery:s.delivery,deliveryGain:s.gain}
 const p=ctl.decorate(s.raw,s.elapsed,options)
 const q=read(p),staticPose=read({...p,sleeveMotion:false})
 for(const name of ['points','left','head','pelvis','shoeR','shoeL','hand','handL'])
   assert.deepEqual(q[name],staticPose[name],name+' changed at '+t)
 assert(p.sleeveFlow.every(Number.isFinite))
 for(const side of ['R','L']){
   const d=q.sleeveContact[side],still=staticPose.sleeveContact[side]
   assert.deepEqual(d.opening,still.opening)
   for(const k of ['trail','flareLag','sway','frill']){
     const key=side+k
     report.peaks[key]=Math.max(report.peaks[key]||0,Math.abs(d[k]))
     assert(still[k]===0)
   }
   assert(d.trail>=-2.4&&d.trail<=8)
 }
 const now=pins.map(pin=>pin(q)).flat()
 if(last){
   const v=now.map((x,i)=>x-last[i])
   if(speed){
     const change=Math.max(...pins.map((_,i)=>Math.hypot(v[2*i]-speed[2*i],v[2*i+1]-speed[2*i+1])))
     report.delta=Math.max(report.delta||0,change)
     if(t>14.1&&t<=14.51)report.turn=Math.max(report.turn||0,change)
   }
   speed=v
 }
 last=now
 report.samples++
}
assert(report.peaks.Ltrail>3&&report.peaks.Rtrail>1&&report.peaks.Lsway>1&&report.peaks.Rsway>1)
assert(report.delta<.6&&report.turn<.5)
for(const id of ['think','listen']){
 const a=ctl.player(id)
 a.advance(lib.actions[id].hold+1,false,true)
 const flow=a.sample().sleeveFlow
 // The sustained posture keeps moving. The cuff follows the live wrist,
 // and its residual must decay as the arm settles into support.
 const residual=values=>Math.max(...values.filter((_,j)=>j%3===0).map(Math.abs))
 assert(residual(flow)>.03&&residual(flow)<.7)
 a.advance(4,false,true)
 const quiet=a.sample().sleeveFlow
 assert(residual(quiet)<.1&&residual(quiet)<residual(flow))
 const held=output(read(a.sample()))
 a.play('wave')
 assert(maxDelta(held,output(read(a.sample())))<1e-7)
 report.holds++
}
for(const id of Object.keys(lib.actions)){
 const d=lib.actions[id].duration
 const loop=ctl.pose(id,d).sleeveFlow
 assert(loop.every((v,j)=>j%3===2||Math.abs(v)<1e-8),id+' loop')
}
function run(rate){
 const p=ctl.player('wave'),trace=[]
 for(const [name,ticks]of [['think',17],['listen',11],['wave',14],['guide',13],['talk',8],['idle',15]]){
   for(let i=0;i<ticks*rate/30;i++){
     p.advance(1/rate)
     const raw=p.sample()
     assert(raw.sleeveFlow.every(Number.isFinite))
   }
   const before=output(read(p.sample()))
   trace.push(...before)
   p.play(name)
   const jump=maxDelta(before,output(read(p.sample())))
   report.cutJump=Math.max(report.cutJump,jump)
   report.cuts++
 }
 return trace
}
const ref=run(30)
for(const rate of [60,120])report.clockError=Math.max(report.clockError,maxDelta(ref,run(rate)))
assert(report.cutJump<1e-6&&report.clockError<1e-6)
const held=output(read(ctl.pose('wave',.49)))
ctl.pose('wave',2)
assert.deepEqual(output(read(ctl.pose('wave',.49))),held)
const dir=path.join(root,'Reports',require('./package.json').version)
fs.mkdirSync(dir,{recursive:true})
fs.writeFileSync(path.join(dir,'sleeve-motion-check.json'),JSON.stringify(report,null,2))
console.log(report)
