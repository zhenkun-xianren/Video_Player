// Geometry, contact, silhouette and motion checks for both hands.
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path')
const {read,root}=require('./local.cjs')
const {createCanvas,loadImage}=require('@napi-rs/canvas')
const range=a=>Math.max(...a)-Math.min(...a)
const distance=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]))
async function run(){
 const {meta,lib,rig,ctl,imgs}=await read(),h=rig.handModel,def=meta.hand
 assert(!meta.layersOrder.some(([k])=>/hand|finger|index/i.test(k)))
 assert.equal(def.source,'art/original.png')
 const source=await loadImage(path.join(root,'Originals',meta.source,def.source))
 const {width,height}=imgs.handPaint
 const ref=createCanvas(width,height),ctx=ref.getContext('2d')
 for(const [i,[x,y,w,h]]of [def.patch,def.backPatch].entries())ctx.drawImage(source,x,y,w,h,i?def.patch[2]:0,0,w,h)
 const expected=Buffer.from(ref.data())
 ctx.clearRect(0,0,width,height);ctx.drawImage(imgs.handPaint,0,0)
 const actual=ref.data()
 let error=0
 for(let i=0;i<actual.length;i++)error=Math.max(error,Math.abs(expected[i]-actual[i]))
 assert(error<=1,'texture differs from archived illustration')
 const stats={sourceMaxError:error,sampleCount:0,maxLengthError:0,maxWristError:0,maxCutDisplacement:0,maxTipStep:0,minRenderMargin:100,measurements:{}}
 const uv={}
 const [w,hgt]=meta.space,c=createCanvas(w,hgt),g=c.getContext('2d')
 const wrist=[],tips=[],elbow=[],depths=def.fingers.map(()=>[])
 const parts=q=>[['R',q.rightHand,q.hand,q.points[3],q.points[4]],['L',q.leftHand,q.handL,q.left[1],q.left[2]]]
 const trace=q=>parts(q).flatMap(([side,hand,m])=>hand.joints.map(f=>h.world(meta,m,f.world[3],side)))
 function geometry(p,hand){
   const geo=h.build(def,p,hand)
   uv[hand.side]??=JSON.stringify(geo.tex)
   assert.equal(JSON.stringify(geo.tex),uv[hand.side],'unstable texture mapping')
   assert(geo.tex.every(t=>t.every(v=>v>=0&&v<=1)))
   stats.geometryPerHand??={}
   stats.geometryPerHand[hand.side]=[geo.points.length,geo.triangles.length]
   for(const [x,y,z] of geo.points){
     assert(Number.isFinite(x+y+z))
     stats.minRenderMargin=Math.min(stats.minRenderMargin,h.bounds.bx-Math.abs(x),h.bounds.by-y,h.bounds.bottom+y)
   }
 }
 function measure(p,q,side,e,b){
   g.clearRect(0,0,w,hgt);h.draw(g,meta,p,q,imgs.handPaint,3,side)
   let far=0
   const raw=c.data()
   for(let i=0;i<raw.length;i+=4)if(raw[i+3]>=128)far=Math.max(far,distance([i/4%w+.5,Math.floor(i/4/w)+.5],b))
   return {forearm:Math.round(distance(e,b)),hand:Math.round(far)}
 }
 for(const [id,{duration}] of Object.entries(lib.actions)){
   let last
   for(let i=0;i<=Math.round(duration*60);i++){
     const t=i/60,p=ctl.decorate(ctl.pose(id,t),t),q=rig.solve(meta,p)
     const current=trace(q)
     if(last)current.forEach((v,k)=>stats.maxTipStep=Math.max(stats.maxTipStep,distance(v,last[k])))
     last=current
     for(const [side,pose,m,e,b]of parts(q)){
       assert.equal(new Set(pose.joints.map(f=>f.name)).size,5)
       const center=h.world(meta,m,[0,0,0],side)
       stats.maxWristError=Math.max(stats.maxWristError,distance(center,b))
       for(const [k,{world}] of pose.joints.entries()){
         for(let s=0;s<3;s++)stats.maxLengthError=Math.max(stats.maxLengthError,Math.abs(distance(world[s+1],world[s])-def.fingers[k].lengths[s]))
         if(id==='wave'&&side==='R')depths[k].push(world[3][2])
       }
       if(id==='demo'&&i%6===0)geometry(q.pose,pose)
       if(id==='demo'&&[96,720].includes(i)){
         const {hand,forearm}=measure(p,q,side,e,b)
         stats.measurements[t+'s '+side]={hand,forearm}
         assert(hand>=39&&hand<=56&&forearm>=49&&forearm<=62,'projected proportion '+side)
       }
     }
     if(id==='wave'&&t>=1&&t<=2.5){elbow.push(q.points[3][0]);wrist.push(q.points[4][0]);tips.push(current[3][0])}
     stats.sampleCount++
   }
 }
 stats.waveHorizontalSpan={elbow:range(elbow),wrist:range(wrist),indexTip:range(tips)}
 assert(range(wrist)>15&&range(wrist)<range(tips))
 assert(depths.every(a=>range(a)>5))
 const preset=ctl.hands(),base=ctl.pose('both',1.3)
 for(const id of Object.keys(lib.handPoses)){
   preset.set(id,base,true)
   const p=preset.sample(base),q=rig.solve(meta,p)
   assert.deepEqual(q.rightHand.joints,q.leftHand.joints,'asymmetric preset '+id)
   for(const [,pose] of parts(q))geometry(q.pose,pose)
 }
 for(const id of ['wave','guide','both','left']){
   const player=ctl.player(id)
   for(const t of [.3,.72,1.15,1.63,1.94,2.25,2.7,2.98]){
     player.play(id,true);player.seek(t)
     const a=trace(rig.solve(meta,player.sample()))
     player.play('listen')
     trace(rig.solve(meta,player.sample())).forEach((b,k)=>stats.maxCutDisplacement=Math.max(stats.maxCutDisplacement,distance(a[k],b)))
     player.advance(1)
     // The arm settles in one second. An opposite step may finish
     // landing up to 150 ms later on the independent footwork clock.
     const {stride,...upperBody}=player.sample()
     const {stride:target,...expected}=ctl.pose('listen',1)
     assert.deepEqual(upperBody,expected)
     assert(Math.abs(stride-target)<.17)
     player.advance(.25)
     assert.deepEqual(player.sample(),ctl.pose('listen',1.25))
   }
 }
 console.log(stats)
 assert(stats.maxTipStep<14)
 assert(stats.maxLengthError<1e-6&&stats.maxWristError<1e-6&&stats.minRenderMargin>3)
 assert(stats.maxCutDisplacement<1e-7)
 const dest=path.join(root,'Reports/0.7.21')
 fs.mkdirSync(dest,{recursive:true})
 fs.writeFileSync(path.join(dest,'hand-check.json'),JSON.stringify(stats,null,2)+'\n')
 console.log('PASS')
}
run().catch(error=>{console.error(error);process.exitCode=1})
