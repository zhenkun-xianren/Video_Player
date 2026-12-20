const {root}=require('./local.cjs')
const path=require('node:path'),fs=require('node:fs'),crypto=require('node:crypto')
const dir=path.join(root,'Motions/v7.20')
function take(){
 const file=path.join(dir,'japanese.wav'),meta=path.join(dir,'japanese.json')
 if(!fs.existsSync(file)||!fs.existsSync(meta))throw Error('请先在本地播报环境运行 japanese_demo.py')
 const bytes=fs.readFileSync(file),track=JSON.parse(fs.readFileSync(meta,'utf8'))
 if(crypto.createHash('sha256').update(bytes).digest('hex')!==track.sha256)throw Error('日语音轨与音素表不是同一次生成的，请重新生成')
 const driver=require('./japanese.js').demo(bytes,track)
 if(driver.duration!==require('./motions.json').actions.demo.duration)throw Error('日语音轨时长不符')
 return {file,bytes,track,...driver}
}
module.exports={take}
