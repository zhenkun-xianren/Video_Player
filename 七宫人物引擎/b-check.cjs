// Check the actual B silhouette, arm attachments and contact points in motion.
// The original engine checks cover the shared rig and animation curves.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {createCanvas}=require('@napi-rs/canvas')
const {read,root}=require('./b-local.cjs'),skin=require('./skin.js')
const version=require('./package.json').version
const distance=([x,y],[a,b])=>Math.hypot(x-a,y-b)
async function test(){
 const {meta,lib,ctl,rig,imgs}=await read()
 const report={actions:{},handOffs:0,frames:0,checks:0,peaks:{}}
 const record=(key,v,limit,label)=>{
   assert.ok(Number.isFinite(v)&&v<limit,key+' '+label+' = '+v)
   report.peaks[key]=Math.max(report.peaks[key]||0,v)
 }
 const index=(q,side)=>rig.handModel.world(meta,side==='R'?q.hand:q.handL,
   (side==='R'?q.rightHand:q.leftHand).joints.find(f=>f.name==='index').world[3],side)
 const scarf=skin.pin(meta,'coat',[224,166])
 const j=meta.joints,stance=meta.scarfB.stance
 const feet=['R','L'].map(side=>({side,toe:skin.pin(meta,'leg'+side,j['toe'+side])}))
 const midpoint=(q,part,mat)=>['R','L'].reduce((x,s)=>x+rig.xy(q[mat==='pelvis'?mat:mat+s],j[part+s])[0]*.5,0)
 function alignment(q){
   const hip=midpoint(q,'hip','pelvis'),ankles=midpoint(q,'ankle','shoe')
   const knees=midpoint(q,'knee','knee'),shoulders=(q.points[2][0]+q.left[0][0])/2
   return {hip,knees,ankles,shoulders}
 }
 function checkStance(q,where){
   const {hip,knees,ankles}=alignment(q)
   record('hipOffset',Math.abs(hip-240),10,where)
   record('hipToAnkles',Math.abs(ankles-hip),21,where)
   record('kneeOffset',Math.abs(knees-240),16,where)
   assert(Math.min(q.groundR.lift,q.groundL.lift)<1e-6,'both feet airborne '+where)
   for(const {side,toe}of feet){
     const [x,y]=j['toe'+side],{dx,lift,floor}=q['ground'+side]
     const pt=toe(q)
     record('toeSeam',distance(pt,[x+dx,y+floor-lift]),1e-6,where)
     if(lift<1e-7){
       const home=x+stance[side].ankle
       const outward=home+(side==='R'?-1:1)*stance[side].travel
       record('plantDrift',Math.min(Math.abs(pt[0]-home),Math.abs(pt[0]-outward)),1e-6,where)
     }
   }
 }
 report.stances={}
 const rest=ctl.pose('idle',0)
 assert.equal(rig.solve(meta,rest).grip.weight,1)
 assert.equal(rig.solve(meta,ctl.pose('wave',1.29)).grip.weight,0)
 const canvas=createCanvas(480,720),g=canvas.getContext('2d')
 function poseCheck(p,where,render=false){
   if(render)g.clearRect(0,0,480,720)
   const q=render?rig.draw(g,meta,imgs,p):rig.solve(meta,p)
   checkStance(q,where)
   if(['idle@0','voice@198','voice@356','voice@658'].includes(where))report.stances[where]=alignment(q)
   const A=index(q,'R'),B=index(q,'L')
   for(const [side,hand,w]of [['R',q.hand,q.points[4]],['L',q.handL,q.left[2]]]){
     record('wristGap',distance(rig.xy(hand,meta.joints['wrist'+side]),w),1e-6,where)
   }
   if(render){
     // Alpha at the wrist and elbow must survive a change of gesture.
     for(const [x,y]of [q.points[3],q.points[4],q.left[1],q.left[2]]){
       assert(g.getImageData(x|0,y|0,1,1).data[3]>100,'empty joint '+where)
     }
     for(const edge of [[0,0,480,1],[0,719,480,1],[0,0,1,720],[479,0,1,720]]){
       const pixels=g.getImageData(...edge).data
       for(let i=3;i<pixels.length;i+=4)assert(pixels[i]<32,'clipped '+where+' '+edge.join(','))
     }
     report.checks++
   }
   if(q.grip.weight===1)record('scarfError',distance(A,scarf(q)),1e-5,where)
   if(p.Bchin===1)record('chinError',distance(B,rig.xy(q.head,require('./face-turn.js').local(q.faceTurn,[250,146]))),5,where)
   if(p.Bear===1)record('earError',distance(q.left[3],rig.xy(q.head,require('./face-turn.js').local(q.faceTurn,[304,128]))),6,where)
   const points=[...q.points,...q.left,A,B]
   for(const [x,y] of points)assert(x>0&&x<480&&y>0&&y<720,'out of frame '+where)
   report.frames++
   return points
 }
 function delta(a,b){return Math.max(...a.map((pt,i)=>distance(pt,b[i])))}
 for(const [id,clip]of Object.entries(lib.actions)){
   const frames=Math.round(clip.duration*60)
   let prev,step=0
   for(let i=0;i<=frames;i++){
     const t=i/60,tag=id+'@'+i
     const points=poseCheck(ctl.decorate(ctl.pose(id,t),t),tag,i%40===0||i===frames)
     if(prev)step=Math.max(step,delta(prev,points))
     prev=points
   }
   report.actions[id]=step
   record('stepAt60',step,13,id)
 }
 for(const id of ['listen','think','wave','both','talk']){
   for(const next of ['idle','listen','think','wave','talk']){
     if(id===next)continue
     const player=ctl.player(id)
     player.seek(1.38)
     const snapshot=()=>poseCheck(ctl.decorate(player.sample(),player.elapsed),id+' -> '+next)
     for(const target of [next,'listen','idle']){
       const from=snapshot()
       player.play(target)
       record('handoff',delta(from,snapshot()),1e-5,id+' -> '+target)
       report.handOffs++
       player.advance(.24)
     }
   }
 }
 const replay=require('./conversation.js').rehearsal(ctl,meta,lib,require('./take.cjs').take())
 let prev
 for(let i=0;i<=60*replay.duration;i++){
   const t=i/60,s=replay.sample(t)
   const p=ctl.decorate(s.raw,s.elapsed,{articulation:s.voice,delivery:s.delivery,deliveryGain:s.gain})
   const now=poseCheck(p,'voice@'+i,i%60===0)
   if(prev)record('dialogueStepAt60',delta(prev,now),13,i)
   prev=now
 }
 for(const key of ['scarfError','earError','chinError'])assert(key in report.peaks)
 assert(Math.abs(report.stances['voice@198'].hip-240)<2)
 const dir=path.join(root,'Reports',version)
 fs.mkdirSync(dir,{recursive:true})
 fs.writeFileSync(path.join(dir,'b-check.json'),JSON.stringify(report,null,2)+'\n')
 console.log(report)
}
test().catch(err=>{console.error(err);process.exitCode=1})
