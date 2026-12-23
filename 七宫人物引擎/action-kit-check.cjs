// Extension contract: new definitions run in the unmodified B player,
// including jumps in time, contact handoffs, and the live reply path.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {bind,root}=require('./b-local.cjs'),kit=require('./action-kit.js')
const template=require('./action-template.json'),examples=require('./action-examples.json')
const {meta,lib,rig,ctl}=bind()
const original=JSON.stringify({meta,lib})
// Older packs can combine faceYaw with sight, speech or an isolated
// head clip. Preserve the other tracks and the length of a silent hold.
{
 const faceYaw=[[0,0],[.5,1],[1,0]],sightX=[[0,0],[.5,-.79],[1,0]]
 const old=kit.install(rig,meta,lib,{schema:1,rig:'daily-b',actions:[
   {id:'oldLook',title:'旧注视',duration:1,tracks:{faceYaw,sightX}},
   {id:'plainLook',title:'注视',duration:1,tracks:{sightX}},
   {id:'oldHold',title:'旧停顿',duration:1,tracks:{faceYaw}}
 ]})
 assert(!old.lib.channels.includes('faceYaw'))
 assert(!Object.hasOwn(old.model.limits,'faceYaw'))
 assert(!Object.keys(old.model.layers).some(k=>/^(side|temple)(Left|Right)$/.test(k)))
 assert.equal(old.lib.actions.oldHold.duration,1)
 for(const t of [0,.25,.5,.75,1]){
   const pose=id=>old.engine.pose(id,t)
   const solve=id=>rig.solve(old.model,pose(id))
   const a=solve('oldLook'),b=solve('plainLook')
   assert.equal(a.faceTurn,undefined)
   assert.deepEqual(a.head,b.head)
   assert.deepEqual(a.gaze,b.gaze)
   assert.deepEqual(solve('oldHold').head,solve('idle').head)
   if(t===.5)assert(a.gaze[0]<-.2)
 }
}
const first=kit.install(rig,meta,lib,examples)
const full=kit.install(rig,first.model,first.lib,template)
const {engine,model}=full,ids=[...first.ids,...full.ids]
const stats={ids,frames:0,contacts:0,peakError:0,peakStep:0,cutJump:0,cuts:0,rateError:0,declined:0,unchanged:0}
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
const points=q=>[...q.points,...q.left]
const delta=(a,b)=>Math.max(...a.map((pt,j)=>distance(pt,b[j])))
assert.equal(JSON.stringify({meta,lib}),original)
assert.equal(first.model.scarfB.bindings.length,meta.scarfB.bindings.length+2)
for(const id of ids){
 const duration=full.lib.actions[id].duration
 let prev
 for(let f=0;f<=Math.round(duration*60);f++){
   const t=f/60
   const p=engine.decorate(engine.pose(id,t),t,{wind:1})
   const q=rig.solve(model,p),now=points(q)
   for(const c of q.actionContacts){
     if(c.amount<.99999)continue
     const digit=c.hand==='R'?q.rightHand:q.leftHand
     const tip=kit.probe(model,c.hand==='R'?q.hand:q.handL,digit,c.hand,c.point)
     stats.peakError=Math.max(stats.peakError,distance(tip,kit.anchor(model,q,c.target)))
     stats.contacts++
   }
   assert(Math.min(q.groundR.lift,q.groundL.lift)<1e-6)
   for(const [e,w]of [[q.left[1],q.left[2]],[q.points[3],q.points[4]]])assert(distance(e,w)>40)
   if(prev)stats.peakStep=Math.max(stats.peakStep,delta(prev,now))
   stats.frames++;prev=now
 }
 const pl=engine.player(id)
 pl.seek(duration*.42)
 const at=points(rig.solve(model,pl.sample()))
 pl.seek(duration*.84);pl.seek(duration*.42)
 assert.deepEqual(points(rig.solve(model,pl.sample())),at)
 for(const next of [...ids,'idle','think','wave','listen']){
   if(id===next)continue
   for(const fraction of [.18,.44,.73]){
     pl.seek(duration*fraction)
     const start=points(rig.solve(model,pl.sample()))
     pl.play(next)
     stats.cutJump=Math.max(stats.cutJump,delta(start,points(rig.solve(model,pl.sample()))))
     stats.cuts++;pl.play(id,true)
   }
 }
}
assert(stats.contacts>100&&stats.peakError<1e-5&&stats.cutJump<1e-6&&stats.peakStep<11)
function rate(hz){
 const pl=engine.player(),trace=[]
 for(const id of [...ids,'listen','wave','idle']){
   pl.play(id)
   for(let i=0;i<32;i++){
     for(let j=0;j<hz/30;j++)pl.advance(1/hz)
     trace.push(...points(rig.solve(model,pl.sample())))
   }
 }
 return trace
}
const reference=rate(30)
for(const hz of [60,120])stats.rateError=Math.max(stats.rateError,delta(reference,rate(hz)))
assert(stats.rateError<1e-5)
for(const id of Object.keys(lib.actions)){
 for(const ratio of [0,.22,.47,.79,1]){
   const t=lib.actions[id].duration*ratio
   const a=rig.solve(meta,ctl.pose(id,t)),b=rig.solve(model,engine.pose(id,t))
   assert(delta(points(a),points(b))<1e-8)
   assert.deepEqual(a.pose.face,b.pose.face)
   stats.unchanged++
 }
}
const turn=require('./conversation.js').create(engine,model,full.lib)
for(const id of ids){
 turn.change(id,true);turn.advance(.64,{voice:[.51,.13,.05],time:.64,timed:true})
 const s=turn.sample()
 assert(s.base===id&&s.speaking&&s.voice[0]===.51)
 turn.change('idle',false,false,'interrupt');turn.advance(.18)
 assert.deepEqual(turn.sample().voice,[0,0,0])
}
function bad(edit,pattern){
 const pack=structuredClone(template)
 edit(pack.actions[0],pack)
 assert.throws(()=>kit.install(rig,meta,lib,pack),pattern)
 assert.equal(JSON.stringify({meta,lib}),original)
 stats.declined++
}
bad(a=>a.id='idle',/重复/)
bad(a=>a.id='__proto__',/无效/)
bad(a=>a.clips[0].action=a.id,/循环引用/)
bad(a=>a.clips[0].action='notHere',/找不到动作/)
bad(a=>a.contacts[0].target='notHere',/锚点不存在/)
bad(a=>a.contacts[0].hand='unknown',/手或指尖/)
bad(a=>a.contacts.push(a.contacts[0]),/重叠/)
bad(a=>a.contacts[0].keys[2][0]=.35,/时间无效/)
bad(a=>a.contacts[0].keys[1][1]=2,/范围/)
bad(a=>a.tracks={inexistent:[[0,0],[1,0]]},/未知关节/)
bad(a=>a.tracks={bow:[[0,0],[.7,1],[2,0]]},/两个控制源/)
bad((a,p)=>p.anchors.lapel.at=[400,600],/够不到/)
bad((a,p)=>p.actions.push({...a,id:'badLast',duration:.1}),/时长/)
bad(a=>a.duration=Infinity,/时长/)
const out=path.join(root,'Reports',require('./package.json').version)
fs.mkdirSync(out,{recursive:true})
fs.writeFileSync(path.join(out,'action-kit-check.json'),JSON.stringify(stats,null,2))
console.log('PASS',stats)
