const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs')
const kit=require('./action-kit.js'),layers=require('./action-layers.js')
const {bind,root}=require('./b-local.cjs'),pack=require('./layer-examples.json')
const {meta,lib,rig,ctl}=bind(),base=JSON.stringify({meta,lib})
const result=kit.install(rig,meta,lib,pack),{engine,model}=result
const stats={frames:0,peakStep:0,cuts:0,cutJump:0,rateError:0,declined:0,faceError:0,legacy:0}
const points=q=>[...q.points,...q.left]
const diff=(x,y)=>Math.max(...x.map((z,i)=>Math.abs(z-y[i])))
const delta=(x,y)=>Math.max(...x.map((a,i)=>Math.hypot(a[0]-y[i][0],a[1]-y[i][1])))
const recipe=(id,clips,duration=4)=>({id,title:id,clips,duration})
const build=(a,context)=>kit.install(rig,context?.model||meta,context?.lib||lib,{schema:1,rig:'daily-b',actions:[a]})
const clip=(action,zones,at=0,span=3.5)=>({action,at,zones,span})
function bad(a,pattern){
 assert.throws(()=>build(a),pattern)
 stats.declined++
}
for(const channel of lib.channels)if(!channel.startsWith('kitContact'))assert(layers.zoneOf({},channel))
// No region may accidentally inherit the gaze, blink or synthetic voice
// of the source of an arm. All three can be retimed independently.
const right=build(recipe('rightOnly',[clip('wave',['armR'])]))
const eyes=build(recipe('eyesOnly',[clip('nod',['face'],.4,2.1)]))
const talk=build(recipe('justTalk',[clip('talk',['face'],.2,3.7)]))
const reference=ctl.pose('idle',0)
for(let f=0;f<=180;f++){
 const t=f/60
 const p=right.engine.pose('rightOnly',t),a=ctl.pose('wave',t)
 for(const key of layers.zones.armR)assert(Math.abs(p[key]-a[key])<1e-6,key)
 for(const key of [...layers.zones.armL,...layers.zones.feet])assert(Math.abs(p[key]-reference[key])<1e-6,key)
 assert.deepEqual(p.face,reference.face)
 assert.deepEqual(p.focus,reference.focus)
 assert(!p.openGreeting)
 const face=eyes.engine.pose('eyesOnly',t)
 assert.equal(face.bow,0)
 if(t>.4&&t<2.5){
   const source=ctl.pose('nod',(t-.4)*1.5/2.1)
   stats.faceError=Math.max(stats.faceError,Math.abs(face.lid-source.lid),diff(face.feeling,source.feeling),diff(face.focus,source.focus))
 }
 if(t>.2){
   const src=ctl.pose('talk',(t-.2)*3.4/3.7)
   const voice=talk.engine.pose('justTalk',t)
   stats.faceError=Math.max(stats.faceError,diff(voice.voice,src.voice))
   const live=talk.engine.decorate(voice,t,{articulation:[.7,.15,.1]})
   assert.deepEqual(live.voice,[.7,.15,.1])
 }
}
assert(stats.faceError<1e-6)
const wave=engine.pose('mixWaveNod',1.31)
assert(wave.Bwave>.95&&wave.bow>6&&wave.openGreeting&&wave.face[2]>.6)
const listen=engine.pose('mixListen',1.65)
assert(listen.Bear>.9&&listen.face[0]>.85&&listen.bow>4)
const guide=engine.pose('mixGuide',1.31)
assert(guide.Bshow>.8&&guide.Boffer>.8)
for(const action of pack.actions){
 const player=engine.player(action.id)
 let prior
 for(let i=0;i<=Math.round(action.duration*60);i++){
   const t=i/60,q=rig.solve(model,engine.decorate(engine.pose(action.id,t),t))
   assert(Math.min(q.groundR.lift,q.groundL.lift)<1e-6)
   if(prior)stats.peakStep=Math.max(stats.peakStep,delta(points(q),prior))
   prior=points(q);stats.frames++
 }
 for(const target of [...result.ids,'listen','think','idle','greet']){
   for(const at of [.16,.38,.61,.8]){
     player.play(action.id,true);player.seek(at*action.duration)
     const start=points(rig.solve(model,player.sample()))
     player.play(target)
     stats.cutJump=Math.max(stats.cutJump,delta(start,points(rig.solve(model,player.sample()))))
     stats.cuts++
   }
 }
}
assert(stats.peakStep<14&&stats.cutJump<1e-6)
function trace(hz){
 const player=engine.player(),samples=[]
 for(const id of [...result.ids,'listen','think','idle']){
   player.play(id)
   for(let k=0;k<38;k++){
     for(let i=0;i<hz/30;i++)player.advance(1/hz)
     samples.push(...points(rig.solve(model,player.sample())))
   }
 }
 return samples
}
const slow=trace(30)
for(const hz of [60,120])stats.rateError=Math.max(stats.rateError,delta(slow,trace(hz)))
assert(stats.rateError<1e-6)
// Nested region references inherit the leaf facial clock. An exported
// recipe must also work with no workshop examples or user library loaded.
const extra=kit.install(rig,meta,lib,require('./action-template.json'))
const stacked=build(recipe('stacked',[clip('myLapel',['armR'],.2,2.6),clip('wave',['face'],.1,3.5)]),extra)
const final=recipe('repeatStack',[clip('stacked',['armR','face'],0,4)])
const portable=layers.portable(stacked.model,stacked.lib,final)
const fresh=kit.install(rig,meta,lib,portable)
assert.deepEqual(fresh.ids,['myLapel','stacked','repeatStack'])
assert(kit.install(rig,stacked.model,stacked.lib,portable).ids.length===1)
const held=rig.solve(fresh.model,fresh.engine.pose('repeatStack',1.4))
assert(held.actionContacts[0].target==='lapel'&&held.actionContacts[0].gap<1e-5&&held.pose.face[2]>.6)
const notSelected=build(recipe('noHand',[clip('stacked',['face'])]),stacked)
assert.equal(rig.solve(notSelected.model,notSelected.engine.pose('noHand',1.4)).actionContacts.length,0)
bad(recipe('invalidZone',[clip('wave',['hat'])]),/未知动作分区/)
bad(recipe('emptyZone',[clip('nod',['feet'])]),/没有可复用/)
bad(recipe('twice',[clip('wave',['head','head'])]),/不重复/)
bad(recipe('overlap',[clip('wave',['head']),clip('nod',['head'])]),/时段重叠/)
bad(recipe('overrun',[clip('wave',['armR'],.8,3.5)]),/时长超出/)
bad(recipe('tooShort',[clip('wave',['body'],0,.01)]),/时长超出/)
bad(recipe('orphan',[clip('think',['armR'])]),/托肘/)
const conflict=structuredClone(portable)
conflict.dependencies.actions[0].title='other'
assert.throws(()=>kit.install(rig,extra.model,extra.lib,conflict),/依赖动作冲突/)
stats.declined++
assert.equal(JSON.stringify({meta,lib}),base)
for(const [id,a]of Object.entries(lib.actions))for(const t of [0,.28,.58,.93]){
 const time=t*a.duration
 const before=ctl.pose(id,time),after=engine.pose(id,time)
 assert.deepEqual(before,after)
 stats.legacy++
}
const dir=path.join(root,'Reports',require('./package.json').version)
fs.mkdirSync(dir,{recursive:true})
fs.writeFileSync(path.join(dir,'action-layers-check.json'),JSON.stringify(stats,null,2))
console.log('PASS',stats)
