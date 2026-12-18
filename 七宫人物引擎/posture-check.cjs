// Test the skinned character, including the short replies that interrupt
// the reach before the second hand has time to support the elbow.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const {read,root}=require('./local.cjs'),skin=require('./skin.js'),dialogue=require('./conversation.js')
const dist=([a,b],[x,y])=>Math.hypot(x-a,y-b)
const area=([x,y],[a,b],[c,d])=>(a-x)*(d-y)-(b-y)*(c-x)
const fps=60
async function check(){
 const {meta,lib,ctl,rig}=await read()
 const legs=['R','L'].map(side=>{
   const {verts,tri}=skin.mesh(meta,'leg'+side)
   const rest=tri.map(([a,b,c])=>area(verts[a],verts[b],verts[c]))
   const shoe=verts.flatMap((v,i)=>v[1]>=628?[i]:[])
   assert(shoe.length>0)
   return {side,verts,tri,rest,shoe}
 })
 const knee=legs.map(({side})=>skin.pin(meta,'leg'+side,meta.joints['knee'+side]))
 const waist=skin.pin(meta,'coat',[246,288])
 const stats={samples:0,cuts:0,soleDrift:0,minArea:Infinity,maxArea:0,supportGap:0,cutJump:0,
   cutStep:0,maxKneeStep:0,maxWaistStep:0,holdShift:{},supportSamples:0}
 function inspect(p){
   const q=rig.solve(meta,p)
   for(const {side,verts,tri,rest,shoe}of legs){
     const points=verts.map(v=>skin.bind(v,q))
     for(const i of shoe)stats.soleDrift=Math.max(stats.soleDrift,dist(points[i],rig.xy(q['shoe'+side],verts[i])))
     for(const [i,[a,b,c]]of tri.entries()){
       const ratio=area(points[a],points[b],points[c])/rest[i]
       stats.minArea=Math.min(stats.minArea,ratio);stats.maxArea=Math.max(stats.maxArea,ratio)
     }
   }
   const [x]=rig.xy(q.pelvis,meta.joints.hip)
   assert(x>meta.joints.footR[0]&&x<meta.joints.footL[0])
   stats.samples++
   return q
 }
 function support(q){
   const tip=rig.handModel.world(meta,q.hand,q.rightHand.joints.find(f=>f.name==='index').world.at(-1))
   stats.supportGap=Math.max(stats.supportGap,dist(tip,q.left[1]))
   stats.supportSamples++
 }
 const reel=dialogue.rehearsal(ctl,meta,lib,require('./take.cjs').take())
 let last,listen
 for(let i=0;i<=fps*reel.duration;i++){
   const t=i/fps,s=reel.sample(t)
   const q=inspect(ctl.decorate(s.raw,s.elapsed,{articulation:s.voice,delivery:s.delivery,deliveryGain:s.gain}))
   const pts=[waist(q),...knee.map(pin=>pin(q))]
   if(last){
     stats.maxWaistStep=Math.max(stats.maxWaistStep,dist(pts[0],last[0]))
     stats.maxKneeStep=Math.max(stats.maxKneeStep,dist(pts[1],last[1]),dist(pts[2],last[2]))
   }
   if(i===3.5*fps)listen=q
   if(i===5.9*fps){
     stats.travel={wrist:dist(q.points[4],listen.points[4]),hip:q.pose.weight-listen.pose.weight,
       knees:knee.map(pin=>pin(q)[0]-pin(listen)[0]),turn:q.pose.turn-listen.pose.turn,
       waist:dist(waist(q),waist(listen))}
     assert(stats.travel.wrist>120&&stats.travel.hip>12&&Math.min(...stats.travel.knees)>9)
     assert(stats.travel.turn>7&&stats.travel.waist>4)
   }
   if(t>=5.7&&t<=6.1)support(q)
   last=pts
 }
 for(const id of ['listen','think']){
   const player=ctl.player(id)
   let first
   for(let i=0;i<=fps*5;i++){
     if(i)player.advance(1/fps,false,true)
     const q=inspect(ctl.decorate(player.sample(),player.elapsed))
     if(i===fps*1.4)first=q.pose.weight
     if(i===fps*2.2)stats.holdShift[id]=Math.abs(q.pose.weight-first)
     if(id==='think'&&i>=fps*1.4)support(q)
   }
   assert(stats.holdShift[id]>.6)
 }
 const hands=q=>[q.points.at(-1),q.left.at(-1)]
 const maxDist=(a,b)=>Math.max(...a.map((pt,i)=>dist(pt,b[i])))
 for(const [from,to]of [['think','greet'],['wave','think'],['think','lift'],['both','think'],
    ['think','talk'],['think','listen'],['listen','think'],['think','idle']]){
   for(const u of [.12,.18,.24,.30,.40,.72,.93]){
     const pl=ctl.player(from)
     pl.seek(u*pl.duration)
     let prev=hands(inspect(pl.sample()))
     pl.play(to)
     stats.cutJump=Math.max(stats.cutJump,maxDist(prev,hands(inspect(pl.sample()))))
     for(let i=0;i<fps*1.6;i++){
       pl.advance(1/fps)
       const curr=hands(inspect(pl.sample()))
       stats.cutStep=Math.max(stats.cutStep,maxDist(prev,curr));prev=curr
     }
     stats.cuts++
   }
 }
 console.log(stats)
 assert(stats.supportSamples>=200&&stats.supportGap<12)
 assert(stats.cutJump<1e-6&&stats.cutStep<11)
 assert(stats.soleDrift<1e-6&&stats.minArea>.55&&stats.maxArea<1.55)
 assert(stats.maxKneeStep<1.5&&stats.maxWaistStep<1.5)
 const dir=path.join(root,'Reports',require('./package.json').version)
 fs.mkdirSync(dir,{recursive:true})
 fs.writeFileSync(path.join(dir,'posture-check.json'),JSON.stringify(stats,null,2)+'\n')
}
check().catch(e=>{console.error(e);process.exitCode=1})
