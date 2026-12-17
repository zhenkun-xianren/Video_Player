// End-to-end motion check in the demo clock. Projected distances include
// shoulder motion and torso response. Angles are solved joint angles.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {root,model}=require('./local.cjs'),rig=require('./engine.js')
const meta=require(path.join(model,'model.json'))
const rate=60,span=a=>Math.max(...a)-Math.min(...a)
const delta=(a,b)=>a.map((x,i)=>x-b[i])
const length=v=>Math.hypot(...v)
function measure(lib){
 const ctl=rig.create(meta,lib)
 const point=t=>{
   const q=rig.solve(meta,ctl.decorate(ctl.pose('demo',t),t))
   const finger=q.rightHand.joints.find(j=>j.name==='index')
   return {arm:q.pose.upper,elbow:q.points[3],fore:q.pose.fore,wrist:q.points[4],
     tip:rig.handModel.world(meta,q.hand,finger.world.at(-1)),other:q.left[2]}
 }
 function period(a,b){
   const n=Math.round(rate*(b-a))
   const poses=Array.from({length:n+1},(_,i)=>point(a+i/rate))
   const velocity=poses.slice(1).map((p,i)=>delta(p.tip,poses[i].tip))
   const steps=velocity.map(length)
   const acceleration=velocity.slice(1).map((v,i)=>length(delta(v,velocity[i])))
   const result={start:a,end:b,armSwing:span(poses.map(p=>p.arm)),peakStep:Math.max(...steps),
     peakStepChange:Math.max(...acceleration),slowSamples:steps.filter(x=>x<.25).length}
   for(const key of ['elbow','wrist','tip','other']){
     result[key]=[0,1].map(i=>span(poses.map(p=>p[key][i])))
   }
   return result
 }
 return {entry:period(3,4.8),wave:period(4.8,6.2),lower:period(6,7.2),
   nod:period(12,12.6),return:period(12.6,13.62)}
}
const current=require('./motions.json'),now=measure(current)
const result={sampleRate:rate,current:now}
assert.equal(current.actions.demo.duration,16)
assert(now.entry.slowSamples<7,'pause before greeting')
assert(now.wave.armSwing>10&&now.wave.armSwing<17,'upper arm swing')
assert(now.wave.elbow[0]>7&&now.wave.elbow[1]>11&&now.wave.elbow[1]<24)
assert(now.wave.wrist[0]>now.wave.elbow[0]&&now.wave.tip[0]>now.wave.wrist[0])
assert(now.lower.armSwing>31&&now.lower.peakStep<8)
assert(now.nod.armSwing>4&&now.nod.elbow[1]>10)
assert(now.return.peakStep<7&&now.return.peakStepChange<.8)
if(process.argv[2]){
 const prior=require(path.resolve(process.argv[2],'motions.json'))
 assert.deepEqual(prior.actions.demo.speech,current.actions.demo.speech)
 assert.deepEqual(prior.handPoses,current.handPoses)
 assert.deepEqual(Object.keys(prior.actions),Object.keys(current.actions))
 const old=measure(prior)
 result.previous=old
 assert(now.wave.armSwing>old.wave.armSwing&&now.wave.elbow[0]>old.wave.elbow[0])
 assert(now.entry.slowSamples<old.entry.slowSamples&&now.entry.peakStep<old.entry.peakStep)
 assert(now.return.peakStep<old.return.peakStep&&now.return.peakStepChange<old.return.peakStepChange)
}
const dir=path.join(root,'Reports',require('./package.json').version)
fs.mkdirSync(dir,{recursive:true})
fs.writeFileSync(path.join(dir,'gesture-check.json'),JSON.stringify(result,null,2)+'\n')
for(const [name,data]of [['previous',result.previous],['current',now]]){
 if(!data)continue
 for(const [k,v]of Object.entries(data))console.log(name,k,[v.armSwing,...v.elbow,v.peakStep,v.peakStepChange,v.slowSamples].map(n=>n.toFixed(2)).join(' '))
}
console.log('PASS: gesture timing and projected motion')
