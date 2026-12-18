// Track material points on the eyes, not just the controller values.
const assert=require('node:assert/strict'),fs=require('fs'),path=require('path')
const {read,root}=require('./local.cjs'),skin=require('./skin.js')
const distance=([x,y],[a,b])=>Math.hypot(x-a,y-b)
const delta=(a,b)=>a.map((x,i)=>x-b[i])
async function main(){
 const {ctl,meta,rig,lib}=await read()
 const eyes=[[221.7,120.5],[259.6,109]]
 const pins=eyes.map(pt=>skin.pin(meta,'head',pt))
 const get=(raw,t,options)=>rig.solve(meta,ctl.decorate(raw,t,options))
 const demo=t=>get(ctl.pose('demo',t),t)
 const stats={frames:0,interruptions:0,maxStep:0,maxJump:0,maxRateError:0,
   maxDisparity:0,eyeLead:0,minArea:1,maxArea:1}
 const sample=q=>pins.map((pin,i)=>delta(pin(q),rig.xy(q.head,eyes[i])))
 for(const [id,{duration}] of Object.entries(lib.actions)){
   let prev
   for(let i=0;i<=Math.round(60*duration);i++){
     const t=i/60,raw=ctl.pose(id,t),q=get(raw,t)
     const auto=sample(q),front=sample(get(raw,t,{look:[0,0,1]}))
     const shift=auto.map((v,k)=>delta(v,front[k]))
     stats.maxDisparity=Math.max(stats.maxDisparity,distance(...shift))
     if(prev)stats.maxStep=Math.max(stats.maxStep,distance(prev,q.gaze))
     assert(Math.hypot(...q.gaze)<=1.000001)
     if(q.pose.lid===1)assert(shift.every(d=>Math.hypot(...d)<1e-6))
     prev=q.gaze;stats.frames++
   }
 }
 const gesture=lib.actions.demo.parts.find(([,key])=>key==='guideBody')[0]
 let eyesFirst,turn
 for(let i=0;i<=120;i++){
   const t=gesture+i/120,q=demo(t)
   if(q.gaze[0]>.75)eyesFirst??=t
   if(q.pose.turn>2)turn??=t
 }
 stats.eyeLead=turn-eyesFirst
 assert(stats.eyeLead>.1&&stats.eyeLead<.48)
 assert(demo(8.38).gaze[0]>.8)
 assert(demo(9.18).gaze[0]<0&&demo(9.18).pose.foreL>70)
 assert(demo(.95).gaze[0]<-.5)
 assert([14.34,14.51,15.4,15.9].every(t=>Math.hypot(...demo(t).gaze)<.16))
 assert(stats.maxDisparity<.14&&stats.maxStep<.2)
 const pl=ctl.player('demo')
 for(const t of [.38,.9,4.01,7.54,7.88,8.64,8.98,9.15,12.06,13.74]){
   for(const next of ['guide','idle','both','listen']){
     pl.play('demo',true);pl.seek(t)
     for(let i=0;i<35;i++){
       if(i===0||i===7){
         const before=sample(get(pl.sample(),pl.elapsed))
         pl.play(i?'listen':next)
         const after=sample(get(pl.sample(),pl.elapsed))
         before.forEach((pt,k)=>stats.maxJump=Math.max(stats.maxJump,distance(pt,after[k])))
         stats.interruptions++
       }
       pl.advance(1/60)
     }
   }
 }
 function replay(rate){
   pl.play('demo',true);pl.seek(8.97);pl.play('both')
   const points=[]
   for(let f=1;f<=2*rate;f++){
     pl.advance(1/rate)
     if(f%(rate/6)===0)points.push(get(pl.sample(),pl.elapsed).gaze)
   }
   return points
 }
 const base=replay(120)
 for(const rate of [24,30,60,144])replay(rate).forEach((p,i)=>{
   stats.maxRateError=Math.max(stats.maxRateError,distance(p,base[i]))
 })
 assert(stats.maxJump<1e-6&&stats.maxRateError<1e-6)
 // Check the full cursor range over a blink and a held side glance.
 const {verts,tri}=skin.mesh(meta,'head')
 const faces=tri.filter(face=>face.some(i=>verts[i][2].some(([k])=>k.startsWith('iris')||k.includes('Lid'))))
 const area=([x,y],[a,b],[u,v])=>(a-x)*(v-y)-(b-y)*(u-x)
 for(const t of [1.34,1.42,4.8,8.42,12.2,14.68,14.77]){
   for(let i=0;i<32;i++){
     const theta=i*Math.PI/16,look=[Math.cos(theta),Math.sin(theta),1]
     const q=get(ctl.pose('demo',t),t,{look})
     for(const ids of faces){
       const rest=ids.map(k=>verts[k])
       const ratio=area(...rest.map(v=>skin.bind(v,q)))/area(...rest)
       stats.minArea=Math.min(stats.minArea,ratio)
       stats.maxArea=Math.max(stats.maxArea,ratio)
     }
   }
 }
 console.log(stats)
 assert(stats.minArea>.12&&stats.maxArea<3)
 const folder=path.join(root,'Reports',require('./package.json').version)
 fs.mkdirSync(folder,{recursive:true})
 fs.writeFileSync(path.join(folder,'gaze-check.json'),JSON.stringify(stats,null,2)+'\n')
}
main().catch(e=>{console.error(e);process.exitCode=1})
