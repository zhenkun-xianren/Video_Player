// Regression checks in hand-local 3D space as well as the final wrist frame.
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path')
const {read,root}=require('./local.cjs')
const range=a=>Math.max(...a)-Math.min(...a)
const distance=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]))
async function run(){
 const {meta,lib,rig,ctl}=await read(),h=rig.handModel,def=meta.rightHand
 assert(!meta.layersOrder.some(([k])=>['handR','thumbR','indexR','littleR','ringR','middleR'].includes(k)))
 assert.equal(def.source,'art/original.png')
 const {createCanvas,loadImage}=require('@napi-rs/canvas')
 const source=await loadImage(path.join(root,'Originals',meta.source,def.source))
 const [x,y,w,height]=def.patch
 const sample=createCanvas(w,height),ctx=sample.getContext('2d')
 ctx.drawImage(source,x,y,w,height,0,0,w,height)
 const extract=Buffer.from(sample.data())
 ctx.clearRect(0,0,w,height)
 const exported=await loadImage(path.join(root,'Models','Daily-v2.3','handPaint.png'))
 ctx.drawImage(exported,0,0)
 const actual=sample.data()
 let largest=0
 for(let i=0;i<extract.length;i++)largest=Math.max(largest,Math.abs(actual[i]-extract[i]))
 assert(largest<=1,'paint must match the source to premultiplied rounding precision')
 let fixedUV
 const stats={sourceMaxError:largest,sampleCount:0,maxLengthError:0,maxWristError:0,maxCutDisplacement:0,maxTipStep:0,geometry:[],tipDepthRanges:{},minRenderMargin:100}
 const depths=def.fingers.map(()=>[]),turns=[],widths=[]
 function tips(q){return q.rightHand.joints.map(f=>h.world(meta,q.hand,f.world[3]))}
 for(const id of ['wave','greet','lift','both','confirm','demo']){
   const d=lib.actions[id].duration
   let last
   for(let i=0;i<=Math.round(d*60);i++){
     const t=i/60,p=ctl.pose(id,t),q=rig.solve(meta,p),hand=q.rightHand
     assert.equal(hand.joints.length,5)
     assert.equal(new Set(hand.joints.map(f=>f.name)).size,5)
     const center=h.world(meta,q.hand,[0,0,0])
     stats.maxWristError=Math.max(stats.maxWristError,distance(center,q.points[4]))
     const current=tips(q)
     for(const [k,{world}] of hand.joints.entries()){
       for(let s=0;s<3;s++){
         const error=Math.abs(distance(world[s+1],world[s])-def.fingers[k].lengths[s])
         stats.maxLengthError=Math.max(stats.maxLengthError,error)
       }
       if(last)stats.maxTipStep=Math.max(stats.maxTipStep,distance(last[k],current[k]))
       if(id==='wave')depths[k].push(world[3][2])
     }
     last=current
     if(id==='wave'){
       const geo=h.build(def,p,hand)
       if(!fixedUV)fixedUV=JSON.stringify(geo.tex)
       assert.equal(JSON.stringify(geo.tex),fixedUV,'unstable UVs')
       assert(geo.tex.every(t=>t.every(v=>v>=0&&v<=1)))
       turns.push(p.palmTurn)
       stats.geometry=[geo.points.length,geo.triangles.length]
       const xs=geo.points.filter((v,j)=>geo.parts[j]===0).map(v=>v[0])
       widths.push(range(xs))
       for(const [x,y,z] of geo.points){
          assert(Number.isFinite(x+y+z))
          stats.minRenderMargin=Math.min(stats.minRenderMargin,52-Math.abs(x),89-y,15+y)
       }
     }
     stats.sampleCount++
   }
 }
 stats.rollRange=range(turns)
 stats.palmWidthChange=range(widths)
 assert(stats.rollRange>60&&stats.palmWidthChange>4)
 for(const [i,f] of def.fingers.entries()){
   stats.tipDepthRanges[f.id]=range(depths[i])
   assert(range(depths[i])>5,'no depth change for '+f.id)
 }
 assert(stats.maxTipStep<14)
 assert(stats.maxLengthError<1e-6&&stats.maxWristError<1e-6&&stats.minRenderMargin>3)
 const ctl2=ctl.player('wave')
 for(const t of [.3,.72,1.15,1.63,1.94,2.25,2.7,2.98]){
   ctl2.play('wave',true);ctl2.seek(t)
   const a=tips(rig.solve(meta,ctl2.sample()))
   ctl2.play('listen')
   const b=tips(rig.solve(meta,ctl2.sample()))
   for(let k=0;k<5;k++)stats.maxCutDisplacement=Math.max(stats.maxCutDisplacement,distance(a[k],b[k]))
   ctl2.advance(1)
   assert.deepEqual(ctl2.sample(),ctl.pose('listen',1))
 }
 assert(stats.maxCutDisplacement<1e-7)
 const dest=path.join(root,'Reports/0.2.3')
 fs.mkdirSync(dest,{recursive:true})
 fs.writeFileSync(path.join(dest,'hand-check.json'),JSON.stringify(stats,null,2)+'\n')
 console.log('PASS',stats)
}
run().catch(error=>{console.error(error);process.exitCode=1})
