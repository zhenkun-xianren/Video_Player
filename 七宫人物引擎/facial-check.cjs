// Compare visible expression pixels in the same head coordinate system.
// We also test the held pose clock and incoming velocities at rapid cuts.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {createCanvas}=require('@napi-rs/canvas')
const {root,read}=require('./local.cjs'),skin=require('./skin.js')
const dialog=require('./conversation.js'),take=require('./take.cjs').take()
const distance=([a,b],[c,d])=>Math.hypot(a-c,b-d)
const delta=(a,b)=>Math.max(...a.map((x,j)=>Math.abs(x-b[j])))
async function test(){
 const {rig,ctl,lib,imgs,meta}=await read()
 const reel=dialog.rehearsal(ctl,meta,lib,take)
 const stats={peakChannelStep:0,peakStepChange:0,cutJump:0,cuts:0,frames:0,
   separation:[],holds:{},maxChinError:0,elbowX:[Infinity,-Infinity],elbowY:[Infinity,-Infinity]}
 const get=t=>{
   const s=reel.sample(t)
   const p=ctl.decorate(s.raw,s.elapsed,{articulation:s.voice,delivery:s.delivery,deliveryGain:s.gain})
   assert.deepEqual(p.voice,s.voice)
   // Low bits and phonemes have to remain unchanged under every expression.
   assert.equal(skin.mouthIndex(p)%4096,skin.mouthIndex({...p,face:null}))
   return p
 }
 const relative=(q,[x,y])=>{
   const [a,b,c,d,u,v]=q.head
   return [a*(x-u)+b*(y-v),c*(x-u)+d*(y-v)]
 }
 const pins=[[190,72],[303,62],[243,126],[240,124],[242,61]].map(pt=>[skin.pin(meta,'head',pt),pt])
 let previous,speed
 for(let i=0;i<=reel.duration*60;i++){
   const t=i/60,p=get(t),q=rig.solve(meta,p)
   assert(p.face.every(v=>Number.isFinite(v)&&v>=0&&v<=1))
   for(const [pin,pt]of pins)assert(distance(relative(q,pin(q)),pt)<1e-6)
   if(t>=5.37&&t<=6.1){
     const [x,y]=q.left[1]
     stats.elbowX=[Math.min(x,stats.elbowX[0]),Math.max(x,stats.elbowX[1])]
     stats.elbowY=[Math.min(y,stats.elbowY[0]),Math.max(y,stats.elbowY[1])]
     const j=q.leftHand.joints.find(f=>f.name==='index')
     const tip=rig.handModel.world(meta,q.handL,j.world[3],'L')
     stats.maxChinError=Math.max(stats.maxChinError,distance(relative(q,tip),[250,146]))
     assert(x>283&&x<297&&x>q.left[2][0]+13&&x<q.left[0][0])
   }
   if(previous){
     const v=p.face.map((x,j)=>x-previous[j])
     stats.peakChannelStep=Math.max(stats.peakChannelStep,delta(p.face,previous))
     if(speed)stats.peakStepChange=Math.max(stats.peakStepChange,delta(v,speed))
     speed=v
   }
   previous=p.face;stats.frames++
 }
 assert(stats.maxChinError<3&&stats.peakChannelStep<.16&&stats.peakStepChange<.06)
 for(const id of ['listen','think','greet','wave']){
   for(const next of ['idle','listen','think','greet']){
     for(const t of [.11,.29,.54,.91,1.22,1.53]){
       const player=ctl.player(id);player.seek(t)
       const src=player.sample().face
       player.play(next)
       stats.cutJump=Math.max(stats.cutJump,delta(src,player.sample().face))
       player.advance(.76)
       assert.deepEqual(player.sample().face,ctl.pose(next,.76).face)
       stats.cuts++
     }
   }
 }
 assert.equal(stats.cutJump,0)
 for(const id of ['listen','think']){
   let reference
   for(const fps of [24,30,60,120]){
     const pl=ctl.player(id),frames=[]
     for(let i=1;i<=fps*7;i++){
       pl.advance(1/fps,false,true)
       if(i%fps===0&&i>=2*fps)frames.push(pl.sample().face)
     }
     assert.equal(pl.age,lib.actions[id].hold)
     if(reference)assert(delta(reference.flat(),frames.flat())<1e-8)
     reference=frames
   }
   stats.holds[id]=Math.max(...reference.map(row=>delta(reference[0],row)))
   assert(stats.holds[id]>.08,'face froze with the held arm')
 }
 function pixels(p){
   const q=rig.solve(meta,p),c=createCanvas(246,186),g=c.getContext('2d')
   g.scale(3,3);g.translate(-200,-87)
   const [a,b,cx,d,x,y]=q.head
   g.transform(a,cx,b,d,-a*x-b*y,-cx*x-d*y)
   for(const k of ['head','blink','mouth1'])if(skin.visible(k,p)){
     skin.draw(g,meta,k==='mouth1'?skin.mouthFrame(imgs,p):imgs[k],k,q)
   }
   return Buffer.from(c.data())
 }
 const poses=[3.3,5.54,10.65].map(get)
 const faces=poses.map(pixels)
 // All three examples are between syllables, without blink, caption or hand.
 poses.forEach((p,i)=>{
   assert.deepEqual(p.voice,[0,0,0]);assert.equal(p.lid,0)
   assert(p.face[i]>.65)
   assert.deepEqual(faces[i],pixels(p))
 })
 for(let i=0;i<3;i++){
   const a=faces[i],b=faces[(i+1)%3]
   let eyes=0,mouth=0
   for(let y=0;y<186;y++)for(let x=0;x<246;x++){
     const off=(y*246+x)*4
     const diff=Math.abs(a[off+1]-b[off+1])
     if(y<120&&diff>12)eyes++
     if(y>126&&x>=105&&x<=171&&diff>12)mouth++
   }
   stats.separation.push({eyes,mouth})
   assert(eyes>200&&mouth>130,'insufficient expression contrast')
 }
 console.log(stats)
 const dir=path.join(root,'Reports',require('./package.json').version)
 fs.mkdirSync(dir,{recursive:true})
 fs.writeFileSync(path.join(dir,'facial-check.json'),JSON.stringify(stats,null,2)+'\n')
}
test().catch(e=>{console.error(e);process.exitCode=1})
