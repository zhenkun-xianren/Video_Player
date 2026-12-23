const {dir:model}=require('./b-assets.cjs')
const {root}=require('./local.cjs')
const path=require('path'),fs=require('fs'),rig=require('./scarf-b.js')
const charts=['sideLeft','sideRight','templeLeft','templeRight']
const chartFile=k=>path.join(charts.includes(k)?__dirname:model,k+'.png')
function bind({baseOnly=false,verify=false}={}){
 let meta=JSON.parse(fs.readFileSync(path.join(model,'model.json')))
 let lib=JSON.parse(fs.readFileSync(path.join(__dirname,'motions.json')))
 const at=meta.layersOrder.findIndex(([key])=>key==='head')
 for(const key of charts){
   const sha256=require('node:crypto').createHash('sha256').update(fs.readFileSync(chartFile(key))).digest('hex')
   meta.layers[key]={box:[-18,-22.5,36,49.5],sha256}
   meta.layersOrder.splice(at+1,0,[key,key,'鬓发与耳侧'])
 }
 require('./b-tracks.cjs')(meta,lib)
 if(!baseOnly){
   const kit=require('./action-kit.js'),pack=require('./gesture-pack.json')
   if(verify){
     const result=kit.install(rig,meta,lib,pack)
     meta=result.model;lib=result.lib
   }else kit.compile(meta,lib,structuredClone(pack))
 }
 const dir=path.join(root,'Actions','Enabled')
 if(fs.existsSync(dir))for(const file of fs.readdirSync(dir).filter(f=>f.endsWith('.json')).sort()){
   try{
     const pack=JSON.parse(fs.readFileSync(path.join(dir,file),'utf8').replace(/^\uFEFF/,''))
     const result=require('./action-kit.js').install(rig,meta,lib,pack)
     meta=result.model;lib=result.lib
   }catch(e){throw Error(file+' · '+e.message,{cause:e})}
 }
 const ctl=rig.create(meta,lib)
 return {meta,lib,ctl,rig}
}
async function read(){
 const {loadImage}=require('@napi-rs/canvas')
 const result=bind(),imgs={}
 await Promise.all(Object.keys(result.meta.layers).map(async k=>imgs[k]=await loadImage(chartFile(k))))
 rig.linkSleeves(result.meta,imgs)
 return {...result,imgs}
}
module.exports={read,bind,model,root,chartFile}
