// Sample the same pose track used by the browser. Blender never embeds scripts.
const {root,model}=require('./local.cjs'),fs=require('node:fs'),path=require('node:path')
const rig=require('./engine.js'),lib=require('./motions.json')
const meta=JSON.parse(fs.readFileSync(path.join(model,'model.json')))
const skin=require('./skin.js')
const meshes=Object.fromEntries(['legs','head','coat'].map(name=>[name,skin.mesh(meta,name)]))
const bones=[...new Set(Object.values(meshes).flatMap(item=>item.verts.flatMap(v=>v[2].map(w=>w[0]))))]
const ctl=rig.create(meta,lib),a=lib.actions.demo,fps=30
const frames=Array.from({length:a.duration*fps+1},(_,i)=>ctl.decorate(ctl.pose('demo',i/fps),i/fps))
const bindFrames=frames.map(p=>{
 const q=rig.solve(meta,p)
 return Object.fromEntries(bones.map(id=>[id,q[id]]))
})
const folder=path.join(root,'Animation','Daily-v2.3')
fs.mkdirSync(folder,{recursive:true})
// The animated hand remains real geometry in Blender. Absolute shape keys
// consume a compact Float32 cache of unique, wrist-relative poses.
let geometry,previous
const poses=[],sequence=[]
for(const p of frames){
 const values=JSON.stringify([p.fanR,p.palmTurn,p.palmPitch,p.cup,...meta.rightHand.fingers.map(f=>p[f.id+'Bend'])])
 if(values!==previous){
   const {triangles,points,parts,tex}=rig.handModel.build(meta.rightHand,p)
   geometry??={triangles,parts,tex,vertices:points.length}
   poses.push(Buffer.from(new Float32Array(points.flat()).buffer))
   previous=values
 }
 sequence.push(poses.length-1)
}
fs.writeFileSync(path.join(folder,'hand-poses.bin'),Buffer.concat(poses))
const hand={...geometry,sequence,count:poses.length,angle:meta.rightHand.baseAngle}
fs.writeFileSync(path.join(folder,'performance.json'),JSON.stringify({fps,markers:a.markers,meshes,bones,bindFrames,frames,hand}))
console.log('Waving hand',hand.vertices,'vertices',hand.triangles.length,'faces',hand.count,'poses')
console.log(frames.length,'samples including loop boundary')
