// Test step timing through the same imported packs and player used on the desktop.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const {bind,root}=require('./b-local.cjs'),{meta,lib,rig}=bind()
const {firstStep}=require('./transition.js')
const feet=require('./footwork.js'),pack=structuredClone(require('./handoff-examples.json'))
// A small foot movement followed by a full step must retain both beats.
pack.actions.push({id:'probeTap',title:'试探之后再迈步',duration:3.8,
 tracks:{stride:[[0,0],[.65,0],[.9,-.22],[1.13,0],[1.92,1],[2.55,1],[3.55,0]]}})
const {model,lib:motions,engine}=require('./action-kit.js').install(rig,meta,lib,pack)
const step=id=>firstStep(motions,motions.actions[id])
const near=(a,b,tag='')=>assert(Math.abs(a-b)<1e-7,tag+' '+a+' vs '+b)
near(step('pauseListen').start,.8);near(step('pauseWave').start,.8)
near(step('nodThenStep').start,.53+.21*3.3/3.5)
near(step('basic').start,.63)
assert.equal(step('probeTap').side,0)
assert.equal(step('idle'),null)
const cue=firstStep({delays:{stride:.15},curves:{test:{tracks:['stride'],keys:[[0,0],[.2,0],[.9,-1],[2,0]]}}},{duration:3,parts:[[.6,'test']]})
for(const [t,key]of [[cue.start,.2],[cue.at,.9]]){
 const x=t-.6
 near(x-.6*x/2*(1-x/2),key)
}
// At zero stride the feet coincide with the base stance. A cut 0.1 ms
// later must not suddenly skip the anticipation of the incoming gesture.
const startAt=t=>{
 const p=engine.player('wave');p.seek(t);p.play('listen')
 return Array.from({length:31},(_,i)=>p.sample(i/30).stride)
}
const a=startAt(.21),b=startAt(.2101)
const stats={cuts:0,samples:0,phaseError:0,jump:0,frameError:0,peakToe:0,
 takeoffSensitivity:Math.max(...a.map((x,i)=>Math.abs(x-b[i])))}
assert(stats.takeoffSensitivity<.002,JSON.stringify(stats))
const delta=(a,b)=>Math.max(...a.map((x,i)=>Math.hypot(x[0]-b[i][0],x[1]-b[i][1])))
function sample(p){
 assert(Math.abs(p.stride)<=1+1e-9)
 const q=rig.solve(model,p),j=model.joints
 assert(Math.min(q.groundR.lift,q.groundL.lift)<1e-8)
 near(q.legs.R.weight+q.legs.L.weight,1)
 stats.samples++
 return [q.legs.R.toe,q.legs.L.toe,q.legs.R.knee,q.legs.L.knee,rig.xy(q.pelvis,j.hip),q.points[1]]
}
function cut(p,id){
 const prev=sample(p.sample())
 p.play(id)
 stats.cuts++
 stats.jump=Math.max(stats.jump,delta(prev,sample(p.sample())))
}
for(const src of ['listen','wave'])for(const id of ['pauseListen','pauseWave','nodThenStep','probeTap','basic']){
 const p=engine.player(src);p.seek(1.3);cut(p,id)
 let prev
 for(let i=0;i<=120;i++){
   const t=i/60,raw=p.sample(t),q=sample(raw)
   if(prev)stats.peakToe=Math.max(stats.peakToe,delta(q.slice(0,2),prev))
   prev=q.slice(0,2)
   if(t>=.72)stats.phaseError=Math.max(stats.phaseError,Math.abs(raw.stride-engine.pose(id,t).stride))
   if(t<step(id).start)assert(raw.stride*(src==='listen'?1:-1)>=-1e-9)
 }
}
assert(stats.peakToe<2.5)
assert(stats.phaseError<1e-7)
function chain(hz){
 const p=engine.player('wave'),points=[]
 p.seek(.68)
 for(const [id,frames]of [['pauseListen',8],['pauseWave',11],['listen',0],['wave',6],['nodThenStep',26],['listen',9],['pauseWave',55],['idle',40]]){
   cut(p,id)
   for(let i=1;i<=frames*hz/30;i++){
     p.advance(1/hz,false,true)
     if(i%(hz/30)===0)points.push(sample(p.sample()))
   }
 }
 near(p.sample().stride,0)
 return points
}
const baseline=chain(30)
for(const f of [60,120])chain(f).forEach((q,i)=>stats.frameError=Math.max(stats.frameError,delta(q,baseline[i])))
assert(stats.frameError<1e-6)
assert(stats.jump<1e-6)
// Preserve momentum when another command hits precisely at the centre.
for(const v of [-1.8,1.8]){
 const h=feet.handoff(0,v,step('pauseListen'))
 assert(Math.abs(feet.advance(h,1e-6,0)/1e-6-v)<.0001)
}
console.log(stats)
const out=path.join(root,'Reports',require('./package.json').version)
fs.mkdirSync(out,{recursive:true})
fs.writeFileSync(path.join(out,'handoff-check.json'),JSON.stringify(stats,null,2)+'\n')
