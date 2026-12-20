const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const {read,root}=require('./b-local.cjs'),brush=require('./b-hair.js'),curl=require('./curl-contact.js')
const kit=require('./action-kit.js'),pack=require('./hair-depth-examples.json')
const report=path.join(root,'Reports',require('./package.json').version)
const stat={samples:0,fastCrossings:0,cuts:0,cutJump:0,locked:0,front:0,back:0,
  contactTypes:{},digits:{},clips:{},release:0,maxJointChange:0,maxMove:0,steadyError:0}
const difference=(a,b)=>Math.max(...a.map((v,i)=>Math.abs(v-b[i])))
const field=q=>q.hairContact.offsets.flat()
const touch=q=>q.hairContact.contacts.filter(c=>c.depth!=null)
async function main(){
 const profile=await require('./curl-map.cjs')()
 assert.deepEqual(profile,require('./curl-map.json'))
 stat.probes=profile.nodes.length
 stat.locks=new Set(profile.nodes.map(row=>row[7]).filter(n=>n>=0)).size
 stat.disks=Object.values(profile.parts).flat().length
 assert(stat.locks===7&&stat.probes>70&&stat.disks>=40)
 // A fingertip which crosses a sample between fixed steps should make
 // contact, but an identical path displaced in depth should not.
 const capsule=(x,y,depth)=>({type:'finger',a:[x,y],b:[x,y-4],depth,reach:1,r:2})
 for(const side of [-1,1])for(const d of [6,11,22,35])for(const dz of [0,.12]){
   const prev=capsule(-side*d,0,.36-dz),now=capsule(side*d,0,.36+dz)
   assert(!curl.contact(0,0,3,.36,now,null,0,0))
   const hit=curl.contact(0,0,3,.36,now,prev,0,0)
   assert(hit?.swept&&hit.vx*side>0&&hit.load>.5)
   assert(!curl.contact(0,0,3,.96,now,prev,0,0))
   stat.fastCrossings++
 }
 const {rig,meta,lib,imgs}=await read()
 const depth=require('./hair-depth.js'),img=depth.atlas(imgs.head)
 const {width:w,height:h}=img,g=img.getContext('2d'),pixels=g.getImageData(0,0,w,h).data
 let count=0,missed=0
 for(const [,,line]of depth.locks){
   for(let j=1;j<line.length;j++)for(let k=0;k<=20;k++){
     const x=Math.round(line[j-1][0]*(1-k/20)+line[j][0]*k/20)
     const y=Math.round(line[j-1][1]*(1-k/20)+line[j][1]*k/20),o=4*(y*w+x)
     if(pixels[o+3]<180)continue
     const found=profile.nodes.some(([u,v,,,r,z])=>Math.abs(z-pixels[o])<.21*255&&Math.hypot(x/2-u,y/2-14-v)<r+1.9)
     if(!found)missed++
     count++
   }
 }
 stat.coverage={count,missed}
 assert(count>1000&&missed===0,JSON.stringify(stat.coverage))
 const {model,engine}=kit.install(rig,meta,lib,pack)
 const decorate=(p,t)=>engine.decorate(p,t,{wind:1,breeze:0,air:t})
 const solve=(id,t,overrides)=>rig.solve(model,{...decorate(engine.pose(id,t),t),...overrides})
 const reach=solve('listen',1.15)
 const shapes=curl.shapes(model,reach)
 for(const side of ['R','L']){
   const finger=shapes.filter(s=>s.side===side&&s.type==='finger')
   const digits=side==='R'?reach.rightHand:reach.leftHand
   assert(finger.length===15&&new Set(finger.map(f=>f.digit)).size===5)
   for(const [i,f]of finger.entries()){
     const joint=digits.joints[Math.floor(i/3)]
     assert(f.digit===joint.name&&f.segment===i%3)
     for(const [index,point]of [f.a,f.b].entries()){
       const world=rig.handModel.world(model,side==='R'?reach.hand:reach.handL,joint.world[f.segment+index],side)
       assert(difference(world,point)<1e-9)
     }
   }
 }
 for(const {id,duration}of pack.actions.concat(['listen','wave','guide','think'].map(id=>({id,duration:lib.actions[id].duration})))){
   let last,peak=0,total=0
   for(let i=0;i<=duration*30;i++){
     const t=i/30,q=solve(id,t)
     const contacts=touch(q)
     for(const c of contacts){
       assert(c.gap<0&&c.depthGap<.32&&c.load>0&&Number.isFinite(c.point[1]))
       stat.contactTypes[c.type]=(stat.contactTypes[c.type]||0)+1
       if(c.digit)stat.digits[c.digit]=(stat.digits[c.digit]||0)+1
     }
     total+=contacts.length
     if(i%6===0){
       const clear=solve(id,t,{hairCollision:false})
       stat.maxJointChange=Math.max(stat.maxJointChange,difference(q.points.flat(),clear.points.flat()),difference(q.left.flat(),clear.left.flat()))
       assert.deepEqual(q.hairDepth,clear.hairDepth)
       assert(!touch(clear).length)
       const front=solve(id,t,{curlOrder:null,hairDepthR:-1,hairDepthL:-1})
       assert(!touch(front).length)
       stat.front++
       const rear=solve(id,t,{curlOrder:null,hairDepthR:1,hairDepthL:1})
       assert(touch(rear).every(c=>c.strandDepth>.68))
       stat.back++
       const frozen=solve(id,t,{wind:0})
       assert(!frozen.hairContact.contacts.length)
       stat.locked++
     }
     const now=field(q)
     if(last)peak=Math.max(peak,difference(now,last))
     last=now
     stat.samples++
   }
   stat.clips[id]={total,peak}
   stat.maxMove=Math.max(stat.maxMove,peak)
 }
 assert(stat.maxJointChange===0)
 for(const k of ['upper','arm','cuff','palm','finger'])assert(stat.contactTypes[k],k)
 assert(Object.keys(stat.digits).length===5,JSON.stringify(stat.digits))
 for(const {id}of pack.actions)for(const target of ['listen','idle','guide','wave']){
   const pl=engine.player(id);pl.seek(1.74)
   const get=()=>field(rig.solve(model,decorate(pl.sample(),pl.elapsed)))
   const start=get();pl.play(target)
   stat.cutJump=Math.max(stat.cutJump,difference(start,get()))
   stat.cuts++
 }
 assert(stat.cutJump<1e-7)
 // Changing depth alone must not pull an occupied curl through the hand.
 // Move clear, then revisit exactly the same pose on the requested side
 // and compare against an independently settled run.
 const step=brush.simulator(model,120),calm=brush.simulator(model,120)
 const free=solve('listen',1.15,{curlOrder:null,hairCollision:false,hairDepthL:-1})
 for(let i=0;i<240;i++){step(reach);calm(free)}
 const entered=step.order().L
 assert(entered&16)
 for(let i=0;i<400;i++){
   step(free)
   assert(step.order().L&16,'outer curl changed sides inside the sleeve')
 }
 stat.blockedDifference=difference(step.flow(),calm.flow())
 assert(stat.blockedDifference>1)
 const rest=solve('idle',.31,{hairCollision:false})
 for(let i=0;i<48;i++)step(rest)
 assert.equal(step.order().L,0)
 const loaded=step.flow()
 step(free)
 stat.release=difference(step.flow(),calm.flow())
 assert(stat.release>1&&difference(loaded,step.flow())<.5)
 for(let i=0;i<400;i++){step(free);calm(free)}
 stat.steadyError=difference(step.flow(),calm.flow())
 assert(stat.steadyError<1e-5)
 fs.mkdirSync(report,{recursive:true})
 fs.writeFileSync(path.join(report,'curl-contact-check.json'),JSON.stringify(stat,null,2))
 console.log('PASS',stat)
}
main().catch(e=>{console.error(e,stat);process.exitCode=1})
