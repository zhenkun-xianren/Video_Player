const fs=require('fs'),path=require('path'),crypto=require('crypto')
const {root,model}=require('./b-local.cjs')
const version=require('./package.json').version
const out=path.join(root,'Previews',version)
const lib=require('./motions.json')
const metadata=JSON.parse(fs.readFileSync(path.join(model,'model.json')))
require('./b-tracks.cjs')(metadata,lib)
require('./engine.js').validate(metadata,lib)
const get=k=>fs.readFileSync(path.join(__dirname,k),'utf8')
const data={}
for(const [name,info] of Object.entries(metadata.layers)){
  const bytes=fs.readFileSync(path.join(model,name+'.png'))
  if(crypto.createHash('sha256').update(bytes).digest('hex')!==info.sha256)throw Error('Layer mismatch '+name)
  data[name]='data:image/png;base64,'+bytes.toString('base64')
}
const inline='window.ASSETS='+JSON.stringify({lib,model:metadata,data}).replace(/</g,'\\u003c')+';\n'
const take=require('./take.cjs').take()
const baked='window.QG_TAKE='+JSON.stringify({track:take.track,wav:take.bytes.toString('base64')}).replace(/</g,'\\u003c')+';\n'
const core=['footwork.js','posture.js','facial.js','bunches.js','portrait.js','locks.js','speech.js','skin.js','hand.js','kinematics.js','cloth.js','prosody.js','japanese.js','collision.js','hair-contact.js','gaze.js','sustain.js','engine.js','sleeve-contact.js','b-hair.js','scarf-b.js','conversation.js'].map(get).join(';\n')
const scripts=[core,baked,get('scene.js'),get('studio.js')].join(';\n')
const html=get('index.template.html').replace('/*STYLE*/',()=>get('studio.css')).replace('/*BUNDLE*/',()=>inline+scripts)
fs.mkdirSync(out,{recursive:true})
// This bundle goes to the desktop chat page. It contains no demo recording.
fs.writeFileSync(path.join(out,'daily-live.js'),[inline.replace('window.ASSETS','window.QG_DAILY'),core,get('daily-live.js')].join(';\n'))
fs.mkdirSync(path.join(root,'Motions/v7.9'),{recursive:true})
fs.writeFileSync(path.join(root,'Motions/v7.9/conversation.wav'),require('./conversation.js').pad(take.bytes))
fs.writeFileSync(path.join(root,'Motions/v7.9/motions.json'),JSON.stringify(lib,null,2)+'\n')
fs.copyFileSync(path.join(__dirname,'daily-rig.json'),path.join(model,'daily-rig.json'))
fs.writeFileSync(path.join(out,'七宫动作工坊.html'),html)
if(!process.env.QG_STAGE)fs.writeFileSync(path.join(root,'七宫动作工坊.html'),html)
console.log(path.join(out,'七宫动作工坊.html'))
