// Sample the same pose track used by the browser. Blender never embeds scripts.
const {root,model}=require('./local.cjs'),fs=require('node:fs'),path=require('node:path')
const rig=require('./engine.js'),lib=require('./motions.json')
const meta=JSON.parse(fs.readFileSync(path.join(model,'model.json')))
const skin=require('./skin.js')
const {loadImage,createCanvas}=require('@napi-rs/canvas')
async function main(){
const painted=Object.fromEntries(await Promise.all(['head','mouth1','mouth2','mouth3'].map(async id=>
 [id,await loadImage(path.join(model,id+'.png'))])))
const {model:bound,images}=skin.bundle(meta,painted)
const blink=await loadImage(path.join(model,'blink.png'))

const meshes=Object.fromEntries(bound.layersOrder.map(([name])=>name).filter(skin.has).map(name=>[name,skin.mesh(bound,name)]))
const bones=[...new Set(Object.values(meshes).flatMap(item=>item.verts.flatMap(v=>v[2].map(w=>w[0]))))]
const ctl=rig.create(meta,lib),fps=30
const take=require('./take.cjs').take()
const dialogue=require('./conversation.js'),replay=dialogue.rehearsal(ctl,meta,lib,take)
const markers=dialogue.events.map(([at,id])=>[at,dialogue.labels[id]])
const raw=Array.from({length:replay.duration*fps+1},(_,i)=>{
 const state=replay.sample(i/fps)
 return ctl.decorate(state.raw,state.elapsed,{articulation:state.voice,delivery:state.delivery,deliveryGain:state.gain})
})
const solved=raw.map(p=>rig.solve(meta,p))
const frames=solved.map(q=>q.pose)
const bindFrames=solved.map(q=>{
 return Object.fromEntries(bones.map(id=>[id,q[id]]))
})
const folder=path.join(root,'Animation','Daily-v6.5')
fs.mkdirSync(folder,{recursive:true})
const hair={layers:{},order:bound.layersOrder}
// Reserve tile zero for the unchanged open eye. The other tiles include
// the same iris highlights, brows, blush and moving lashes as WebGL.
const eyes=new Map([[0,0]]),eyeTiles=[skin.lidFrame(meta,blink,0)]
const lids={indices:solved.map(q=>{
 const key=skin.eyeIndex(q.pose,q)
 if(!eyes.has(key)){
   eyes.set(key,eyeTiles.length)
   eyeTiles.push(skin.eyeFrame(meta,blink,q))
 }
 return eyes.get(key)
}),tiles:Math.ceil(Math.sqrt(eyes.size))}
const side=lids.tiles,eye=eyeTiles[0],atlas=createCanvas(eye.width*side,eye.height*side)
const atlasCtx=atlas.getContext('2d')
eyeTiles.forEach((im,i)=>atlasCtx.drawImage(im,i%side*eye.width,Math.floor(i/side)*eye.height))
images.blink=atlas
console.log('Eye tiles',eyes.size)
// Deduplicate the actual aperture samples in this performance, including
// an empty tile. Only one mouth is ever visible, even under frame scrubbing.
const slots=new Map(),mouthTiles=[]
const lips={indices:frames.map(p=>{
 const id=skin.mouthIndex(p)
 if(!slots.has(id)){
   slots.set(id,mouthTiles.length)
   mouthTiles.push(skin.mouthFrame(painted,p))
 }
 return slots.get(id)
}),active:frames.map(p=>skin.visible('mouth1',p)),tiles:Math.ceil(Math.sqrt(slots.size))}
const {width,height}=mouthTiles[0],n=lips.tiles
images.mouth1=createCanvas(width*n,height*n)
const mouthCtx=images.mouth1.getContext('2d')
for(const [i,image] of mouthTiles.entries())mouthCtx.drawImage(image,(i%n)*width,Math.floor(i/n)*height)
delete images.mouth2;delete images.mouth3
console.log('Mouth tiles',slots.size)
for(const [id,texture] of Object.entries(images)){
 hair.layers[id]={box:bound.layers[id].box}
 fs.writeFileSync(path.join(folder,id+'.png'),texture.toBuffer('image/png'))
}
// Hand shapes are cached relative to each wrist. The cuff translation is
// applied to the control hierarchy as well as the painted sleeve mesh.
const wristOffsets=solved.map(q=>[q.delta,q.deltaL])
function exportHand(side){
 let geometry
 const poses=[],sequence=[],cache=new Map()
 for(const [i,p] of frames.entries()){
   const hand=side==='R'?solved[i].rightHand:solved[i].leftHand
   const values=JSON.stringify([hand.yaw,hand.pitch,hand.cup,hand.joints.map(j=>j.chain),side==='R'?p.palm:p.palmL])
   if(!cache.has(values)){
     const {triangles,points,parts,tex}=rig.handModel.build(meta.hand,p,hand)
     geometry??={triangles,parts,tex,vertices:points.length}
     cache.set(values,poses.length)
     poses.push(Buffer.from(new Float32Array(points.flat()).buffer))
   }
   sequence.push(cache.get(values))
 }
 fs.writeFileSync(path.join(folder,'hand-'+side+'.bin'),Buffer.concat(poses))
 console.log('Hand',side,geometry.vertices,'vertices',geometry.triangles.length,'faces',poses.length,'poses')
 return {...geometry,sequence,count:poses.length,angle:meta.hand.baseAngle[side]}
}
// Bake the moving cross sections, not a stack of raster frames.
function exportLocks(){
 const {bands,colors,edge}=require('./locks.js')
 let groups
 const data=solved.map((q,i)=>{
   const points=[],locks=rig.looseHair(q)
   if(i===0)groups=locks.map(lock=>lock.points.length)
   for(const lock of locks)for(const [j,edges]of bands.entries()){
     for(let s=0;s<lock.points.length;s++)for(const k of edges){
       const [x,y]=edge(lock,s,k)
       points.push(x-240,360-y,j*.065)
     }
   }
   return Buffer.from(new Float32Array(points).buffer)
 })
 fs.writeFileSync(path.join(folder,'locks.bin'),Buffer.concat(data))
 return {groups,colors,vertices:data[0].length/12}
}
const locks=exportLocks()
const hands={R:exportHand('R'),L:exportHand('L')}
fs.writeFileSync(path.join(folder,'performance.json'),JSON.stringify({fps,markers,meshes,bones,bindFrames,frames,hands,locks,hair,lids,lips,wristOffsets}))
console.log(frames.length,'samples including loop boundary')
}
main().catch(e=>{console.error(e);process.exitCode=1})
