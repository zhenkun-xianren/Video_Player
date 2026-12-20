// Older packs remain readable. Their depth keys cannot cut through
// a hand, sleeve or forearm, even at an interrupted pose.
const {read,root}=require('./b-local.cjs'),{createCanvas}=require('@napi-rs/canvas')
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path')
async function main(){
 const {meta,rig,lib,imgs}=await read(),pack=require('./hair-depth-examples.json')
 const plain=pack.actions.map(a=>({...a,id:a.id+'Plain',tracks:{}}))
 const {model,engine}=require('./action-kit.js').install(rig,meta,lib,{...pack,actions:pack.actions.concat(plain)})
 const stats={poses:0,identicalFrames:0,unchangedContact:0,cuts:0}
 const ctx=createCanvas(480,720).getContext('2d')
 function render(p){
   ctx.clearRect(0,0,480,720)
   const q=rig.draw(ctx,model,imgs,p)
   assert(!q.curlOrder&&!q.hairDepth)
   return Buffer.from(ctx.getImageData(0,0,480,720).data)
 }
 for(const a of pack.actions){
   for(let j=0;j<=30;j++){
     const t=j*a.duration/30
     const sample=id=>engine.decorate(engine.pose(id,t),t,{wind:1,breeze:.33,air:t})
     const p=sample(a.id),ref=sample(a.id+'Plain')
     assert.deepEqual(p.hairFlow,ref.hairFlow)
     assert.deepEqual(rig.solve(model,p).hairContact,rig.solve(model,ref).hairContact)
     stats.unchangedContact++
     if(j%5===0){
       const before=render(ref)
       for(const d of [-1,1]){
         const now=render({...p,hairDepthR:d,hairDepthL:d,curlOrder:{R:511,L:511}})
         assert(before.equals(now),a.id+' '+t)
         stats.identicalFrames++
       }
     }
     stats.poses++
   }
   const player=engine.player(a.id);player.seek(a.duration*.48)
   const pose=()=>rig.solve(model,player.sample())
   const q=pose();player.play('listen')
   const after=pose()
   assert.deepEqual(q.left,after.left)
   assert.deepEqual(q.points,after.points);stats.cuts++
 }
 const active=fs.readFileSync('scarf-b.js','utf8')
 assert(!/hairDepth|curlOrder|hair-depth|curl-order/.test(active))
 const layer=model.layersOrder.map(x=>x[0])
 for(const k of ['underR','underL','sleeveR','sleeveL'])assert(layer.indexOf('head')<layer.indexOf(k))
 const dir=path.join(root,'Reports',require('./package.json').version)
 fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(path.join(dir,'hair-depth-check.json'),JSON.stringify(stats,null,2))
 console.log('PASS',stats)
}
main().catch(e=>{console.error(e);process.exitCode=1})
