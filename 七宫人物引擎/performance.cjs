// Sample the same pose track used by the browser. Blender never embeds scripts.
const {root,model}=require('./local.cjs'),fs=require('node:fs'),path=require('node:path')
const rig=require('./engine.js'),lib=require('./motions.json')
const meta=JSON.parse(fs.readFileSync(path.join(model,'model.json')))
const ctl=rig.create(meta,lib),a=lib.actions.demo,fps=30
const frames=Array.from({length:a.duration*fps+1},(_,i)=>ctl.decorate(ctl.pose('demo',i/fps),i/fps))
const folder=path.join(root,'Animation','Daily-v2')
fs.mkdirSync(folder,{recursive:true})
fs.writeFileSync(path.join(folder,'performance.json'),JSON.stringify({fps,markers:a.markers,frames}))
console.log(frames.length,'samples including loop boundary')
