const fs=require('fs'),path=require('path'),crypto=require('crypto')
const {root,model}=require('./local.cjs')
const version=require('./package.json').version
const out=path.join(root,'Previews',version)
const lib=require('./motions.json')
const metadata=JSON.parse(fs.readFileSync(path.join(model,'model.json')))
require('./engine.js').validate(metadata,lib)
const get=k=>fs.readFileSync(path.join(__dirname,k),'utf8')
const data={}
for(const [name,info] of Object.entries(metadata.layers)){
  const bytes=fs.readFileSync(path.join(model,name+'.png'))
  if(crypto.createHash('sha256').update(bytes).digest('hex')!==info.sha256)throw Error('Layer mismatch '+name)
  data[name]='data:image/png;base64,'+bytes.toString('base64')
}
const inline='window.ASSETS='+JSON.stringify({lib,model:metadata,data}).replace(/</g,'\\u003c')+';\n'
const scripts=['bunches.js','portrait.js','locks.js','speech.js','skin.js','hand.js','kinematics.js','cloth.js','collision.js','hair-contact.js','gaze.js','engine.js','scene.js','studio.js'].map(get).join(';\n')
const html=get('index.template.html').replace('/*STYLE*/',()=>get('studio.css')).replace('/*BUNDLE*/',()=>inline+scripts)
fs.mkdirSync(out,{recursive:true})
fs.mkdirSync(path.join(root,'Motions/v5.10'),{recursive:true})
fs.copyFileSync(path.join(__dirname,'motions.json'),path.join(root,'Motions/v5.10/motions.json'))
fs.copyFileSync(path.join(__dirname,'daily-rig.json'),path.join(model,'daily-rig.json'))
fs.writeFileSync(path.join(out,'七宫动作工坊.html'),html)
if(!process.env.QG_STAGE)fs.writeFileSync(path.join(root,'七宫动作工坊.html'),html)
console.log(path.join(out,'七宫动作工坊.html'))
