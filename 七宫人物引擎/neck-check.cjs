// Check the jaw-to-cowl seam on the actual skinned surfaces. Do not let
// hands, props, or an opaque background fill gaps in the test image.
const {read,root}=require('./b-local.cjs'),skin=require('./skin.js')
const fs=require('node:fs'),path=require('node:path')
const assert=require('node:assert/strict'),{createCanvas}=require('@napi-rs/canvas')
const version=require('./package.json').version
const area=([a,b],[c,d],[e,f])=>(c-a)*(f-b)-(d-b)*(e-a)
const stats={samples:0,limits:0,clips:[],cuts:0,jump:0,tests:0,minAlpha:255,gaps:0,minArea:1,maxArea:1}
async function check(){
 const {meta,rig,ctl,lib,imgs}=await read(),{world,face}=meta.scarfB
 const {verts,tri}=skin.mesh(meta,'neckB')
 const areas=tri.map(ids=>area(...ids.map(i=>verts[i])))
 const order=meta.layersOrder.map(([id])=>id)
 assert(order.indexOf('neckB')>=0&&order.indexOf('neckB')<order.indexOf('head')&&order.indexOf('head')<order.indexOf('coat'))
 const g=createCanvas(176,126).getContext('2d')
 const point=(m,space,x,y)=>rig.xy(m,rig.xy(space,[x,y]))
 function pose(p,label,render=true){
   const q=rig.solve(meta,p),pts=verts.map(v=>skin.bind(v,q))
   stats.samples++
   for(let i=0;i<tri.length;i++){
     const [a,b,c]=tri[i],relative=area(pts[a],pts[b],pts[c])/areas[i]
     stats.minArea=Math.min(relative,stats.minArea);stats.maxArea=Math.max(relative,stats.maxArea)
   }
   if(!render)return pts
   const x0=q.points[1][0]-44,y0=q.points[1][1]-36
   g.resetTransform();g.clearRect(0,0,176,126)
   g.scale(2,2);g.translate(-x0,-y0)
   for(const k of ['neckB','head','coat'])skin.draw(g,meta,imgs[k],k,q)
   const pixels=g.getImageData(0,0,176,126).data
   // Traverse adjacent columns from the lower cheek to the inside fold.
   for(let x=476;x<=564;x+=2){
     const [a,b]=point(q.head,face,x,244),[c,d]=point(q.torso,world,x,307)
     const steps=Math.ceil(2*Math.hypot(a-c,b-d))
     for(let j=0;j<=steps;j++){
       const u=Math.floor(2*(a+(c-a)*j/steps-x0)),v=Math.floor(2*(b+(d-b)*j/steps-y0))
       const alpha=pixels[4*(v*176+u)+3]
       if(!Number.isFinite(alpha))throw Error('Probe outside canvas '+label)
       if(alpha<stats.minAlpha){stats.minAlpha=alpha;stats.weakest={label,x,j,u,v}}
       stats.tests++
       if(alpha<225)stats.gaps++
     }
   }
   return pts
 }
 const idle=ctl.decorate(ctl.pose('idle',0),0)
 const limits=meta.limits
 for(const tilt of [...limits.tilt,0])for(const lean of [...limits.lean,0]){
   for(const bow of [...limits.bow,0])for(const roll of limits.roll){
     pose({...idle,tilt,roll,lean,bow,voice:[.8,0,1]},'range '+[tilt,roll,lean,bow]);stats.limits++
   }
 }
 // Exercise the full yaw limit separately from pitch, then together.
 for(const faceYaw of [-1,1])for(const tilt of [...limits.tilt,0]){
   for(const bow of [...limits.bow,0]){
     pose({...idle,faceYaw,tilt,bow,voice:[.87,.42,.94]},'yaw '+[faceYaw,tilt,bow]);stats.limits++
   }
 }
 for(const [id,clip]of Object.entries(lib.actions)){
   stats.clips.push(id)
   for(let i=0;i<=8;i++){
     const t=clip.duration*i/8
     pose(ctl.decorate(ctl.pose(id,t),t),id+' '+i)
   }
 }
 const player=ctl.player('listen')
 player.seek(1.45)
 const snapshot=()=>pose(ctl.decorate(player.sample(),player.elapsed),'cut',false)
 for(const id of ['think','bounce','listen','wave','bashful','talk','idle']){
   const starting=snapshot()
   player.play(id)
   const next=snapshot()
   stats.jump=Math.max(stats.jump,...starting.map(([x,y],i)=>Math.hypot(x-next[i][0],y-next[i][1])))
   stats.cuts++
   for(let i=0;i<22;i++){player.advance(1/30);if(i%5===0)pose(ctl.decorate(player.sample(),player.elapsed),id+' cut '+i)}
 }
 const dir=path.join(root,'Reports',version)
 fs.mkdirSync(dir,{recursive:true})
 fs.writeFileSync(path.join(dir,'neck-check.json'),JSON.stringify(stats,null,2))
 console.log(stats)
 assert(stats.minArea>.15&&stats.maxArea<2.1,'folded or overstretched neck')
 assert(stats.jump<1e-5,'neck jumps at transition')
 assert.equal(stats.gaps,0)
}
check().catch(err=>{console.error(err);process.exitCode=1})
