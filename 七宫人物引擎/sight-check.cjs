// Exercise the same fitted skeleton, dialogue holds and layers used by B.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const {bind,root}=require('./b-local.cjs'),{meta,lib,rig}=bind()
const pack=structuredClone(require('./sight-examples.json'))
pack.actions.push({id:'lookAndWave',title:'复用视线',duration:3.8,clips:[
 {action:'wave',zones:['armR','armL','feet'],at:0},
 {action:'sideLook',zones:['face'],at:.15,span:3.1}
]})
const {engine,model}=require('./action-kit.js').install(rig,meta,lib,pack)
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
const delta=(a,b)=>Math.max(...a.map((item,i)=>distance(item,b[i])))
const stats={frames:0,cuts:0,halfSeconds:[],rateError:0,jump:0,ankleError:0,maxGazeStep:0,maxShortTurn:0}
const pose=(id,t)=>rig.solve(model,engine.pose(id,t))
function observe(q){
 stats.frames++
 for(const s of ['R','L']){
   const j=model.joints['ankle'+s]
   stats.ankleError=Math.max(stats.ankleError,distance(rig.xy(q['shin'+s],j),rig.xy(q['shoe'+s],j)))
 }
 assert(Math.hypot(...q.gaze)<=1.0000001)
 assert(Math.min(q.groundR.lift,q.groundL.lift)<1e-7)
 return [q.gaze,q.points[0],q.points[1],q.spine.hip,q.spine.ribs,q.left[3],q.points[5],q.legs.R.toe,q.legs.L.toe]
}
const measure=q=>[q.gaze[0],q.pose.tilt,q.pose.turn]
const final=measure(pose('sideLook',1.75))
assert(final[0]>.8&&final[1]>4&&final[2]>4)
for(let i=0;i<=180;i++){
 const t=i/120
 measure(pose('sideLook',t)).forEach((value,j)=>{
   if(value>=final[j]/2)stats.halfSeconds[j]??=t
 })
}
const [eye,neck,body]=stats.halfSeconds
assert(eye+.055<neck&&neck+.085<body)
for(const action of pack.actions){
 let last
 for(let i=0;i<=action.duration*60;i++){
   const t=i/60,q=pose(action.id,t)
   observe(q)
   if(last)stats.maxGazeStep=Math.max(stats.maxGazeStep,distance(q.gaze,last))
   last=q.gaze
   if(action.id==='passingLook'&&t<1)stats.maxShortTurn=Math.max(stats.maxShortTurn,Math.abs(q.pose.turn))
 }
 const test=engine.pose(action.id,.57)
 engine.pose(action.id,.1)
 assert.deepEqual(test,engine.pose(action.id,.57))
 assert(engine.pose(action.id,action.duration).sightFlow.every(x=>Math.abs(x)<1e-7))
}
assert(stats.maxShortTurn<.3&&stats.maxGazeStep<.23)
assert(pose('passingLook',1.8).pose.turn< -4)
const reversal=pose('switchLook',1.59)
assert(reversal.gaze[0]>.65&&reversal.pose.tilt>1&&reversal.pose.turn< -1)
const layered=pose('lookAndWave',1.39)
assert(layered.pose.Bwave>.8&&layered.pose.stride<-.95&&layered.gaze[0]>.7)
const hand=pose('guide',1)
assert(hand.eyeRay&&hand.gaze[0]>.8)
const neutral=observe(pose('idle',0))
assert(delta(observe(pose('sideLook',3.3)),neutral)<1e-6)
function cuts(rate){
 const pl=engine.player('sideLook'),samples=[]
 pl.seek(.57)
 const capture=()=>observe(rig.solve(model,pl.sample()))
 for(const [id,n]of [['switchLook',17],['sideLook',0],['listen',62],['lookAndWave',35],
   ['think',53],['guide',22],['passingLook',13],['idle',43]]){
   const old=capture()
   pl.play(id);stats.cuts++
   stats.jump=Math.max(stats.jump,delta(old,capture()))
   for(let i=1;i<=n*rate/30;i++){
     pl.advance(1/rate,false,true)
     if(i%(rate/30)===0)samples.push(capture())
   }
 }
 assert(delta(capture(),neutral)<1e-5)
 return samples
}
function pointer(rate){
 const tr=require('./sight.js').preview(),raw=engine.pose('idle',0),out=[]
 for(const [x,y,n]of [[1,0,3],[-.9,-.3,21],[.7,.7,14],[0,0,52]]){
   tr.aim(x,y)
   for(let i=1;i<=n*rate/30;i++){
     tr.advance(1/rate)
     if(i%(rate/30)===0)out.push(observe(rig.solve(model,engine.decorate(raw,0,{breath:false,look:tr.value,tracking:tr.flow}))))
   }
 }
 assert(!tr.moving&&delta(out.at(-1),neutral)<1e-6)
 return out
}
for(const trial of [cuts,pointer]){
 const reference=trial(30)
 for(const hz of [60,120])trial(hz).forEach((sample,i)=>stats.rateError=Math.max(stats.rateError,delta(sample,reference[i])))
}
console.log(stats)
assert(stats.rateError<1e-6&&stats.jump<1e-6&&stats.ankleError<1e-7)
const folder=path.join(root,'Reports',require('./package.json').version)
fs.mkdirSync(folder,{recursive:true})
fs.writeFileSync(path.join(folder,'sight-check.json'),JSON.stringify(stats,null,2)+'\n')
