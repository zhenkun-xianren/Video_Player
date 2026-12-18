// Sample the actual render pose, including audio, grip and secondary motion.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const {read,root}=require('./local.cjs'),skin=require('./skin.js'),jp=require('./japanese.js')
const {release}=require('./prosody.js'),{take}=require('./take.cjs')
const dist=([x,y],[u,v])=>Math.hypot(x-u,y-v)
const diff=([x,y],[u,v])=>[x-u,y-v]
const area=([x,y],[a,b],[u,v])=>(a-x)*(v-y)-(b-y)*(u-x)
async function main(){
 const d=take(),{meta,ctl,rig}=await read()
 const quiet=jp.create(new Float32Array(d.track.size),d.track.rate,d.track)
 assert(!quiet.parts.length&&!quiet.motion(.84,meta.joints))
 assert.equal(jp.create(new Float32Array(800),8000,null).motion(.05,meta.joints),null)
 assert(d.parts.some(p=>p.ask)&&d.parts.some(p=>p.accents.length))
 for(const group of d.parts){
   for(let i=1;i<group.accents.length;i++)assert(group.accents[i].t-group.accents[i-1].t>=.94)
 }
 const stats={phrases:d.parts,frames:0,maxHeadTravel:0,maxStep:0,maxExtraStep:0,extraAccel:0,
   maxSlip:0,holds:0,minRatio:1,maxRatio:1,maxBrow:0,maxHair:0,maxScarf:0,peakLockStep:0,questions:0}
 const meshes=['head','mouth1','coat','foreL','upperL','capeL'].map(name=>{
   const {verts,tri}=skin.mesh(meta,name)
   return {verts,tri,base:tri.map(([x,y,z])=>area(verts[x],verts[y],verts[z]))}
 })
 const fingers=q=>meta.contact.fingers.map(id=>{
   const f=q.leftHand.joints.find(j=>j.name===id)
   return rig.handModel.world(meta,q.handL,f.world[3],'L')
 })
 const pins=fingers(rig.solve(meta,ctl.pose('idle',0))).map(v=>skin.pin(meta,'coat',v))
 const chin=skin.pin(meta,'head',[248,152])
 const checks=new Map()
 function run(id,step,offset=0){
   let previous=null,lastDelta=null,prevVelocity=null
   for(let i=0;i<=step*60;i++){
     const t=i/60,u=t+offset,raw=ctl.pose(id,t)
     const articulation=d.sample(u),delivery=d.motion(u,meta.joints)
     const bare=ctl.decorate(raw,t,{articulation})
     const p=ctl.decorate(raw,t,{articulation,delivery})
     if(i%20===0)assert.deepEqual(ctl.decorate(raw,t,{articulation,delivery,deliveryGain:0}),bare)
     for(const key of ['voice','mouth','eyes','lid','weight','roll','drop','upper','fore','upperL','foreL','focus','pinL'])
       assert.deepEqual(p[key],bare[key],key)
     assert.equal(p.feeling[0],bare.feeling[0]);assert.equal(p.feeling[3],bare.feeling[3])
     const q=rig.solve(meta,p),base=rig.solve(meta,bare),point=q.points[0]
     for(const [k,[lo,hi]]of Object.entries(meta.limits))assert(q.pose[k]>=lo-1e-7&&q.pose[k]<=hi+1e-7,k)
     assert.deepEqual(q.pelvis,base.pelvis)
     assert(dist(q.points[1],rig.xy(q.head,meta.joints.neck))<1e-6)
     const drop=1.113*p.voice[2]
     assert(dist(chin(q),rig.xy(q.head,[248+.294*drop,152+.956*drop]))<1e-6)
     if(q.grip.weight>.999999){
       stats.holds++
       fingers(q).forEach((pos,j)=>stats.maxSlip=Math.max(stats.maxSlip,dist(pos,pins[j](q))))
     }
     if(id==='demo'&&i%2===0){
       for(const mesh of meshes){
         const xy=mesh.verts.map(v=>skin.bind(v,q))
         for(let j=0;j<mesh.tri.length;j++){
           const [a,b,c]=mesh.tri[j],ratio=area(xy[a],xy[b],xy[c])/mesh.base[j]
           stats.minRatio=Math.min(stats.minRatio,ratio);stats.maxRatio=Math.max(stats.maxRatio,ratio)
         }
       }
       checks.set(t,delivery)
     }
     const delta=diff(point,base.points[0])
     stats.maxHeadTravel=Math.max(stats.maxHeadTravel,Math.hypot(...delta))
     stats.maxBrow=Math.max(stats.maxBrow,p.feeling[2]-bare.feeling[2])
     stats.maxHair=Math.max(stats.maxHair,...p.locks.map((x,k)=>Math.abs(x-bare.locks[k])))
     stats.maxScarf=Math.max(stats.maxScarf,...p.fabric.map((x,k)=>Math.abs(x-bare.fabric[k])))
     if(previous){
       const velocity=diff(delta,lastDelta)
       stats.maxExtraStep=Math.max(stats.maxExtraStep,Math.hypot(...velocity))
       stats.maxStep=Math.max(stats.maxStep,dist(point,previous.points[0]))
       if(prevVelocity)stats.extraAccel=Math.max(stats.extraAccel,dist(velocity,prevVelocity))
       stats.peakLockStep=Math.max(stats.peakLockStep,...p.locks.map((x,k)=>Math.abs(x-previous.pose.locks[k])))
       prevVelocity=velocity
     }
     previous=q;lastDelta=delta;stats.frames++
   }
 }
 run('demo',16)
 run('talk',3.2,10.8)
 run('wave',2.9,3.31)
 // Verify a cold seek to a late question, a reverse scrub, and clock changes.
 const cold=take()
 for(const [t,frame] of Array.from(checks).reverse())assert.deepEqual(cold.motion(t,meta.joints),frame)
 for(const fps of [30,60,120]){
   for(let i=0;i<16*fps;i+=fps/30)assert.deepEqual(d.motion(i/fps,meta.joints),checks.get(i/fps))
   const p=ctl.player('talk');p.seek(1.2)
   const at=13.46,cue=d.motion(at,meta.joints),voice=d.sample(at)
   const before=rig.solve(meta,ctl.decorate(p.sample(),p.elapsed,{articulation:voice,delivery:cue}))
   p.play('listen')
   const now=rig.solve(meta,ctl.decorate(p.sample(),p.elapsed,{articulation:voice,delivery:cue}))
   assert(dist(before.points[0],now.points[0])<1e-6)
   for(let i=0;i<fps*.5;i++)p.advance(1/fps)
   assert.deepEqual(ctl.decorate(p.sample(),p.elapsed,{delivery:cue,deliveryGain:release(.5)}),ctl.decorate(p.sample(),p.elapsed))
 }
 for(const part of d.parts.filter(p=>p.ask)){
   const t=part.end-.08,cue=d.motion(t,meta.joints)
   assert(cue.brow>.28&&cue.tilt>1.2)
   stats.questions++
 }
 console.log(stats)
 assert(stats.holds>100&&stats.maxSlip<.5,'fingertip slip')
 assert(stats.minRatio>.035&&stats.maxRatio<4,'mesh fold')
 assert(stats.maxExtraStep<.9&&stats.extraAccel<.23&&stats.maxHeadTravel<7.5,'head transition')
 assert(stats.maxBrow>.3&&stats.maxHair>.09&&stats.maxScarf>.05)
 const dir=path.join(root,'Reports',require('./package.json').version)
 fs.mkdirSync(dir,{recursive:true})
 fs.writeFileSync(path.join(dir,'prosody-check.json'),JSON.stringify(stats,null,2))
 console.log('PASS: prosody, wrist grip, face, motion continuity, interrupt and seek')
}
main().catch(e=>{console.error(e);process.exitCode=1})
