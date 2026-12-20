const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const {createCanvas}=require('@napi-rs/canvas')
const {read,root}=require('./b-local.cjs'),kit=require('./action-kit.js'),depth=require('./arm-depth.js')
const pack=require('./depth-examples.json'),folder=path.join(root,'Reports',require('./package.json').version)
const points=q=>[...q.points.slice(2),...q.left]
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
const error=(a,b)=>Math.max(...points(a).map((v,i)=>dist(v,points(b)[i])))
async function test(){
 const {meta,lib,rig,imgs,ctl}=await read()
 const stats={samples:0,seam:0,cuts:0,jump:0,rateError:0,peakStep:0,peakChange:0,legacy:0,switchPixels:0,occlusion:[]}
 const bad=structuredClone(require('./spatial-examples.json'))
 bad.actions=bad.actions.slice(0,1)
 bad.actions[0].tracks={armDepthR:depth.tracks(bad.actions[0].duration,1)}
 assert.throws(()=>kit.install(rig,meta,lib,bad),/接触冲突/)
 assert(!Object.hasOwn(lib.actions,bad.actions[0].id))
 const repeat={id:'oneSide',title:'只取左臂',duration:6,clips:[{at:0,action:'behindBack',span:6,zones:['armL']}]}
 const {model,engine,ids}=kit.install(rig,meta,lib,{...pack,actions:[...pack.actions,repeat]})
 const solve=p=>rig.solve(model,p)
 const one=solve(engine.pose('oneSide',3))
 assert(one.armDepth.L===1&&one.armDepth.R===0)
 assert.deepEqual(depth.order(model,one).map(pass=>pass.hands),[['L'],['R']])
 for(const [id,a]of Object.entries(lib.actions)){
   if(a.extension)continue
   for(let i=0;i<6;i++){
     const t=i*a.duration/6,q=solve(engine.pose(id,t))
     assert(!depth.order(model,q)&&error(q,rig.solve(meta,ctl.pose(id,t)))<1e-7,id)
     stats.legacy++
   }
 }
 function exercise(id,t,next,duration){
   const pl=engine.player(id);pl.seek(t)
   const start=solve(pl.sample())
   if(next)pl.play(next)
   let last,vel
   for(let k=0;k<=Math.round(duration*60);k++){
     const q=solve(pl.sample()),pts=points(q)
     if(!k)stats.jump=Math.max(stats.jump,error(start,q))
     for(const side of ['R','L']){
       const R=side==='R',arm=R?q.points.slice(2):q.left
       stats.seam=Math.max(stats.seam,dist(arm[2],rig.xy(R?q.hand:q.handL,model.joints['wrist'+side])))
       assert(dist(arm[1],arm[2])>30)
     }
     if(last){
       const delta=pts.map(([x,y],j)=>[x-last[j][0],y-last[j][1]])
       for(const [j,v]of delta.entries()){
         stats.peakStep=Math.max(stats.peakStep,Math.hypot(...v))
         if(vel)stats.peakChange=Math.max(stats.peakChange,dist(v,vel[j]))
       }
       vel=delta
     }
     last=pts;stats.samples++;pl.advance(1/60)
   }
   if(!next)return
   const at=rate=>{
     const p=engine.player(id);p.seek(t);p.play(next)
     for(let i=0;i<rate*.5;i++)p.advance(1/rate)
     return solve(p.sample())
   }
   stats.rateError=Math.max(stats.rateError,error(at(30),at(120)));stats.cuts++
 }
 for(const id of ids)exercise(id,0,null,engine.player(id).duration)
 for(const t of [.58,1.35,2.7,4.4])for(const next of ['idle','listen','think','wave'])exercise('behindBack',t,next,2)
 assert(stats.jump<1e-6&&stats.rateError<1e-6&&stats.seam<1e-6&&stats.peakStep<14&&stats.peakChange<3,JSON.stringify(stats))
 const ctx=createCanvas(480,720).getContext('2d')
 const render=d=>{
   const p=engine.decorate({...engine.pose('idle',0),armDepthR:d,armDepthL:d},0,{wind:0,air:0})
   ctx.clearRect(0,0,480,720)
   const q=rig.draw(ctx,model,imgs,p)
   return {data:ctx.getImageData(0,0,480,720).data,q}
 }
 for(const value of [.12,.29,.32,.51,.54,.55]){
   const a=render(value-1e-7).data,b=render(value+1e-7).data
   let count=0
   for(let i=0;i<a.length;i+=4){
     let delta=Math.abs(a[i+3]-b[i+3])
     for(let j=0;j<3;j++)delta=Math.max(delta,Math.abs(a[i+j]*a[i+3]-b[i+j]*b[i+3])/255)
     if(delta>15)count++
   }
   stats.switchPixels=Math.max(stats.switchPixels,count)
 }
 assert(stats.switchPixels<5,JSON.stringify(stats))
 const {q,data}=render(1)
 const passes=depth.order(model,q)
 assert.deepEqual(passes[0].hands,['R','L'])
 assert.deepEqual(passes[1].hands,[])
 // Verify the torso genuinely occludes the hand pixels. Compare against
 // an independent torso-only draw on the same deformed mesh.
 ctx.clearRect(0,0,480,720)
 const skin=require('./skin.js')
 for(const key of ['bodice','coat'])skin.draw(ctx,model,imgs[key],key,q)
 const cloth=ctx.getImageData(0,0,480,720).data
 for(const pt of [q.points[4],q.left[2]]){
   const offset=(Math.round(pt[0])+480*Math.round(pt[1]))*4
   assert(cloth[offset+3]>=250)
   const diff=Math.max(...Array.from(data.slice(offset,offset+3),(x,j)=>Math.abs(x-cloth[offset+j])))
   stats.occlusion.push(diff);assert(diff<=4,JSON.stringify(stats))
 }
 fs.mkdirSync(folder,{recursive:true})
 fs.writeFileSync(path.join(folder,'depth-check.json'),JSON.stringify(stats,null,2))
 console.log('PASS',JSON.stringify(stats))
}
test().catch(e=>{console.error(e);process.exitCode=1})
