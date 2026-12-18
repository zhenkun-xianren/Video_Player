// Check gesture recognition landmarks in the moving head's local coordinates.
// A background, caption, or camera adjustment must not affect these checks.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {read,root}=require('./local.cjs'),dialogue=require('./conversation.js')
async function test(){
 const {meta,ctl,rig,lib}=await read()
 const script=dialogue.rehearsal(ctl,meta,lib,require('./take.cjs').take())
 const stats={open:0,hearing:0,thinking:0,maxEarError:0,maxChinError:0,peakStep:0,peakAccel:0}
 function headSpace(q,[x,y]){
   const [a,b,c,d,u,v]=q.head
   return [a*(x-u)+b*(y-v),c*(x-u)+d*(y-v)]
 }
 const index=q=>rig.handModel.world(meta,q.handL,q.leftHand.joints.find(j=>j.name==='index').world[3],'L')
 const dist=([x,y],[a,b])=>Math.hypot(x-a,y-b)
 function greet(p){
   stats.open++
   assert.equal(p.lid,0,'greeting blink')
   assert(!p.eyes&&p.feeling[7]===0&&p.feeling[1]<.01,'greeting squeeze')
 }
 function ear(q){
   stats.hearing++
   const hand=headSpace(q,q.left[3])
   const error=dist(hand,[295,126])
   stats.maxEarError=Math.max(stats.maxEarError,error)
   assert(error<7&&headSpace(q,index(q))[0]>271,'hand must remain beside the ear')
   assert(q.grip.weight===0&&q.pose.cupL>.5&&q.pose.middleBendL<.25)
   assert(q.pose.tilt>7&&Math.hypot(...q.gaze)<.16)
 }
 function chin(q){
   stats.thinking++
   const tip=headSpace(q,index(q)),error=dist(tip,[250,146])
   stats.maxChinError=Math.max(stats.maxChinError,error)
   assert(error<5&&tip[1]>141,'point to the chin without touching the mouth')
   assert(q.grip.weight===0&&q.pose.indexBendL<.09&&q.pose.middleBendL>.63)
   assert(q.pose.tilt< -5&&q.gaze[0]>.5&&q.gaze[1]<-.22)
 }
 // Vary the phase of the idle blink clock independently of the greeting.
 for(const id of ['greet','wave','demo']){
   const start=id==='demo'?3.55:0,end=id==='demo'?7.03:lib.actions[id].duration
   for(let t=start;t<end;t+=1/60){
     const p=ctl.pose(id,t)
     for(const clock of [t,1.42,4.15,7.06,10.07,12.51,14.73])greet(ctl.decorate(p,clock))
   }
 }
 assert(ctl.decorate(ctl.pose('idle',1.42),1.42).eyes)
 for(const fps of [24,30,60,120]){
   const turn=dialogue.create(ctl,meta,lib)
   const run=(seconds,observe)=>{
     for(let i=0;i<seconds*fps;i++){
       turn.advance(1/fps)
       const s=turn.sample()
       if(observe&&i>1.15*fps)observe(rig.solve(meta,ctl.decorate(s.raw,s.elapsed)))
     }
   }
   turn.change('listen',false,false,'hearing');run(5,ear)
   turn.change('think',false,false,'thinking');run(5,chin)
   turn.change('idle',false,false,'ready');run(1.2)
   assert.equal(turn.sample().raw.pinL,1)
   turn.change('think',false,false,'thinking');run(.08)
   assert.equal(turn.sample().base,'idle')
 }
 let last,speed
 for(let i=0;i<=script.duration*60;i++){
   const t=i/60,s=script.sample(t)
   const p=ctl.decorate(s.raw,s.elapsed,{articulation:s.voice,delivery:s.delivery,deliveryGain:s.gain}),q=rig.solve(meta,p)
   if(t>=1.83&&t<4.25)ear(q)
   if(t>=5.38&&t<6.1)chin(q)
   if(s.base==='greet'||t>=6.62&&t<7.91)greet(p)
   const pos=index(q)
   if(last&&t>=4.25&&t<6.12){
     const velocity=pos.map((x,j)=>x-last[j])
     stats.peakStep=Math.max(stats.peakStep,dist(last,pos))
     if(speed)stats.peakAccel=Math.max(stats.peakAccel,dist(speed,velocity))
     speed=velocity
     assert(headSpace(q,pos)[1]<169,'do not dip back to the collar')
   }
   last=pos
 }
 console.log(stats)
 assert(stats.peakStep<6&&stats.peakAccel<1.3)
 const folder=path.join(root,'Reports',require('./package.json').version)
 fs.mkdirSync(folder,{recursive:true})
 fs.writeFileSync(path.join(folder,'expression-check.json'),JSON.stringify(stats,null,2)+'\n')
}
test().catch(e=>{console.error(e);process.exitCode=1})
