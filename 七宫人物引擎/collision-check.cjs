// End-to-end separation tests on the mesh after skinning. All distances in
// rig pixels. The stress track is deliberately separate from the action bank.
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs')
const {read,root}=require('./local.cjs'),skin=require('./skin.js'),solver=require('./collision.js')
const distance=([x,y],[a,b])=>Math.hypot(x-a,y-b)
const area=([x,y],[a,b],[c,d])=>(a-x)*(d-y)-(c-x)*(b-y)
async function main(){
 const {ctl,rig,meta,lib}=await read()
 const stats={samples:0,cuts:0,cutJump:0,peakStepChange:0,stressFrames:0,minArea:1,maxArea:1,
   surfaces:['upper sleeve','cuff','scarf vs hem','scarf vs leg'].map(name=>({name,hits:0,before:0,after:0}))}
 const pins=[[85,288],[122,262],[177,324],[353,362],[360,362],[302,510]].map(pt=>skin.pin(meta,'coat',pt))
 const positions=q=>pins.map(pin=>pin(q))
 function inspect(p,label){
   const q=rig.solve(meta,p),rows=solver.measure(meta,q)
   assert.equal(rows.length,13)
   for(const {group,margin,gap} of rows){
     const s=stats.surfaces[group]
     s.after=Math.max(s.after,margin-gap)
     assert(gap>=margin-1e-6,label+' '+s.name+' gap '+gap)
   }
   const seen=new Set()
   for(const {group,depth} of q.clothContact.contacts){
     const s=stats.surfaces[group]
     s.before=Math.max(s.before,depth)
     if(!seen.has(group))s.hits++
     seen.add(group)
   }
   stats.samples++
   return q
 }
 for(const [id,a] of Object.entries(lib.actions)){
   for(let i=0;i<=a.duration*60;i++){
     const t=i/60,p=ctl.decorate(ctl.pose(id,t),t)
     const q=inspect(p,id+' '+t)
     if(i%9===0||q.clothContact.contacts.length){
       const free=rig.solve(meta,{...p,collision:false})
       assert.deepEqual(free.points,q.points)
       assert.deepEqual(free.left,q.left)
       assert.deepEqual(free.head,q.head)
       assert.deepEqual(free.grip.targets,q.grip.targets)
       assert.deepEqual(free.knees,q.knees)
       assert(free.clothContact.values.every(x=>!x))
       if(id==='idle')assert.deepEqual(positions(free),positions(q))
     }
   }
 }
 // Exercise each of the regular contact zones (release, double cut and seek).
 const player=ctl.player('demo')
 for(const t of [4.33,4.49,4.98,5.17,5.91,6.16,8.33,8.94,9.54,11.64,12.03,12.7]){
   for(const next of ['listen','wave','guide','idle']){
     player.play('demo',true);player.seek(t-2/60)
     const frame=()=>ctl.decorate(player.sample(),player.elapsed)
     let last,prev
     for(let i=-2;i<69;i++){
       if(i===0||i===15){
         const before=positions(rig.solve(meta,frame()))
         player.play(i===0?next:'nod')
         const after=positions(rig.solve(meta,frame()))
         before.forEach((pt,k)=>stats.cutJump=Math.max(stats.cutJump,distance(pt,after[k])))
         stats.cuts++
       }
       const now=positions(inspect(frame(),'cut '+t+' '+i))
       if(prev)now.forEach((pt,k)=>{
         const extrapolate=last[k].map((a,j)=>2*a-prev[k][j])
         stats.peakStepChange=Math.max(stats.peakStepChange,distance(pt,extrapolate))
       })
       prev=last;last=now
       player.advance(1/60)
     }
   }
 }
 assert(stats.cutJump<1e-7&&stats.peakStepChange<2)
 const {verts,tri}=skin.mesh(meta,'coat')
 // Simultaneously turn the torso and swing the long curl into the leg.
 for(let i=0;i<=120;i++){
   const a=Math.sin(Math.PI*i/120)
   const p={...ctl.pose('idle',0),lean:19*a,scarf:5*a,fabric:[0,2*a,0,0,0,3*a]}
   const q=inspect(p,'stress '+i)
   const xyz=verts.map(v=>skin.bind(v,q))
   for(const [u,v,w]of tri){
     const ratio=area(xyz[u],xyz[v],xyz[w])/area(verts[u],verts[v],verts[w])
     stats.minArea=Math.min(stats.minArea,ratio)
     stats.maxArea=Math.max(stats.maxArea,ratio)
   }
   stats.stressFrames++
 }
 assert(stats.minArea>.15&&stats.maxArea<2.5)
 assert(stats.surfaces.every(s=>s.hits&&s.before>.2))
 // The simulation clock, not the display rate, determines the result.
 function replay(rate){
   const actor=ctl.player('demo')
   actor.seek(5.02);actor.play('listen')
   const trace=[]
   for(let i=1;i<=rate;i++){
     actor.advance(1/rate)
     if(i%(rate/6)===0)trace.push(positions(rig.solve(meta,ctl.decorate(actor.sample(),actor.elapsed))))
   }
   return trace
 }
 const base=replay(120)
 for(const rate of [24,30,60])replay(rate).forEach((row,i)=>{
   row.forEach((pt,j)=>assert(distance(pt,base[i][j])<1e-6))
 })
 const out=path.join(root,'Reports',require('./package.json').version)
 fs.mkdirSync(out,{recursive:true})
 fs.writeFileSync(path.join(out,'collision-check.json'),JSON.stringify(stats,null,2)+'\n')
 console.log(JSON.stringify(stats))
}
main().catch(e=>{console.error(e);process.exitCode=1})
