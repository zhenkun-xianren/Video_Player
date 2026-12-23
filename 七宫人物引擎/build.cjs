const fs=require('fs'),path=require('path'),crypto=require('crypto')
const {root,model}=require('./b-local.cjs')
const version=require('./package.json').version
const out=path.join(root,'Previews',version)
const {meta:metadata,lib}=require('./b-local.cjs').bind({verify:true})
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
const core='window.QG_CURL_MAP='+JSON.stringify(require('./curl-map.json'))+';\n'+['leg-chain.js','footwork.js','posture.js','facial.js','bunches.js','portrait.js','locks.js','speech.js','face-turn.js','skin.js','hand.js','kinematics.js','cloth.js','prosody.js','japanese.js','collision.js','hair-contact.js','sight.js','gaze.js','sustain.js','action-layers.js','transition.js','rhythm.js','coordination.js','reach-plane.js','spatial.js','spine.js','anticipation.js','engine.js','sleeve-contact.js','curl-contact.js','b-hair.js','arm-limits.js','avoidance.js','arm-depth.js','action-kit.js','gesture-pose.js','cape-opening.js','shoulder-girdle.js','scarf-b.js','conversation.js'].map(get).join(';\n')
// Workshop examples do not register any test actions in the live player.
const examplesPack=require('./action-examples.json')
const bundled={...examplesPack,actions:[...require('./face-turn-examples.json').actions,...require('./sight-examples.json').actions,...require('./anticipation-examples.json').actions,...examplesPack.actions]}
const missing=bundled.actions.filter(a=>!Object.hasOwn(lib.actions,a.id))
const demo=missing.length?require('./action-kit.js').install(require('./scarf-b.js'),metadata,lib,{...bundled,actions:missing}):{model:metadata,lib}
const workshop='window.ASSETS='+JSON.stringify({lib:demo.lib,model:demo.model,data}).replace(/</g,'\\u003c')+';'
const examples='window.QG_TEMPLATE='+JSON.stringify(require('./action-template.json')).replace(/</g,'\\u003c')+';'
const mixes='window.QG_MIXES='+JSON.stringify({actions:[...require('./layer-examples.json').actions,...require('./posture-examples.json').actions]}).replace(/</g,'\\u003c')+';'
const targets='window.QG_TARGETS='+JSON.stringify(require('./spatial-examples.json')).replace(/</g,'\\u003c')+';'
const guardExamples='window.QG_LIMITS='+JSON.stringify(require('./arm-limits-examples.json')).replace(/</g,'\\u003c')+';'
const avoidanceExamples='window.QG_AVOID='+JSON.stringify(require('./avoidance-examples.json')).replace(/</g,'\\u003c')+';'
const depthExamples='window.QG_DEPTH='+JSON.stringify(require('./depth-examples.json')).replace(/</g,'\\u003c')+';'
const scripts=[core,baked,examples,mixes,targets,guardExamples,avoidanceExamples,depthExamples,get('scene.js'),get('arm-inspector.js'),get('target-editor.js'),get('action-composer.js'),get('action-panel.js'),get('studio.js')].join(';\n')
const html=get('index.template.html').replace('/*STYLE*/',()=>get('studio.css')+'\n'+get('composer.css')+'\n'+get('target-editor.css')).replace('/*BUNDLE*/',()=>workshop+scripts)
fs.mkdirSync(out,{recursive:true})
// This bundle goes to the desktop chat page. It contains no demo recording.
fs.writeFileSync(path.join(out,'daily-live.js'),[inline.replace('window.ASSETS','window.QG_DAILY'),core,get('daily-live.js')].join(';\n'))
fs.mkdirSync(path.join(root,'Motions/v8.11'),{recursive:true})
fs.writeFileSync(path.join(root,'Motions/v8.11/conversation.wav'),require('./conversation.js').pad(take.bytes))
fs.writeFileSync(path.join(root,'Motions/v8.11/motions.json'),JSON.stringify(lib,null,2)+'\n')
fs.copyFileSync(path.join(__dirname,'daily-rig.json'),path.join(model,'daily-rig.json'))
fs.writeFileSync(path.join(out,'七宫动作工坊.html'),html)
if(!process.env.QG_STAGE)fs.writeFileSync(path.join(root,'七宫动作工坊.html'),html)
console.log(path.join(out,'七宫动作工坊.html'))
