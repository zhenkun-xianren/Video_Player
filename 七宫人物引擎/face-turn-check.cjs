// Follow the rendered surfaces, including projected hand contact and cuts.
// Never infer side-view foreshortening from the controller angle alone.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {bind,root}=require('./b-local.cjs'),skin=require('./skin.js'),turn=require('./face-turn.js')
const {rig,meta,lib}=bind(),kit=require('./action-kit.js')
const pack=structuredClone(require('./face-turn-examples.json'))
pack.actions.push({id:'justHead',title:'仅提取头颈',duration:3.4,clips:[{action:'turnSpeech',at:0,zones:['head']}]})
const {engine,model}=kit.install(rig,meta,lib,pack)
const stats={frames:0,near:[],far:[],nose:[],areaMin:1,areaMax:1,triangles:0,contact:0,contactFrames:0,cuts:0,cutJump:0,rateDrift:0,maxStep:0,lipFrames:0}
const pose=(name,t)=>engine.decorate(engine.pose(name,t),t,{wind:0,blink:false,breath:false})
const solve=(name,t)=>rig.solve(model,pose(name,t))
const dist=([a,b],[c,d])=>Math.hypot(a-c,b-d)
const area=([a,b],[c,d],[e,f])=>(c-a)*(f-b)-(d-b)*(e-a)
const project=(x,y)=>skin.pin(model,'head',[x,y])
const chin=project(250,146),nose=project(238,127),lip=project(246,137)
const eyes=[[project(213,123),project(230,118)],[project(251,112),project(268,107)]]
const idle=pose('idle',0),neutral=rig.solve(model,idle)
assert.equal(neutral.faceTurn,null)
assert.equal(rig.solve(model,{...idle,tilt:7,bow:4}).faceTurn,null)
const width=(q,i)=>dist(...eyes[i].map(eye=>eye(q)))
const meshes=['head','blink','mouth1','neckB'].map(k=>{
 const {verts,tri}=skin.mesh(model,k)
 return {k,verts,tri:tri.filter(ids=>ids.some(i=>verts[i][6])).map(ids=>[...ids,area(...ids.map(i=>verts[i]))])}
})
for(let n=-16;n<=16;n++){
 const q=rig.solve(model,{...idle,faceYaw:n/16,lid:Math.abs(n%5)/4,voice:[.85,.43,.89],face:[.2,.1,.6,.34,.28,.63]})
 for(const {k,verts,tri}of meshes){
   // The neck UVs use body coordinates. Only the other three atlases
   // have the extra head-to-body calibration scale.
   const m=k==='neckB'?q.neckB:q.head,scaleArea=m[0]*m[3]-m[1]*m[2]
   const pts=verts.map(v=>skin.bind(v,q))
   for(const [a,b,c,ref]of tri){
     const ratio=area(pts[a],pts[b],pts[c])/ref/scaleArea
     stats.triangles++
     stats.areaMin=Math.min(stats.areaMin,ratio)
     stats.areaMax=Math.max(stats.areaMax,ratio)
   }
 }
 if(Math.abs(n)!==16)continue
 const side=n>0?1:0
 stats.far.push(width(q,side)/width(neutral,side))
 stats.near.push(width(q,1-side)/width(neutral,1-side))
 stats.nose.push(dist(nose(q),nose(neutral)))
 assert(Math.sign(nose(q)[0]-nose(neutral)[0])===Math.sign(n))
 // Compare relief in head space. Levelling the resting tilt also
 // rotates the eyes and nose around a different pivot than the chin.
 const travel=pin=>{
   const [a,b,c,d,x,y]=q.head,[u,v]=pin(q)
   const at=rig.xy(neutral.head,[(d*(u-x)-c*(v-y))/(a*d-b*c),(a*(v-y)-b*(u-x))/(a*d-b*c)])
   return dist(at,pin(neutral))
 }
 assert(travel(nose)>travel(lip)&&travel(lip)>travel(chin))
 assert.equal(q[n>0?'sideLeft':'sideRight'].coverage,1)
 assert.equal(q[n<0?'sideLeft':'sideRight'],null)
}
assert(stats.near.every(v=>v>1&&v<1.12)&&stats.far.every(v=>v<.86&&v>.72),JSON.stringify(stats))
assert(stats.areaMin>.20&&stats.areaMax<2.1,JSON.stringify(stats))
for(const {id,duration}of pack.actions){
 let prior
 for(let i=0;i<=Math.round(duration*60);i++){
   const q=solve(id,i/60),degrees=q.faceTurn?.degrees||0
   stats.frames++
   if(i===0||i===Math.round(duration*60))assert(Math.abs(degrees)<1e-5,id+' '+degrees)
   if(prior!==undefined)stats.maxStep=Math.max(stats.maxStep,Math.abs(degrees-prior))
   prior=degrees
   if(id==='turnSpeech'&&degrees < -10&&q.pose.voice[0]>.15)stats.lipFrames++
   if(id==='turnChin'&&q.pose.Bchin===1&&degrees>8){
     const index=q.leftHand.joints.find(f=>f.name==='index')
     const tip=rig.handModel.world(model,q.handL,index.world[3],'L')
     stats.contact=Math.max(stats.contact,dist(tip,chin(q)))
     stats.contactFrames++
   }
 }
}
assert(stats.lipFrames>20&&stats.contactFrames>30&&stats.contact<.01&&stats.maxStep<2,JSON.stringify(stats))
assert(solve('justHead',1.4).faceTurn.degrees< -14)
assert(solve('turnStudy',1.45).faceTurn.degrees< -33&&solve('turnStudy',3.21).faceTurn.degrees>33)
assert(Math.abs(turn.solve({faceYaw:2,followYaw:1}).degrees)<=38)
const error=(a,b)=>Math.max(...a.map((v,i)=>Math.abs(v-b[i])))
function cuts(hz){
 const p=engine.player('turnStudy'),out=[]
 p.seek(2.2)
 const sample=()=>{
   const q=rig.solve(model,p.sample())
   return [q.faceTurn?.degrees||0,...nose(q),...lip(q),...chin(q),...eyes.flat().flatMap(f=>f(q))]
 }
 for(const [id,frames]of [['turnSpeech',28],['turnChin',42],['turnStudy',27],['think',20],['turnStudy',64],['idle',35]]){
   const before=sample()
   p.play(id);stats.cuts++
   stats.cutJump=Math.max(stats.cutJump,error(before,sample()))
   for(let i=1;i<=frames*hz/30;i++){
     p.advance(1/hz)
     if(i%(hz/30)===0)out.push(sample())
   }
 }
 return out
}
const reference=cuts(30)
for(const rate of [60,120])cuts(rate).forEach((v,i)=>stats.rateDrift=Math.max(stats.rateDrift,error(reference[i],v)))
assert(stats.cutJump<1e-6&&stats.rateDrift<1e-6,JSON.stringify(stats))
const dir=path.join(root,'Reports',require('./package.json').version)
fs.mkdirSync(dir,{recursive:true})
fs.writeFileSync(path.join(dir,'face-turn-check.json'),JSON.stringify(stats,null,2)+'\n')
console.log(stats)
