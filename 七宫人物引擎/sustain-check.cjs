// Sustained phases must keep reacting after the authored contact key,
// without storing an ever-growing sequence on the desktop player.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const {createCanvas}=require('@napi-rs/canvas')
const {read,root}=require('./b-local.cjs')
const skin=require('./skin.js'),dialogue=require('./conversation.js')
const hz=120,h=1/hz
const maxError=(a,b)=>Math.max(...a.map((v,i)=>Math.abs(v-b[i])))
const dist=([x,y],[a,b])=>Math.hypot(x-a,y-b)
const points=q=>[q.points[0],...q.points.slice(2,5),...q.left.slice(0,3)]
const motion=(a,b)=>a.map(([x,y],i)=>[x-b[i][0],y-b[i][1]])
const jump=(a,b)=>Math.max(...a.map((p,i)=>dist(p,b[i])))
const stats={hz,hold:{},cutJump:0,rateDrift:0,contactError:0,isolatedFrames:0,isolatedSamples:0}
async function test(){
 const {ctl,meta,lib,rig,imgs}=await read()
 const order=meta.layersOrder.map(([k])=>k)
 assert(order.indexOf('bodice')<order.indexOf('underR')&&order.indexOf('underR')<order.indexOf('coat'))
 const anchor=(q,side)=>{
   const digits=side==='R'?q.rightHand:q.leftHand
   return rig.handModel.world(meta,side==='R'?q.hand:q.handL,digits.joints[3].world.at(-1),side)
 }
 function recordContact(q,id){
   assert(Math.min(q.groundR.lift,q.groundL.lift)<1e-7)
   if(id==='listen'){
     assert.equal(q.pose.Bear,1)
     stats.contactError=Math.max(stats.contactError,dist(q.left[3],rig.xy(q.head,require('./face-turn.js').local(q.faceTurn,[304,128]))))
   }else{
     assert.equal(q.pose.Bchin,1)
     const [x,y]=q.left[1]
     stats.contactError=Math.max(stats.contactError,dist(anchor(q,'L'),rig.xy(q.head,require('./face-turn.js').local(q.faceTurn,[250,146]))),
       dist(anchor(q,'R'),[x-3,y-5]))
   }
 }
 for(const id of ['listen','think']){
   const a=ctl.player(id),stop=lib.actions[id].hold
   const summary=stats.hold[id]={entry:0,hair:0,head:0,fingers:0}
   let previous,velocity,reference
   for(let f=0;f<=6*hz;f++){
     if(f)a.advance(h,false,true)
     const raw=a.sample(),q=rig.solve(meta,raw),now=points(q)
     if(previous){
       const v=motion(now,previous)
       if(velocity&&Math.abs(f*h-stop)<.12)summary.entry=Math.max(summary.entry,jump(v,velocity)*hz)
       velocity=v
     }
     previous=now
     if(f*h<stop)continue
     assert(Math.abs(a.age-stop)<1e-10)
     recordContact(q,id)
     reference??=q
     summary.head=Math.max(summary.head,dist(now[0],reference.points[0]))
     summary.hair=Math.max(summary.hair,maxError(raw.locks,reference.pose.locks))
     summary.fingers=Math.max(summary.fingers,Math.abs(q.pose.palmTurnL-reference.pose.palmTurnL))
     if(f%60===0)assert.deepEqual(raw,a.sample())
   }
   a.play(id==='listen'?'think':'listen')
   const first=points(rig.solve(meta,a.sample()))
   stats.cutJump=Math.max(stats.cutJump,jump(first,previous))
   a.advance(h,false,true)
   summary.outgoing=jump(motion(points(rig.solve(meta,a.sample())),first),velocity)*hz
   assert(summary.head>1&&summary.fingers>1&&summary.hair>.25,id+' stalled '+JSON.stringify(summary))
   assert(summary.entry<2&&summary.outgoing<3.5,JSON.stringify(summary))
 }
 assert(stats.cutJump<1e-6&&stats.contactError<1e-5,JSON.stringify(stats))
 // Sample identical event times with different display rates, including
 // the 160 ms delay before a thinking gesture is confirmed.
 function run(rate){
   const turn=dialogue.create(ctl,meta,lib),trace=[]
   for(const [phase,clip,steps] of [['hearing','listen',25],['thinking','think',23],['reply','wave',7],['hearing','listen',19],['finish','idle',8]]){
     turn.change(clip,phase==='reply',false,phase)
     for(let i=1;i<=steps*(rate/10);i++){
       turn.advance(1/rate)
       const state=turn.sample()
       if(i%(rate/10)!==0)continue
       const q=rig.solve(meta,state.raw)
       trace.push(...points(q).flat(),...state.raw.locks,...state.raw.fabric,
         q.sleeveContact.R.sway,q.sleeveContact.L.sway,...state.raw.focus)
     }
   }
   return trace
 }
 const reference=run(30)
 for(const rate of [60,120])stats.rateDrift=Math.max(stats.rateDrift,maxError(reference,run(rate)))
 assert(stats.rateDrift<1e-5,'display-dependent pose '+stats.rateDrift)
 // Check the supporting arm alone, with no vest to fill any gaps.
 const c=createCanvas(480,720),g=c.getContext('2d')
 for(const clip of [dialogue.holdPreview(ctl,meta,lib),dialogue.rehearsal(ctl,meta,lib,require('./take.cjs').take())]){
   for(let f=0;f<=clip.duration*30;f++){
     const s=clip.sample(f/30)
     if(clip.duration===16)assert.deepEqual(s.voice,[0,0,0])
     if(s.raw.Bbrace<.3)continue
     const p=ctl.decorate(s.raw,s.elapsed,{articulation:s.voice,delivery:s.delivery,deliveryGain:s.gain})
     const q=rig.solve(meta,p),[a,b]=q.points.slice(2,4),dx=b[0]-a[0],dy=b[1]-a[1],len=dist(a,b)
     g.clearRect(0,0,480,720)
     for(const k of ['underR','sleeveR'])skin.draw(g,meta,imgs[k],k,q)
     const data=g.getImageData(0,0,480,720).data
     stats.isolatedFrames++
     for(let u=.25;u<1;u+=.025)for(const n of [-3,0,3]){
       const x=Math.floor(a[0]+u*dx-n*dy/len),y=Math.floor(a[1]+u*dy+n*dx/len)
       assert(data[(y*480+x)*4+3]>80,'upper arm gap at '+f/30+'s')
       stats.isolatedSamples++
     }
   }
 }
 const folder=path.join(root,'Reports',require('./package.json').version)
 fs.mkdirSync(folder,{recursive:true})
 fs.writeFileSync(path.join(folder,'sustain-check.json'),JSON.stringify(stats,null,2))
 console.log(stats)
}
test().catch(e=>{console.error(e);process.exitCode=1})
