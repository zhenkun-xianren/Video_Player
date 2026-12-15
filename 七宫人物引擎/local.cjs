const {loadImage,createCanvas}=require('@napi-rs/canvas'),path=require('path'),fs=require('fs')
const root=process.env.QG_STUDIO||'D:/QigongStudio',model=path.join(root,'Models/Daily-v2.3')
async function read(){
 const meta=JSON.parse(fs.readFileSync(path.join(model,'model.json')))
 const imgs={}
 await Promise.all(Object.keys(meta.layers).map(async k=>imgs[k]=await loadImage(path.join(model,k+'.png'))))
 const lib=require('./motions.json'),rig=require('./engine.js')
 const ctl=rig.create(meta,lib)
 return {rig,meta,imgs,ctl,lib}
}
module.exports={read,root,model}
