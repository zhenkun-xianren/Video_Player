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
const folder=path.join(root,'Animation','Daily-v2.1')
fs.mkdirSync(folder,{recursive:true})
fs.writeFileSync(path.join(folder,'performance.json'),JSON.stringify({fps,markers:a.markers,meshes,bones,bindFrames,frames}))
console.log(frames.length,'samples including loop boundary')
