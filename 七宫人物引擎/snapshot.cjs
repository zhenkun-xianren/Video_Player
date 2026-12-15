// Import the local program 5 reference once. Keep original media out of Git.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const root=process.env.QG_STUDIO||'D:/QigongStudio'
const source=path.resolve(process.argv[2]||path.join(__dirname,'..','七宫陪伴桌面版'))
const out=path.join(root,'Originals',require('./daily-rig.json').source)
const inputs=new Map()
for(const [dir,extensions] of [['motion',['.png','.js']],['art',['.png','.txt']]]){
  const at=path.join(source,dir)
  for(const entry of fs.readdirSync(at,{withFileTypes:true})){
    if(entry.isFile()&&extensions.includes(path.extname(entry.name).toLowerCase()))
      inputs.set(dir+'/'+entry.name,path.join(at,entry.name))
  }
}
const index=process.argv[3]||path.join(source,'..','outputs','程序5_七宫对话_20261213','SD','QIGONG','INDEX.BIN')
if(process.argv[3]||fs.existsSync(index)){
  if(!fs.statSync(index).isFile())throw Error('Invalid INDEX.BIN')
  inputs.set('INDEX.BIN',index)
}
for(const rel of ['art/views.png','art/original.png',...['nod','speak','speak-point','speak-both','speak-chest'].map(k=>'motion/action-'+k+'.png')]){
  if(!inputs.has(rel))throw Error('Missing reference file '+rel)
}
const hash=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex')
fs.mkdirSync(path.dirname(out),{recursive:true})
fs.mkdirSync(out) // EEXIST protects the original snapshot.
for(const folder of ['motion','art'])fs.mkdirSync(path.join(out,folder))
const manifest=[]
for(const [file,input] of inputs){
  const target=path.join(out,file)
  fs.copyFileSync(input,target,fs.constants.COPYFILE_EXCL)
  const sha256=hash(target)
  if(sha256!==hash(input))throw Error('Copy differs from source '+file)
  manifest.push({file,sha256,bytes:fs.statSync(target).size})
}
fs.writeFileSync(path.join(out,'manifest.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx'})
console.log('Archived and verified',manifest.length,'files in',out)
