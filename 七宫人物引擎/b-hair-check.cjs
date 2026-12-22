// B-specific coverage: every probe must sample real pigment. Track the
// rendered mesh rather than using the old segmented hair as ground truth.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const {createCanvas}=require('@napi-rs/canvas')
const skin=require('./skin.js'),brush=require('./b-hair.js')
const {read,root}=require('./b-local.cjs'),conversation=require('./conversation.js')
const stats={frames:0,triangles:0,minArea:1,maxArea:1,maxStep:0,maxCut:0,rateError:0,
  minAlpha:255,hairProbes:0,clothProbes:0,roots:0,maxFaceError:0,peak:[0,0],types:{},release:0}
const distance=([a,b],[c,d])=>Math.hypot(a-c,b-d)
const jump=(a,b)=>Math.max(...a.map((v,i)=>distance(v,b[i])))
const area=([a,b],[c,d],[e,f])=>(c-a)*(f-b)-(d-b)*(e-a)
async function test(){
 const {meta,rig,ctl,lib,imgs}=await read(),bindings=brush.bind(meta)
 function verify(layer,points){
   const [u,v,w,h]=meta.layers[layer].box
   const c=createCanvas(2*w,2*h).getContext('2d')
   c.drawImage(imgs[layer],0,0)
   for(const [x,y,,,radius]of points){
     const pad=radius<2?0:2,size=pad*2+1
     const pixels=c.getImageData(2*(x-u)-pad,2*(y-v)-pad,size,size).data
     let alpha=0
     for(let i=3;i<pixels.length;i+=4)alpha+=pixels[i]/(size*size)
     assert(alpha>220,layer+' empty at '+x+','+y)
     stats.minAlpha=Math.min(stats.minAlpha,alpha)
   }
   return points.length
 }
 stats.hairProbes=verify('head',brush.nodes)
 stats.clothProbes=verify('coat',brush.seams.flat())
 const mesh=skin.mesh(meta,'head')
 const affected=mesh.tri.filter(tri=>tri.some(i=>mesh.verts[i][4]))
 const indices=[...new Set(affected.flat())]
 const face=mesh.verts.filter(([x,y])=>x>=184&&x<=286&&y>=76&&y<=166)
 const roots=[[163,83],[148,110],[161,124],[316,82],[328,109],[320,166],[318,178]]
 stats.roots=verify('head',roots)
 const anchors=roots.map(x=>skin.pin(meta,'head',x))
 const now=[],prior=[]
 function check(p,index){
   const q=rig.solve(meta,p),off=rig.solve(meta,{...p,hairCollision:false})
   assert(!off.hairContact.contacts.length)
   assert.deepEqual(q.points,off.points)
   assert.deepEqual(q.left,off.left)
   assert.deepEqual(q.head,off.head)
   assert.deepEqual(q.sleeveContact.R.opening,off.sleeveContact.R.opening)
   assert.deepEqual(q.sleeveContact.L.opening,off.sleeveContact.L.opening)
   assert(p.hairLoad.length===brush.nodes.length&&p.hairLoad.every(Number.isFinite))
   const positions=bindings.hair.map(fn=>fn(q))
   for(const c of q.hairContact.contacts){
     assert(distance(c.point,positions[c.id])<1e-8)
     stats.types[c.type]=(stats.types[c.type]||0)+1
   }
   for(const [i,fn]of bindings.hair.entries()){
     const d=distance(fn(q),fn(off)),side=brush.nodes[i][0]<240?0:1
     stats.peak[side]=Math.max(stats.peak[side],d)
   }
   if(index%6===0){
     const strands=brush.looseHair(meta,q)
     assert(jump(strands.map(s=>s.points[0]),anchors.map(get=>get(q)))<1e-8)
     for(const v of face)stats.maxFaceError=Math.max(stats.maxFaceError,distance(skin.bind(v,q),skin.bind(v,off)))
     for(const i of indices){
       now[i]=skin.bind(mesh.verts[i],q);prior[i]=skin.bind(mesh.verts[i],off)
     }
     for(const [i,j,k] of affected){
       const ratio=area(now[i],now[j],now[k])/area(prior[i],prior[j],prior[k])
       assert(Number.isFinite(ratio)&&ratio>.16&&ratio<2.4,'inverted or overstretched hair '+ratio)
       stats.minArea=Math.min(stats.minArea,ratio);stats.maxArea=Math.max(stats.maxArea,ratio)
       stats.triangles++
     }
   }
   stats.frames++
   return positions
 }
 const movie=conversation.reentryPreview(ctl,meta,lib)
 for(const id of ['demo','listen','think','greet','guide','reentry']){
   let prev
   const duration=id==='reentry'?movie.duration:lib.actions[id].duration
   for(let frame=0;frame<=duration*60;frame++){
     const t=frame/60,state=id==='reentry'?movie.sample(t):null
     const raw=state?state.raw:ctl.pose(id,t)
     const p=ctl.decorate(raw,t,{wind:1,breeze:.48,air:t})
     const next=check(p,frame)
     if(prev)stats.maxStep=Math.max(stats.maxStep,jump(prev,next))
     prev=next
   }
 }
 // The dialogue clips exercise one side much more strongly. Keep a
 // separate regression floor for each side of the V0.8.3 dialogue trace.
 // Exercise both hands in the full gesture pack as well, including cuts.
 stats.dialoguePeak=stats.peak.slice()
 const reel=require('./gesture-pose.js').reel(ctl,lib)
 stats.peak=[0,0]
 let last
 for(let i=0;i<=reel.duration*60;i++){
   const t=i/60,{raw}=reel.sample(t)
   const next=check(ctl.decorate(raw,t,{wind:1,breeze:.5,air:t}),i)
   if(last)stats.maxStep=Math.max(stats.maxStep,jump(last,next))
   last=next
 }
 stats.packPeak=stats.peak.slice()
 stats.peak=stats.peak.map((v,i)=>Math.max(v,stats.dialoguePeak[i]))
 assert(stats.dialoguePeak[0]>=5.9349&&stats.dialoguePeak[1]>=10.5541)
 assert(stats.packPeak.every(d=>d>6&&d<23))
 const trace=pl=>{
   const q=rig.solve(meta,ctl.decorate(pl.sample(),pl.elapsed,{wind:1,breeze:0}))
   return bindings.hair.map(get=>get(q))
 }
 let baseline
 for(const hz of [30,60,120]){
   const pl=ctl.player(),record=[]
   for(const [id,n,hold]of [['listen',80,true],['think',14,true],['wave',29,false],['listen',19,true],['idle',64,false]]){
     const start=trace(pl)
     pl.play(id)
     stats.maxCut=Math.max(stats.maxCut,jump(start,trace(pl)))
     for(let i=0;i<n;i++){
       for(let j=0;j<hz/30;j++)pl.advance(1/hz,false,hold)
       record.push(...trace(pl))
     }
   }
   if(baseline)stats.rateError=Math.max(stats.rateError,jump(baseline,record))
   else baseline=record
 }
 // Remove the arm after a held contact. The inertia must outlast the
 // pressure, then decay to the level of the neutral cape and scarf.
 const step=brush.simulator(meta,120)
 const free=id=>rig.solve(meta,{...ctl.pose(id,1.16),wind:1,hairCollision:false})
 const raised=free('listen'),idle=free('idle'),rest=brush.measure(meta,idle)
 for(let i=0;i<240;i++)step(raised)
 const after=step(idle)
 stats.release=after[10]-rest[10]
 // The equilibrium now includes feedback from the displaced curl.
 // Compare release against an independent, never-raised resting solve.
 const calm=brush.simulator(meta,120)
 for(let i=0;i<300;i++){step(idle);calm(idle)}
 const settled=step(idle),idleGoal=calm(idle)
 const flow=step.flow(),goal=calm.flow()
 stats.restError=Math.max(...settled.map((x,i)=>Math.abs(x-idleGoal[i])))
 stats.driftError=Math.max(...flow.map((x,i)=>Math.abs(x-goal[i])))
 assert(stats.restError<1e-5&&stats.driftError<1e-4)
 assert(stats.release>.3&&stats.maxFaceError===0&&stats.maxCut<1e-6&&stats.rateError<1e-6)
 assert(stats.peak.every(x=>x>6&&x<23)&&stats.maxStep<6)
 for(const k of ['arm','cuff','palm','finger','upper','shoulder','scarf'])assert(stats.types[k],k)
 const dir=path.join(root,'Reports',require('./package.json').version)
 fs.mkdirSync(dir,{recursive:true})
 fs.writeFileSync(path.join(dir,'b-hair-check.json'),JSON.stringify(stats,null,2))
 console.log('PASS',stats)
}
test().catch(e=>{console.error(e,stats);process.exitCode=1})
