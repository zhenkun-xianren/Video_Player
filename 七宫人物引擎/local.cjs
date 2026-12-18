const {loadImage,createCanvas}=require('@napi-rs/canvas'),path=require('path'),fs=require('fs')
const root=process.env.QG_STUDIO||'D:/QigongStudio',model=path.join(root,'Models/Daily-v4.5')
async function read(){
 const meta=JSON.parse(fs.readFileSync(path.join(model,'model.json')))
 const imgs={}
 await Promise.all(Object.keys(meta.layers).map(async k=>imgs[k]=await loadImage(path.join(model,k+'.png'))))
 const lib=require('./motions.json'),rig=require('./engine.js')
 const ctl=rig.create(meta,lib)
 return {rig,meta,imgs,ctl,lib}
}
// Interior angle of the visible arm, including cuff and shoulder offsets.
function elbowAngle(q){
 const [s,e,w]=q.points.slice(2)
 const a=s[0]-e[0],b=s[1]-e[1],c=w[0]-e[0],d=w[1]-e[1]
 return Math.atan2(Math.abs(a*d-b*c),a*c+b*d)*180/Math.PI
}
module.exports={read,root,model,elbowAngle}
