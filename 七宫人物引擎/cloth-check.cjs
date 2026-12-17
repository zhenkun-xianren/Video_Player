const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs')
const {read,root}=require('./local.cjs'),skin=require('./skin.js')
const rate=60
const span=a=>Math.max(...a)-Math.min(...a)
const distance=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]))
const area=([x,y],[u,v],[s,t])=>(u-x)*(t-y)-(v-y)*(s-x)
async function main(){
 const {meta,lib,rig,ctl}=await read()
 const {verts,tri}=skin.mesh(meta,'coat')
 const rest=tri.map(([i,j,k])=>area(verts[i],verts[j],verts[k]))
 const stats={frames:0,cuts:0,minArea:Infinity,maxArea:0,cutJump:0,peakStep:0,peakStepChange:0}
 const points=[[82,296],[314,516],[178,366],[320,368]].map(xy=>skin.pin(meta,'coat',xy))
 const world=q=>points.map(pin=>pin(q))
 const peaks=Array(6).fill(0)
 function examine(p){
   const q=rig.solve(meta,p)
   const posed=verts.map(v=>skin.bind(v,q))
   stats.frames++
   for(let f=0;f<tri.length;f++){
     const [i,j,k]=tri[f]
     const a=area(posed[i],posed[j],posed[k])/rest[f]
     stats.minArea=Math.min(stats.minArea,a)
     stats.maxArea=Math.max(stats.maxArea,a)
   }
   return q
 }
 for(const [id,{duration}] of Object.entries(lib.actions)){
   const player=ctl.player(id)
   for(let i=0;i<=Math.round(rate*duration);i++){
     const t=i/rate,raw=ctl.pose(id,t),p=ctl.decorate(raw,t)
     const q=examine(p)
     if(id==='demo')raw.fabric.forEach((x,j)=>peaks[j]=Math.max(peaks[j],Math.abs(x)))
     if(i%17===0){
       player.seek(t)
       assert.deepEqual(player.sample().fabric,raw.fabric)
       const fixed=rig.solve(meta,{...p,fabric:Array(6).fill(0)})
       assert.deepEqual(q.points,fixed.points)
       assert.deepEqual(q.left,fixed.left)
     }
   }
   assert.deepEqual(ctl.pose(id,0).fabric,ctl.pose(id,duration).fabric)
 }
 stats.maxAngles=peaks
 assert(peaks.every(a=>a>.3&&a<4))
 const idle=ctl.pose('idle',0),still=rig.solve(meta,idle)
 const track=Array.from({length:16*rate+1},(_,i)=>{
   const t=i/rate,p=ctl.decorate(idle,t),q=rig.solve(meta,p)
   const off=rig.solve(meta,ctl.decorate(idle,t,{breath:false}))
   assert.deepEqual(off.points,still.points)
   assert.deepEqual(off.pose.fabric,idle.fabric)
   return [q.points[1][1],q.points[2][1],q.left[0][1],p.weight]
 })
 assert.deepEqual(track[0],track.at(-1))
 stats.breathSpan=track[0].map((_,k)=>span(track.map(row=>row[k])))
 assert(stats.breathSpan.every(x=>x>1&&x<5))
 // A cut into another action, and a second cut while the first is settling.
 const names=['wave','listen','both','left','guide','nod','idle']
 for(let i=0;i<42;i++){
   const actor=ctl.player(names[i%names.length])
   actor.seek(actor.duration*(.15+.1*(i%6)))
   const sample=()=>ctl.decorate(actor.sample(),actor.elapsed)
   let prev,prior
   for(let j=-2;j<=76;j++){
     if(j===0||j===5+i%25){
       const from=world(rig.solve(meta,sample()))
       actor.play(names[(i+(j?4:1))%names.length])
       const to=world(rig.solve(meta,sample()))
       stats.cuts++
       to.forEach((pt,k)=>stats.cutJump=Math.max(stats.cutJump,distance(pt,from[k])))
     }
     const pos=world(examine(sample()))
     if(prev)pos.forEach((pt,k)=>{
       stats.peakStep=Math.max(stats.peakStep,distance(pt,prev[k]))
       if(prior)stats.peakStepChange=Math.max(stats.peakStepChange,distance(pt,prev[k].map((a,m)=>2*a-prior[k][m])))
     })
     prior=prev;prev=pos
     actor.advance(1/rate)
   }
 }
 // Drive the two shoulders and the waist once, then hold the body still.
 const advance=require('./cloth.js').simulator(120)
 const test=Array.from({length:180},(_,i)=>{
   const a=Math.min(1,i/24)
   return advance({...idle,turn:6*a,lean:10*a,roll:-2*a,weight:-6*a,drop:2*a})
 })
 stats.peakFrames=test[0].map((_,j)=>test.reduce((m,row,i)=>Math.abs(row[j])>Math.abs(test[m][j])?i:m,0))
 assert(stats.peakFrames[4]>stats.peakFrames[0]&&stats.peakFrames[5]>stats.peakFrames[1])
 assert(test.at(-1).every(x=>Math.abs(x)<.01))
 console.log(JSON.stringify(stats))
 assert(stats.minArea>.15&&stats.maxArea<2.5,'cloth triangle deformation')
 assert(stats.cutJump<1e-8&&stats.peakStep<8&&stats.peakStepChange<3,'fabric handover')
 const out=path.join(root,'Reports',require('./package.json').version)
 fs.mkdirSync(out,{recursive:true})
 fs.writeFileSync(path.join(out,'cloth-check.json'),JSON.stringify(stats,null,2)+'\n')
}
main().catch(e=>{console.error(e);process.exitCode=1})
