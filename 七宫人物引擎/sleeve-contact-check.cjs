// Regression for the two sleeves of B, independently of the legacy rig.
// Sample the same material points as the WebGL and CPU renderers.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const {createCanvas}=require('@napi-rs/canvas')
const {root,read}=require('./b-local.cjs'),skin=require('./skin.js')
const area=([x,y],[u,v],[a,b])=>(u-x)*(b-y)-(v-y)*(a-x)
const distance=([x,y],[u,v])=>Math.hypot(x-u,y-v)
const layers=['coat','bodice','tailB','underL','underR','sleeveL','sleeveR']
const info={hz:60,samples:0,cuts:0,pixels:0,minArea:{},step:0,cutJump:0,peaks:{}}
async function check(){
 const {rig,ctl,meta,lib,imgs}=await read()
 const reel=require('./conversation.js').rehearsal(ctl,meta,lib,require('./take.cjs').take())
 const sample=t=>{
   const s=reel.sample(t)
   return ctl.decorate(s.raw,s.elapsed,{articulation:s.voice,delivery:s.delivery,deliveryGain:s.gain})
 }
 const meshes=layers.map(k=>{
   const {verts,tri}=skin.mesh(meta,k)
   info.minArea[k]=Infinity
   return {k,verts,faces:tri.map(([a,b,c])=>[a,b,c,1/area(verts[a],verts[b],verts[c])])}
 })
 const pins=[[167,277],[141,255],[309,279],[335,262]].map(pt=>skin.pin(meta,'coat',pt))
 const markers=q=>pins.map(f=>f(q)).concat(...['R','L'].map(side=>
   [[0,0],[6,-3],[-6,-3]].map(v=>rig.handModel.world(meta,side==='R'?q.hand:q.handL,v,side))))
 const delta=(a,b)=>Math.max(...a.map((v,i)=>distance(v,b[i])))
 function testPose(p,where,mesh){
   const q=rig.solve(meta,p)
   assert(q.sleeveContact)
   info.samples++
   for(const side of ['R','L']){
     const d=q.sleeveContact[side]
     for(const k of ['lift','deflection','press']){
       const v=Math.abs(d[k])
       assert(Number.isFinite(v))
       info.peaks[side+k]=Math.max(info.peaks[side+k]||0,v)
     }
     // The hand mask and both deformed sleeve openings use one UV frame.
     const h=side==='R'?q.rightHand:q.leftHand
     const [a,b,c,dv,e,f]=h.rim,[x,y]=meta.layers['sleeve'+side].box
     for(const [u,v] of [[0,0],[5,-4],[-5,-4]]){
       const uv=[x+(a+c*u+e*v)/2,y+(b+dv*u+f*v)/2]
       const pt=rig.handModel.world(meta,side==='R'?q.hand:q.handL,[u,v],side)
       assert(distance(pt,rig.xy(d.opening,uv))<1e-6,side+' rim '+where)
     }
   }
   if(mesh)for(const {k,verts,faces} of meshes){
     const pts=verts.map(v=>skin.bind(v,q))
     let low=Infinity
     for(const [a,b,c,inv] of faces)low=Math.min(low,area(pts[a],pts[b],pts[c])*inv)
     assert(low>0,k+' inverted at '+where+' '+low)
     info.minArea[k]=Math.min(info.minArea[k],low)
   }
   return q
 }
 let last
 for(let f=0;f<=reel.duration*info.hz;f++){
   const q=testPose(sample(f/info.hz),f,f%4===0),pts=markers(q)
   if(last)info.step=Math.max(info.step,delta(last,pts))
   last=pts
 }
 for(const [id,clip] of Object.entries(lib.actions)){
   for(let f=0;f<=clip.duration*15;f++){
     const t=f/15
     testPose(ctl.decorate(ctl.pose(id,t),t),id+' '+t,true)
   }
 }
 const player=ctl.player('listen')
 player.seek(1.32)
 for(let i=0;i<36;i++){
   const before=markers(rig.solve(meta,player.sample()))
   player.play(['think','wave','listen','talk','guide','idle'][i%6])
   const after=markers(rig.solve(meta,player.sample()))
   info.cutJump=Math.max(info.cutJump,delta(before,after))
   info.cuts++
   for(let f=0;f<12+(i*7)%32;f++)player.advance(1/info.hz,false,true)
 }
 assert(info.cutJump<1e-6&&info.step<12)
 const lift=(t,side)=>rig.solve(meta,sample(t)).sleeveContact[side].lift
 assert(lift(1.93,'L')>lift(0,'L')+22&&lift(8,'L')<4)
 assert(lift(11.22,'R')>lift(0,'R')+5)
 const canvas=createCanvas(480,720),g=canvas.getContext('2d')
 for(const t of [0,1.1,1.32,1.65,1.93,4.82,5.52,8,10.34,10.83,11.23,12.32,13,13.51,14,16.71]){
   const p=sample(t),q=rig.solve(meta,p),off=rig.solve(meta,{...p,collision:false})
   assert(!off.sleeveContact&&!off.clothContact.contacts.length)
   assert(delta([...q.points,...q.left],[...off.points,...off.left])<1e-6)
   // Isolate the sleeve and wrist so the cape, hair and backdrop cannot
   // hide a hole in the arm. Probe a band across both joints.
   for(const side of ['R','L']){
     const [s,e,w]=side==='R'?q.points.slice(2):q.left
     g.clearRect(0,0,480,720)
     for(const name of ['under','sleeve']){
       const k=name+side
       skin.draw(g,meta,imgs[k],k,q)
     }
     rig.handModel.draw(g,meta,q.pose,q,imgs.handPaint,3,side)
     const data=g.getImageData(0,0,480,720).data
     const tip=rig.handModel.world(meta,side==='R'?q.hand:q.handL,[0,9],side)
     for(const [a,b,lo] of [[s,e,.45],[e,w,0],[w,tip,0]]){
       const dx=b[0]-a[0],dy=b[1]-a[1],r=Math.hypot(dx,dy)
       for(let f=lo;f<=1;f+=.04)for(const n of [-2,0,2]){
         const x=Math.floor(a[0]+f*dx-n*dy/r),y=Math.floor(a[1]+f*dy+n*dx/r)
         assert(data[4*(x+480*y)+3]>80,'exposed '+side+' '+t+' '+x+'/'+y+' at '+f)
         info.pixels++
       }
     }
   }
 }
 const out=path.join(root,'Reports',require('./package.json').version)
 fs.mkdirSync(out,{recursive:true})
 fs.writeFileSync(path.join(out,'sleeve-contact-check.json'),JSON.stringify(info,null,2))
 console.log(info)
}
check().catch(e=>{console.error(e);process.exitCode=1})
