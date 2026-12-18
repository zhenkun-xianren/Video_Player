// Inspect nine points in skull space. At each cut measure the largest
// change in displacement between successive 60 Hz samples, then monitor
// the rest of the first second for a deferred impulse.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {root,model}=require('./local.cjs')
const meta=require(path.join(model,'model.json')),lib=require('./motions.json')
const rig=require('./engine.js'),skin=require('./skin.js'),{parts}=require('./bunches.js')
const ctl=rig.create(meta,lib),rate=60
const layout={...meta,layers:{...meta.layers,...Object.fromEntries(parts.map(({id,box})=>[id,{box}]))}}
const locations={coilR:[127,202],arcR:[91,189],rollR:[178,161],cheekR:[186,120],coilL:[377,223],loopL:[390,175],arcL:[360,129],rollL:[328,117],cheekL:[302,118]}
const pins=Object.entries(locations).map(([id,p])=>skin.pin(layout,id,p))
const distance=([a,b],[c,d])=>Math.hypot(a-c,b-d)
const diff=([a,b],[c,d])=>[a-c,b-d]
function measure(api){
 const c=api.create(meta,lib),cuts=[],recovery=[]
 for(const [id,action]of Object.entries(lib.actions)){
   if(['basic','idle'].includes(id))continue
   for(const [i,u]of [.11,.17,.28,.34,.48,.56,.65,.72,.78,.88].entries()){
     const player=c.player(id)
     function snapshot(){
       const q=api.solve(meta,c.decorate(player.sample(),player.elapsed))
       const [a,b,h,k,x,y]=q.head
       return pins.map(anchor=>{
         const [u,v]=anchor(q)
         return [a*(u-x)+b*(v-y),h*(u-x)+k*(v-y)]
       })
     }
     player.seek(action.duration*u-1/rate)
     let first=snapshot()
     player.advance(1/rate)
     let now=snapshot(),peak=0
     player.play(['listen','wave','nod','guide','idle'][i%5])
     assert(snapshot().every((p,j)=>distance(p,now[j])<1e-6),'cut changes the visible position')
     for(let k=0;k<rate;k++){
       player.advance(1/rate)
       const next=snapshot()
       const change=Math.max(...next.map((pt,j)=>distance(diff(pt,now[j]),diff(now[j],first[j]))))
       if(!k)cuts.push(change)
       else peak=Math.max(peak,change)
       first=now;now=next
     }
     recovery.push(peak)
   }
 }
 function summary(values){
   const sorted=[...values].sort((a,b)=>a-b)
   return {mean:values.reduce((s,v)=>s+v,0)/values.length,p95:sorted[Math.ceil(sorted.length*.95)-1],peak:sorted.at(-1)}
 }
 return {cases:cuts.length,atCut:summary(cuts),following:summary(recovery)}
}
const stats={rate,current:measure(rig)}
assert(stats.current.atCut.peak<.4&&stats.current.following.peak<.4)
if(process.argv[2]){
 stats.previous=measure(require(path.resolve(process.argv[2],'engine.js')))
 assert(stats.current.atCut.mean<.4*stats.previous.atCut.mean)
 assert(stats.current.following.peak<stats.previous.following.peak)
}
// No real-time air input in this mode: the same held head must produce
// exactly the same locks. When the head moves, the roots remain attached.
const calm=(p,t)=>rig.solve(meta,ctl.decorate(p,t,{wind:1,breeze:0,breath:false,blink:false}))
const still=ctl.pose('idle',0)
assert.deepEqual(rig.looseHair(calm(still,0)),rig.looseHair(calm(still,2.31)))
const scene=ctl.player('wave')
scene.seek(.81)
const ref=rig.looseHair(calm(still,0))
const roots=ref.map((l,j)=>skin.pin(layout,require('./locks.js').parents[j],l.points[0]))
let peakError=0
for(let i=0;i<300;i++){
 if(i%23===0){
   const before=scene.sample()
   scene.play(['tilt','listen','nod','greet','confirm'][Math.floor(i/23)%5])
   assert.deepEqual(scene.sample().locks,before.locks)
 }
 scene.advance(1/rate)
 const q=calm(scene.sample(),scene.elapsed)
 for(const [j,lock]of rig.looseHair(q).entries())peakError=Math.max(peakError,distance(roots[j](q),lock.points[0]))
}
stats.attachmentError=peakError
assert(peakError<1e-6)
function play(rate){
 const s=ctl.player('wave')
 s.seek(.81);s.play('listen')
 for(let j=0;j<rate/2;j++)s.advance(1/rate)
 const sample=s.sample()
 s.seek(.5)
 assert.deepEqual(s.sample(),ctl.pose('listen',.5))
 return sample.locks
}
const reference=play(30)
for(const h of [60,120,144])assert(play(h).every((v,i)=>Math.abs(v-reference[i])<1e-8))
const active={idle:'自然',wave:'微笑',listen:'专注',nod:'浅笑',talk:'自然',guide:'侧望',tilt:'好奇'}
for(const [id,label]of Object.entries(active)){
 for(let i=0;i<lib.actions[id].duration*rate;i++)assert.equal(ctl.expressionLabel(id,i/rate),label)
}
const runs={}
for(const id of ['nod','greet','confirm','demo']){
 let held=false,n=0
 for(let i=0;i<lib.actions[id].duration*rate;i++){
   const t=i/rate,p=ctl.decorate(ctl.pose(id,t),t)
   if(!held&&p.eyes)n++
   held=p.eyes
 }
 runs[id]=n
}
assert.deepEqual(runs,{nod:1,greet:0,confirm:1,demo:3})
stats.eyeClosures=runs
const dir=path.join(root,'Reports',require('./package.json').version)
fs.mkdirSync(dir,{recursive:true})
fs.writeFileSync(path.join(dir,'handover-check.json'),JSON.stringify(stats,null,2)+'\n')
console.log(stats)
