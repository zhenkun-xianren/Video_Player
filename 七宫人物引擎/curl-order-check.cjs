// The relevant failure is a change of visible ownership *during*
// contact. Contact counts and movement of the hair alone cannot test it.
const {read,root}=require('./b-local.cjs'),brush=require('./b-hair.js')
const {shapes,nodes}=require('./curl-contact.js'),cover=require('./curl-cover.json')
const kit=require('./action-kit.js'),examples=require('./hair-depth-examples.json')
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs')
const {createCanvas}=require('@napi-rs/canvas')
const stats={frames:0,cuts:0,blocked:0,changes:0,under:0,over:0,retained:0,
 changedWhileCovered:0,thresholdCrossings:0,maxPixelJump:0,renderChecks:0,clips:{}}
const sides=['R','L']
function inside([x,y],{a,b,r}){
 const u=x-a[0],v=y-a[1],dx=b[0]-a[0],dy=b[1]-a[1]
 const t=Math.max(0,Math.min(1,(u*dx+v*dy)/(dx*dx+dy*dy+1e-8)))
 return (u-t*dx)**2+(v-t*dy)**2<r*r
}
async function check(){
 assert.deepEqual(await require('./curl-cover.cjs')(),cover)
 const {rig,meta,lib,imgs}=await read()
 const route={id:'weaveHold',title:'伸手保持',duration:5,
   clips:[{at:0,action:'guide',span:5}],
   tracks:{hairDepthL:[[0,0],[.23,1],[1.38,1],[1.58,-1],[3,-1],[3.24,1],[4.61,1],[5,0]]}}
 const {model,engine,lib:catalog}=kit.install(rig,meta,lib,{...examples,actions:[...examples.actions,route]})
 const hair=brush.bind(model).hair
 const ctx=createCanvas(480,720).getContext('2d')
 function pixels(p,curlOrder){
   // Test the displayed color on an opaque backdrop. Unpremultiplied
   // RGB in transparent texels can differ even when no color is visible.
   ctx.fillStyle='#f6e5d9';ctx.fillRect(0,0,480,720)
   rig.draw(ctx,model,imgs,{...p,curlOrder})
   return ctx.getImageData(0,40,480,316).data
 }
 const frames=(id,p,prev)=>{
   const q=rig.solve(model,p),r=q.curlOrder
   const drawn=shapes(model,q),points=hair.map(pin=>pin(q))
   const counts=stats.clips[id]??={blocked:0,changes:0,thresholdCrossings:0}
   const recent={}
   for(const s of sides){
     const delta=prev?(prev.r[s]^r[s]):0
     const blocked=(r.desired[s]^r[s])&r.busy[s]
     if(blocked){counts.blocked++;stats.blocked++}
     if(delta){
       stats.changes++;counts.changes++
       assert(!(delta&r.busy[s]),id+' changed while occupied')
       // Render the exact same frame with only its layer order changed.
       // Any changed pixel inside the sleeve or hand means the cut was visible.
       if(delta&(s==='R'?135:376)){
         const first=pixels(p,r),other=pixels(p,{...r,[s]:prev.r[s]})
         let jump=0
         for(let j=0;j<first.length;j++)jump=Math.max(jump,Math.abs(first[j]-other[j]))
         stats.maxPixelJump=Math.max(stats.maxPixelJump,jump)
         if(jump>4)console.log('change',id,stats.frames,delta,jump)
         stats.renderChecks++
       }
     }
     const side=drawn.filter(d=>d.side===s)
     for(let i=0;i<points.length;i++){
       if(!side.some(d=>inside(points[i],d)))continue
       const bit=1<<cover.labels[i],behind=!!(r[s]&bit),key=s+i
       const old=q.hairDepth[s]>nodes[i][5]/255
       recent[key]={behind,old}
       if(behind)stats.under++;else stats.over++
       const last=prev?.recent[key]
       if(!last)continue
       stats.retained++
       if(behind!==last.behind)stats.changedWhileCovered++
       if(last.old!==old){stats.thresholdCrossings++;counts.thresholdCrossings++}
     }
   }
   stats.frames++
   return {r,recent}
 }
 const actions=['wave','guide','listen','curlEar','curlWave','curlGuide','weaveHold']
 for(const id of actions){
   let prev
   const n=Math.floor(catalog.actions[id].duration*60)
   for(let j=0;j<=n;j++){
     const t=j/60
     const p=engine.decorate(engine.pose(id,t),t,{wind:1,breeze:.65,air:t})
     prev=frames(id,p,prev)
   }
   for(const t of [.66,.19,.5,.91,.19]){
     const time=t*n/60,pl=engine.player(id)
     pl.seek(time)
     assert.deepEqual(pl.sample().curlOrder,engine.pose(id,time).curlOrder)
   }
 }
 for(const hz of [30,60]){
   let prev,record=[]
   const pl=engine.player('curlEar')
   pl.seek(1.61)
   for(const [id,n,held]of [['listen',85,true],['wave',32,false],['curlGuide',49,false],['listen',46,true],['idle',40,false]]){
     const original=pl.sample().curlOrder
     pl.play(id)
     const cut=pl.sample().curlOrder
     assert(original.R===cut.R&&original.L===cut.L)
     stats.cuts++
     for(let j=0;j<n;j++){
       for(let k=0;k<hz/30;k++)pl.advance(1/hz,false,held)
       const raw=pl.sample()
       record.push([raw.curlOrder.R,raw.curlOrder.L])
       if(hz===60)prev=frames('interrupt',engine.decorate(raw,pl.elapsed,{wind:1,breeze:1,air:pl.elapsed}),prev)
     }
   }
   if(hz===30)stats.reference=record
   else{assert.deepEqual(record,stats.reference);delete stats.reference}
 }
 assert(stats.maxPixelJump<=4,JSON.stringify(stats.clips))
 assert(stats.under>100&&stats.over>100&&stats.changes&&stats.renderChecks>5)
 assert(stats.retained>100&&stats.blocked>50&&stats.thresholdCrossings>0)
 assert.equal(stats.changedWhileCovered,0)
 assert(stats.clips.weaveHold.blocked>0)
 const dest=path.join(root,'Reports',require('./package.json').version)
 fs.mkdirSync(dest,{recursive:true})
 fs.writeFileSync(path.join(dest,'curl-order-check.json'),JSON.stringify(stats,null,2))
 console.log('PASS',stats)
}
check().catch(e=>{delete stats.reference;console.error(e,stats);process.exitCode=1})
