const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const {createCanvas}=require('@napi-rs/canvas')
const {read,root}=require('./b-local.cjs'),kit=require('./action-kit.js'),skin=require('./skin.js')
const pack=require('./hair-depth-examples.json'),folder=path.join(root,'Reports',require('./package.json').version)
async function main(){
 const {rig,meta,lib,imgs}=await read()
 const bad=structuredClone(pack)
 bad.actions[0].tracks.hairDepthL[1][1]=-1.01
 assert.throws(()=>kit.install(rig,meta,lib,bad),/发束遮挡值/)
 assert(!lib.actions.curlEar)
 const extra={id:'twoCurls',title:'双臂独立发束',duration:5,clips:[
   {at:0,action:'curlWave',zones:['armR'],span:5},
   {at:0,action:'curlGuide',zones:['armL'],span:5}]}
 const {model,engine}=kit.install(rig,meta,lib,{...pack,actions:[...pack.actions,extra]})
 const out={cuts:0,jump:0,frames:0,peakStep:0,rateError:0,views:[]}
 const arms=['R','L'],ids=[...pack.actions.map(x=>x.id),extra.id]
 const sample=p=>rig.solve(model,p).hairDepth
 for(const id of ids){
   const start=engine.pose(id,0)
   assert(Object.values(sample(start)).every(d=>d===0))
   for(const next of ['idle','wave','listen','twoCurls']){
     function pathAt(hz){
       const pl=engine.player(id);pl.seek(1.74)
       const orig=sample(pl.sample())
       pl.play(next)
       const path=[]
       let prev=orig
       for(let i=0;i<=hz;i++){
         const d=sample(pl.sample());out.frames++
         for(const side of arms){
           const delta=Math.abs(d[side]-prev[side])
           if(!i)out.jump=Math.max(out.jump,delta)
           if(hz===60)out.peakStep=Math.max(out.peakStep,delta)
           assert(d[side]>=0&&d[side]<=1)
         }
         prev=d
         if(i%(hz/30)===0)path.push(d)
         pl.advance(1/hz)
       }
       return path
     }
     const a=pathAt(30),b=pathAt(60)
     for(let i=0;i<a.length;i++)for(const side of arms)
       out.rateError=Math.max(out.rateError,Math.abs(a[i][side]-b[i][side]))
     out.cuts++
   }
 }
 assert(out.jump<1e-6&&out.rateError<1e-6&&out.peakStep<.25,JSON.stringify(out))
 const g=createCanvas(960,1440).getContext('2d')
 g.scale(2,2)
 function draw(p){
   g.clearRect(0,0,480,720)
   const q=rig.draw(g,model,imgs,p)
   return {q,pix:g.getImageData(0,0,960,720).data}
 }
 // Compare with the actual deformed source pixels, including transparent
 // openings. No shift of the bones or changes to the silhouette are allowed.
 for(const [id,t,side,wind]of [['listen',1.13,'L',1],['wave',1.43,'R',1],['guide',1.28,'L',0],['twoCurls',2.35,'L',1],['twoCurls',1.57,'R',1]]){
   const p=engine.decorate(engine.pose(id,t),t,{wind,breeze:.45,air:t,articulation:[0,0,0]})
   // Isolate coverage from the depth-dependent collision response.
   const frame=x=>draw({...p,curlOrder:null,hairCollision:false,hairDepthL:-1,hairDepthR:-1,['hairDepth'+side]:x})
   const {q,pix:front}=frame(-1),{pix:auto}=frame(0),{pix:middle}=frame(.32),{q:back,pix:rear}=frame(1)
   assert.deepEqual(q.points,back.points);assert.deepEqual(q.left,back.left)
   assert.deepEqual(q.hairContact,back.hairContact)
   g.clearRect(0,0,480,720);skin.draw(g,model,imgs.head,'head',q)
   const head=g.getImageData(0,0,960,720).data
   let changed=0,match=0,other=0,opening=0,partial=0,automatic=0,opaque=0
   for(let i=0;i<front.length;i+=4){
     const x=(i/4)%960
     const delta=pic=>Math.abs(pic[i+1]-front[i+1])
     if(delta(middle)>22)partial++
     if(delta(auto)>22)automatic++
     if(Math.abs(front[i+3]-rear[i+3])>2)opaque++
     if(delta(rear)<=22)continue
     changed++
     if(head[i+3]===0)opening++
     if(side==='R'?x>=480:x<480)other++
     if(head[i+3]>=235&&Math.abs(rear[i+1]-head[i+1])<=6)match++
   }
   const test={id,t,side,wind,changed,automatic,partial,match,other,opening,opaque}
   out.views.push(test)
   assert(changed>100&&match>.55*changed&&other===0&&opening===0&&opaque===0,JSON.stringify(test))
   if(id!=='twoCurls')assert(automatic>0&&partial>0&&partial<changed,JSON.stringify(test))
   const again=frame(-1).pix
   assert(Buffer.from(again).equals(Buffer.from(front)),'stale curl after seek')
 }
 const mixed=sample(engine.pose(extra.id,2.75))
 assert(mixed.L>.99&&mixed.R<.12,JSON.stringify(mixed))
 fs.mkdirSync(folder,{recursive:true})
 fs.writeFileSync(path.join(folder,'hair-depth-check.json'),JSON.stringify(out,null,2))
 console.log('PASS',out)
}
main().catch(e=>{console.error(e);process.exitCode=1})
