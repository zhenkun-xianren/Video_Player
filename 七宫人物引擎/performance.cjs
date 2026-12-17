// Sample the same pose track used by the browser. Blender never embeds scripts.
const {root,model}=require('./local.cjs'),fs=require('node:fs'),path=require('node:path')
const rig=require('./engine.js'),lib=require('./motions.json')
const meta=JSON.parse(fs.readFileSync(path.join(model,'model.json')))
const skin=require('./skin.js')
const meshes=Object.fromEntries(['legs','head','coat','upperR','foreR','foreL'].map(name=>[name,skin.mesh(meta,name)]))
const bones=[...new Set(Object.values(meshes).flatMap(item=>item.verts.flatMap(v=>v[2].map(w=>w[0]))))]
const ctl=rig.create(meta,lib),a=lib.actions.demo,fps=30
const raw=Array.from({length:a.duration*fps+1},(_,i)=>ctl.decorate(ctl.pose('demo',i/fps),i/fps))
const solved=raw.map(p=>rig.solve(meta,p))
const frames=solved.map(q=>q.pose)
const bindFrames=solved.map(q=>{
 return Object.fromEntries(bones.map(id=>[id,q[id]]))
})
const folder=path.join(root,'Animation','Daily-v4.3')
fs.mkdirSync(folder,{recursive:true})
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
const hands={R:exportHand('R'),L:exportHand('L')}
fs.writeFileSync(path.join(folder,'performance.json'),JSON.stringify({fps,markers:a.markers,meshes,bones,bindFrames,frames,hands,wristOffsets}))
console.log(frames.length,'samples including loop boundary')
