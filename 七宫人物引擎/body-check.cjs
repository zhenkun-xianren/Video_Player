// Regression checks for motion quality. Values are measured in the rig's
// 480 by 720 coordinate system; no wall clock or guessed viewer frame rate.
const {read,root}=require('./local.cjs')
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const skin=require('./skin.js')
async function check(){
 const {meta,rig,ctl,lib}=await read()
 const result={skeleton:{},footDrift:0,faceDrift:0,meshes:{},speech:{}}
 const foot=[],face=[]
 for(const key of ['head','coat','legR','legL']){
   const {verts,tri}=skin.mesh(meta,key)
   result.meshes[key]={vertices:verts.length,triangles:tri.length}
   for(const v of verts){
     const [x,y,links]=v
     assert(Math.abs(1-links.reduce((s,[k,w])=>s+w,0))<1e-7)
     if(key.startsWith('leg')&&y>=628)foot.push([key.at(-1),v])
     // Measure the skull at fixed landmarks. Moving eyelids and lips are
     // validated by portrait-check.cjs relative to these anchors.
     if(key==='head'&&x>=207&&x<=277&&y>91&&y<155&&links.length===1&&links[0][0]==='head')face.push(v)
   }
 }
 assert(foot.length&&face.length)
 const span=xs=>Math.max(...xs)-Math.min(...xs)
 const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
 for(const id of ['wave','lift','left','guide','both','confirm','demo']){
   const duration=lib.actions[id].duration,series=[]
   for(let i=0;i<=Math.ceil(duration*60);i++){
     const t=i/60,p=ctl.decorate(ctl.pose(id,t),t),q=rig.solve(meta,p)
     // Every shoe vertex must follow its rigid shoe frame, even in swing.
     for(const [side,v] of foot)result.footDrift=Math.max(result.footDrift,distance(rig.xy(q['shoe'+side],v),skin.bind(v,q)))
     for(const v of face)result.faceDrift=Math.max(result.faceDrift,distance(rig.xy(q.head,v),skin.bind(v,q)))
     series.push([p.weight,q.points[0][0],q.points[2][1],q.left[0][1],p.hair,p.scarf,p.hem])
   }
   const [hip,head,shoulderR,shoulderL,hair,scarf,hem]=series[0].map((_,j)=>+span(series.map(p=>p[j])).toFixed(2))
   result.skeleton[id]={hip,head,shoulderR,shoulderL,hair,scarf,hem}
   assert(hip>5&&head>8&&Math.max(shoulderR,shoulderL)>7&&hair>1&&scarf>1&&hem>.4,id)
 }
 assert(result.footDrift<1e-6&&result.faceDrift<1e-6)
 for(const id of ['demo','talk','continuous']){
   const spans=id==='demo'?lib.actions.demo.speech:id==='talk'?lib.curves.talk.speech:[[0,10]]
   let duration=0,changes=0,minFrames=Infinity
   for(const [start,end] of spans){
     let previous,begin
     for(let i=Math.ceil(start*60);i<Math.ceil(end*60);i++){
       const t=i/60,shape=ctl.decorate(ctl.pose(id,t),t,{speaking:id==='continuous'}).mouth
       if(shape!==previous){
         if(previous!==undefined){changes++;if(previous)minFrames=Math.min(minFrames,i-begin)}
         begin=i;previous=shape
       }
     }
     duration+=end-start
   }
   result.speech[id]={changesPerSecond:+(changes/duration).toFixed(2),minOpenFramesAt60:minFrames}
   assert(changes/duration<11&&minFrames>=4)
 }
 const folder=path.join(root,'Reports/0.8.13')
 fs.mkdirSync(folder,{recursive:true})
 fs.writeFileSync(path.join(folder,'body-check.json'),JSON.stringify(result,null,2)+'\n')
 console.log(JSON.stringify(result))
}
check().catch(e=>{console.error(e);process.exitCode=1})
