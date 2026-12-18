const {dir:model}=require('./b-assets.cjs')
const {root}=require('./local.cjs')
const path=require('path'),fs=require('fs'),rig=require('./scarf-b.js')
function bind(){
 const meta=JSON.parse(fs.readFileSync(path.join(model,'model.json')))
 const lib=JSON.parse(fs.readFileSync(path.join(__dirname,'motions.json')))
 require('./b-tracks.cjs')(meta,lib)
 const ctl=rig.create(meta,lib)
 return {meta,lib,ctl,rig}
}
async function read(){
 const {loadImage}=require('@napi-rs/canvas')
 const result=bind(),imgs={}
 await Promise.all(Object.keys(result.meta.layers).map(async k=>imgs[k]=await loadImage(path.join(model,k+'.png'))))
 return {...result,imgs}
}
module.exports={read,bind,model,root}
