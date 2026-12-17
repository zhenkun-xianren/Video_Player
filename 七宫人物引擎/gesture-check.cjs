// End-to-end motion check in the demo clock. Projected distances include
// shoulder motion and torso response. Angles are solved joint angles.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {root,model,elbowAngle}=require('./local.cjs'),rig=require('./engine.js')
const meta=require(path.join(model,'model.json'))
const rate=60,span=a=>Math.max(...a)-Math.min(...a)
const delta=(a,b)=>a.map((x,i)=>x-b[i])
const length=v=>Math.hypot(...v)
function measure(lib){
 const ctl=rig.create(meta,lib)
 const point=t=>{
   const q=rig.solve(meta,ctl.decorate(ctl.pose('demo',t),t))
   const finger=q.rightHand.joints.find(j=>j.name==='index')
   return {arm:q.pose.upper,angle:elbowAngle(q),elbow:q.points[3],wrist:q.points[4],
     tip:rig.handModel.world(meta,q.hand,finger.world.at(-1)),other:q.left[2]}
 }
 function period(a,b){
   const n=Math.round(rate*(b-a))
   const poses=Array.from({length:n+1},(_,i)=>point(a+i/rate))
   const velocity=poses.slice(1).map((p,i)=>delta(p.tip,poses[i].tip))
   const steps=velocity.map(length)
   const acceleration=velocity.slice(1).map((v,i)=>length(delta(v,velocity[i])))
   const angles=poses.map(p=>p.angle)
   const minAngle=Math.min(...angles)
   const maxAngleStep=Math.max(...angles.slice(1).map((x,i)=>Math.abs(x-angles[i])))
   const result={start:a,end:b,minAngle,minTime:a+angles.indexOf(minAngle)/rate,
     angleRange:span(angles),maxAngleStep,armSwing:span(poses.map(p=>p.arm)),peakStep:Math.max(...steps),
     peakStepChange:Math.max(...acceleration),slowSamples:steps.filter(x=>x<.25).length}
   for(const key of ['elbow','wrist','tip','other']){
     result[key]=[0,1].map(i=>span(poses.map(p=>p[key][i])))
   }
   return result
 }
 return {snapshot:point(137/30).angle,entry:period(3,4.8),wave:period(4.8,6.2),lower:period(6,7.2),
   nod:period(12,12.6),return:period(12.6,13.62)}
}
// Exercise the entire flexion range, including user-adjustable poses.
// Check signed triangle area in the upper-arm frame to detect inversion.
function checkSleeve(){
 const skin=require('./skin.js')
 assert(skin.has('upperR'))
 const {verts,tri}=skin.mesh(meta,'upperR')
 const area=([a,b],[c,d],[e,f])=>(c-a)*(f-b)-(d-b)*(e-a)
 const rest=tri.map(([a,b,c])=>area(verts[a],verts[b],verts[c]))
 for(const [,,weights] of verts)assert(Math.abs(weights.reduce((s,[,w])=>s+w,0)-1)<1e-7)
 const idle=rig.create(meta,current).pose('idle',0)
 let minRatio=Infinity,maxRatio=-Infinity
 for(let fore=0;fore<=110;fore++){
   const q=rig.solve(meta,{...idle,fore})
   const pts=verts.map(v=>skin.bind(v,q))
   for(const [i,[a,b,c]] of tri.entries()){
     const ratio=area(pts[a],pts[b],pts[c])/rest[i]
     minRatio=Math.min(minRatio,ratio)
     maxRatio=Math.max(maxRatio,ratio)
   }
 }
 assert(minRatio>.35&&maxRatio<1.5,'inverted or overstretched upper sleeve')
 return {triangles:tri.length,minRatio,maxRatio}
}
const current=require('./motions.json'),now=measure(current)
const result={sampleRate:rate,current:now,sleeve:checkSleeve()}
assert(now.snapshot>89&&now.snapshot<97,'forearm at reference pose')
assert(now.entry.minAngle>73&&now.entry.minAngle<80,'inward greeting')
assert(now.wave.minAngle>73&&now.wave.angleRange>20,'preserve forearm swing')
assert(now.nod.minAngle>80&&now.nod.minAngle<88,'confirmation elbow angle')
for(const name of ['entry','wave','lower','nod','return']){
 assert(now[name].maxAngleStep<3,'elbow angular step: '+name)
}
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
 assert.deepEqual(prior.actions,current.actions)
 assert(now.entry.minAngle>old.entry.minAngle+14&&now.nod.minAngle>old.nod.minAngle+14)
 assert(Math.abs(now.wave.armSwing-old.wave.armSwing)<1)
 assert(now.wave.elbow[0]>.9*old.wave.elbow[0]&&now.wave.elbow[1]>.9*old.wave.elbow[1])
 assert(now.entry.slowSamples<=old.entry.slowSamples&&now.entry.peakStep<=old.entry.peakStep)
 assert(now.return.peakStep<=old.return.peakStep&&now.return.peakStepChange<=old.return.peakStepChange)
}
const dir=path.join(root,'Reports',require('./package.json').version)
fs.mkdirSync(dir,{recursive:true})
fs.writeFileSync(path.join(dir,'gesture-check.json'),JSON.stringify(result,null,2)+'\n')
for(const [name,data]of [['previous',result.previous],['current',now]]){
 if(!data)continue
 console.log(name,'reference angle',data.snapshot.toFixed(1))
 for(const [k,v]of Object.entries(data))if(k!=='snapshot')console.log(name,k,[v.minAngle,v.armSwing,...v.elbow,v.peakStep,v.peakStepChange,v.slowSamples].map(n=>n.toFixed(2)).join(' '))
}
console.log('PASS: gesture timing and projected motion')
