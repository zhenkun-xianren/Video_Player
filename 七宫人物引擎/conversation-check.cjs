// Temporal continuity is measured on the solved body in 480 x 720 coordinates.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const {read,root}=require('./local.cjs'),{take}=require('./take.cjs')
const conv=require('./conversation.js'),skin=require('./skin.js')
async function check(){
 const {ctl,meta,lib,rig}=await read(),d=take(),script=conv.rehearsal(ctl,meta,lib,d)
 const padded=Buffer.from(conv.pad(d.bytes))
 assert(padded.subarray(44,padded.length-d.bytes.length+44).every(v=>!v))
 assert.deepEqual(padded.subarray(padded.length-d.bytes.length+44),d.bytes.subarray(44))
 const fingers=q=>meta.contact.fingers.map(id=>{
   const f=q.leftHand.joints.find(j=>j.name===id)
   return rig.handModel.world(meta,q.handL,f.world[3],'L')
 })
 const pins=fingers(rig.solve(meta,ctl.pose('idle',0))).map(v=>skin.pin(meta,'coat',v))
 const maxima={},at={}
 function peak(k,v,t){assert(Number.isFinite(v),k);if(!(maxima[k]>=v)){maxima[k]=v;at[k]=t}}
 const phases=new Set()
 let prev,velocity
 for(let i=0;i<=script.duration*60;i++){
   const t=i/60,s=script.sample(t)
   phases.add(s.phase)
   const p=ctl.decorate(s.raw,s.elapsed,{articulation:s.voice,delivery:s.delivery,deliveryGain:s.gain})
   const q=rig.solve(meta,p),points=[...q.points,...q.left]
   const hip=rig.xy(q.pelvis,meta.joints.hip)
   assert(Math.min(hip[0]-meta.joints.footR[0],meta.joints.footL[0]-hip[0])>10)
   if(q.grip.weight===1)fingers(q).forEach(([x,y],j)=>{
     const [a,b]=pins[j](q);peak('pinSlip',Math.hypot(x-a,y-b),t)
   })
   if(t<.72||t>20)assert.equal(q.grip.weight,1)
   if(t>1.8&&t<4.25||t>5.38&&t<6.1)assert.equal(q.grip.weight,0)
   peak('vowelError',Math.abs(d.sample(t-conv.lead)[0]-p.voice[0]),t)
   if(prev){
     const v=points.map(([x,y],j)=>[x-prev[j][0],y-prev[j][1]])
     for(const [j,[a,b]]of v.entries()){
       peak(j?'armStep':'headStep',Math.hypot(a,b),t)
       if(velocity)peak(j?'armAcceleration':'headAcceleration',Math.hypot(a-velocity[j][0],b-velocity[j][1]),t)
     }
     velocity=v
   }
   prev=points
 }
 assert.equal(phases.size,Object.keys(conv.labels).length)
 console.log(maxima,at)
 assert(maxima.pinSlip<.5&&maxima.vowelError<1e-6)
 assert(maxima.headStep<1.5&&maxima.armStep<7)
 assert(maxima.headAcceleration<.4&&maxima.armAcceleration<1)
 const replay=conv.rehearsal(ctl,meta,lib,d)
 for(const t of [11.1,4.2,21.3,8,0,6.83,15]){
   const s=script.sample(t),other=replay.sample(t)
   assert.deepEqual(s.raw,other.raw)
   const player=ctl.player()
   player.play('listen',false,true,{raw:s.raw,prior:script.sample(t-1/120).raw,elapsed:s.elapsed})
   const start=player.sample()
   for(const key of ['lean','bow','tilt','fore','foreL','palm'])assert(Math.abs(start[key]-s.raw[key])<1e-6)
   assert.deepEqual(s.raw,other.raw)
 }
 for(const fps of [24,30,60,120]){
   const turn=conv.create(ctl,meta,lib)
   const run=(seconds,sound=null)=>{
     for(let i=0;i<Math.ceil(seconds*fps);i++)turn.advance(1/fps,sound)
     return turn.sample()
   }
   turn.change('listen',false,false,'waiting')
   const calm=run(4)
   turn.change('listen',false,false,'hearing')
   const heard=run(6)
   assert(heard.raw.lean>3&&heard.raw.lean>calm.raw.lean+1.8)
   assert.deepEqual(heard.voice,[0,0,0])
   turn.change('think',false,false,'thinking')
   assert(run(3).raw.focus[3]>.25)
   turn.change('think',false,false,'ready')
   assert(Math.abs(run(.55).raw.focus[3])<.01)
   turn.change('speak',true)
   const active=run(8,conv.soundAt(d,6.82))
   assert(active.speaking&&active.base==='idle'&&active.voice[0]>.3&&active.gain===1)
   turn.change('idle',false,false,'interrupt')
   assert.deepEqual(turn.sample().voice,active.voice)
   const stopped=run(.4,conv.soundAt(d,6.82))
   assert.deepEqual(stopped.voice,[0,0,0])
   assert.equal(stopped.gain,0)
   assert.equal(stopped.phase,'interrupt')
   turn.change('speak',true)
   run(.45,conv.soundAt(d,6.82))
   const fallback=run(.48,{voice:[.4,.05,.3],time:.1,timed:false})
   assert.equal(fallback.gain,0)
   assert.equal(fallback.voice[0],.4)
   turn.reset()
   assert.equal(turn.sample().phase,'idle')
 }
 const dir=path.join(root,'Reports',require('./package.json').version)
 fs.mkdirSync(dir,{recursive:true})
 fs.writeFileSync(path.join(dir,'conversation-check.json'),JSON.stringify({duration:script.duration,
    fps:60,phases:[...phases],maxima,at},null,2)+'\n')
 console.log('PASS')
}
check().catch(e=>{console.error(e);process.exitCode=1})
