// Inspect the actual bound curls and compare enabled / disabled poses at
// identical times. Foreground arms can overlap in projection; measure their
// brush response separately from the signed gaps at scarf and shoulders.
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs')
const {read,root}=require('./local.cjs'),skin=require('./skin.js'),hair=require('./hair-contact.js')
const distance=([x,y],[a,b])=>Math.hypot(x-a,y-b)
async function main(){
 const {ctl,meta,imgs,rig,lib}=await read()
 const probes=hair.bind(meta),{images,model}=skin.bundle(meta,imgs)
 const stats={frames:0,cuts:0,maxJump:0,maxRateError:0,maxLinkError:0,release:0,
   groups:probes.map(({id,type,uv})=>({id,type,uv,hits:0,maxResponse:0,minSignedGap:type==='arm'?null:Infinity}))}
 for(const {id,uv} of probes){
   const [x,y,w,h]=model.layers[id].box,c=images[id]
   const at=[Math.round((uv[0]-x)*c.width/w),Math.round((uv[1]-y)*c.height/h)]
   assert(c.getContext('2d').getImageData(...at,1,1).data[3]>190,'empty hair probe '+id)
 }
 function points(q){return probes.map(s=>s.pin(q))}
 function sample(p){
   const q=rig.solve(meta,p),after=hair.measure(meta,q)
   const off=rig.solve(meta,{...p,hairCollision:false})
   const before=hair.measure(meta,off)
   assert(!off.hairContact.contacts.length)
   for(const key of ['head','points','left','collarR','collarL','shortTip','longTip','clothContact','irisR','irisL','lipCenter']){
     assert.deepEqual(q[key],off[key],key+' changed on hair contact')
   }
   const pts=points(q),free=points(off)
   after.forEach(({gap,type},i)=>{
     const row=stats.groups[i]
     if(type!=='arm'){
       row.minSignedGap=Math.min(row.minSignedGap,gap)
       assert(gap>=-1e-6,row.id+' crossed '+type+' '+gap)
       assert(gap+1e-6>=before[i].gap,'support moved inward '+row.id)
     }
     if(before[i].load>.05){
       row.hits++
       row.maxResponse=Math.max(row.maxResponse,distance(pts[i],free[i]))
     }
   })
   if(stats.frames%10===0){
     const locked=rig.looseHair(off)
     rig.looseHair(q).forEach(({points},i)=>{
       const ref=locked[i].points
       for(let j=1;j<points.length;j++){
         stats.maxLinkError=Math.max(stats.maxLinkError,Math.abs(distance(points[j],points[j-1])-distance(ref[j],ref[j-1])))
       }
     })
   }
   stats.frames++
   return pts
 }
 for(const wind of [1,1.8]){
   for(const [id,a] of Object.entries(lib.actions)){
     for(let i=0;i<=a.duration*60;i++)sample(ctl.decorate(ctl.pose(id,i/60),i/60,{wind}))
   }
 }
 for(const t of [1.22,2.41,4.33,5.02,5.71,8.54,11.55,12.26]){
   const raw=ctl.pose('demo',t),still=ctl.decorate(raw,t,{wind:0})
   assert.deepEqual(points(rig.solve(meta,still)),points(rig.solve(meta,{...still,hairCollision:false})))
   sample(ctl.decorate(raw,t,{wind:1,breeze:0}))
   for(const target of ['idle','listen','wave','both']){
     const pl=ctl.player('demo')
     pl.seek(t)
     const pose=()=>ctl.decorate(pl.sample(),pl.elapsed,{wind:1,breeze:0})
     for(let i=0;i<82;i++){
       if(i===0||i===17){
         const old=points(rig.solve(meta,pose()))
         pl.play(i?'idle':target)
         const now=points(rig.solve(meta,pose()))
         old.forEach((pt,k)=>stats.maxJump=Math.max(stats.maxJump,distance(pt,now[k])))
         stats.cuts++
       }
       sample(pose())
       pl.advance(1/60)
     }
     stats.release=Math.max(stats.release,...pl.sample().hairLoad)
   }
 }
 function replay(hz){
   const pl=ctl.player('demo'),track=[]
   pl.seek(5.02);pl.play('listen')
   for(let i=1;i<=hz;i++){
     pl.advance(1/hz)
     if(i%(hz/6)===0)track.push(points(rig.solve(meta,ctl.decorate(pl.sample(),pl.elapsed))))
   }
   return track
 }
 const ref=replay(120)
 for(const hz of [24,30,60,144])replay(hz).forEach((pts,i)=>{
   pts.forEach((pt,k)=>stats.maxRateError=Math.max(stats.maxRateError,distance(pt,ref[i][k])))
 })
 assert(stats.groups.every(g=>g.hits>0&&g.maxResponse>.5))
 assert(stats.maxLinkError<1e-6&&stats.maxJump<1e-6&&stats.maxRateError<1e-6&&stats.release<.001)
 const out=path.join(root,'Reports',require('./package.json').version)
 fs.mkdirSync(out,{recursive:true})
 fs.writeFileSync(path.join(out,'hair-contact-check.json'),JSON.stringify(stats,null,2)+'\n')
 console.log(JSON.stringify(stats))
}
main().catch(e=>{console.error(e);process.exitCode=1})
