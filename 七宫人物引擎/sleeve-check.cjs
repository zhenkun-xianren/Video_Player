// Screen-right arm. Test the sleeve in isolation, without hair, torso,
// hand or backdrop pixels masking holes in the elbow and cuff.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {createCanvas}=require('@napi-rs/canvas'),skin=require('./skin.js')
const {read,root}=require('./local.cjs')
const area=([x,y],[u,v],[a,b])=>(u-x)*(b-y)-(v-y)*(a-x)
const distance=([x,y],[u,v])=>Math.hypot(x-u,y-v)
async function main(){
 const {rig,meta,ctl,imgs,lib}=await read()
 const mesh=['upperL','foreL','capeL'].map(k=>{
   const {verts,tri}=skin.mesh(meta,k)
   for(const [,,weights] of verts)assert(Math.abs(1-weights.reduce((s,[,w])=>s+w,0))<1e-7)
   return {verts,tri,rest:tri.map(([a,b,c])=>area(verts[a],verts[b],verts[c]))}
 })
 const stats={frames:0,cuts:0,maxCutJump:0,minArea:1,maxArea:1,elbow:255,cuff:255,overlap:255,marks:[]}
 const anchors=[['upperL',[318,236]],['upperL',[318,250]],['foreL',[320,265]],['foreL',[319,211]],['capeL',[322,236]]].map(([k,pt])=>skin.pin(meta,k,pt))
 const sample=q=>anchors.map(fn=>fn(q))
 const c=createCanvas(148,148),g=c.getContext('2d')
 function inspect(p,label,mark=false){
   const q=rig.solve(meta,p)
   for(const {verts,tri,rest} of mesh){
     const v=verts.map(pt=>skin.bind(pt,q))
     for(let f=0;f<tri.length;f++){
       const [a,b,d]=tri[f],s=area(v[a],v[b],v[d])/rest[f]
       stats.minArea=Math.min(stats.minArea,s)
       stats.maxArea=Math.max(stats.maxArea,s)
     }
   }
   const [ex,ey]=q.left[1],[wx,wy]=q.left[2]
   const [root]=sample(q)
   function clear(){
     g.resetTransform();g.clearRect(0,0,148,148);g.translate(74-ex,74-ey)
   }
   function solid(buf,x,y,r){
     let a=255
     for(let j=-r;j<=r;j++)for(let i=-r;i<=r;i++){
       if(i*i+j*j>r*r)continue
       const ox=Math.floor(x-ex)+74+i,oy=Math.floor(y-ey)+74+j
       a=Math.min(a,buf[(oy*148+ox)*4+3])
     }
     return a
   }
   clear()
   for(const k of ['upperL','foreL'])skin.draw(g,meta,imgs[k],k,q)
   const pixels=c.data()
   const elbow=solid(pixels,ex,ey,5),cuff=solid(pixels,wx,wy,3)
   stats.elbow=Math.min(stats.elbow,elbow)
   stats.cuff=Math.min(stats.cuff,cuff)
   // The tucked end must be covered by the moving cape even at full reach.
   clear();skin.draw(g,meta,imgs.capeL,'capeL',q)
   const overlap=solid(c.data(),...root,1)
   stats.overlap=Math.min(stats.overlap,overlap)
   if(mark)stats.marks.push({label,elbow,cuff,overlap})
   stats.frames++
 }
 for(const id of ['demo','both','guide','left','confirm','basic','listen','think']){
   for(let i=0;i<=Math.round(lib.actions[id].duration*30);i++){
     const t=i/30
     inspect(ctl.decorate(ctl.pose(id,t),t),id+' '+t,id==='demo'&&[0,42,78,253,273,293,346,366].includes(i))
   }
 }
 for(const t of [.8,1.4,2.5,8.26,9.1,11.6,12.2,13.1]){
   const pl=ctl.player('demo')
   pl.seek(t)
   const pose=()=>ctl.decorate(pl.sample(),pl.elapsed)
   for(let i=0;i<44;i++){
     if(i===0||i===10){
       const before=sample(rig.solve(meta,pose()))
       pl.play(i?'idle':'guide')
       sample(rig.solve(meta,pose())).forEach((pt,j)=>stats.maxCutJump=Math.max(stats.maxCutJump,distance(pt,before[j])))
       stats.cuts++
     }
     inspect(pose(),'cut '+t+' '+i);pl.advance(1/30)
   }
 }
 const turn=require('./conversation.js').rehearsal(ctl,meta,lib,require('./take.cjs').take())
 for(let i=0;i<=turn.duration*60;i++){
   const t=i/60,s=turn.sample(t)
   inspect(ctl.decorate(s.raw,s.elapsed,{articulation:s.voice,delivery:s.delivery,deliveryGain:s.gain}),'turn '+t)
 }
 for(let upperL=meta.limits.upperL[0];upperL<=meta.limits.upperL[1];upperL++){
   inspect({...ctl.pose('idle',0),upperL,foreL:100,pinL:0},'limit '+upperL)
 }
 console.log(stats)
 assert(stats.minArea>.20&&stats.maxArea<2&&stats.maxCutJump<1e-6)
 assert(stats.elbow>=230&&stats.cuff>=230&&stats.overlap>=230)
 const folder=path.join(root,'Reports',require('./package.json').version)
 fs.mkdirSync(folder,{recursive:true})
 fs.writeFileSync(path.join(folder,'sleeve-check.json'),JSON.stringify(stats,null,2)+'\n')
}
main().catch(e=>{console.error(e);process.exitCode=1})
