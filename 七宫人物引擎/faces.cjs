// Render on the engine's own layers. Remove head translation and tilt
// for the expression test. Keep the full pose in the elbow comparison.
const fs=require('node:fs'),path=require('node:path')
const {createCanvas,GlobalFonts}=require('@napi-rs/canvas')
const {root}=require('./local.cjs')
const output=path.join(root,'Previews',require('./package.json').version)
const font='C:/Windows/Fonts/msyh.ttc'
if(fs.existsSync(font))GlobalFonts.registerFromPath(font,'StudioText')
async function source(folder){
 const get=file=>require(path.join(folder,file))
 const {meta,rig,ctl,imgs,lib}=await get('local.cjs').read()
 const take=get('take.cjs').take()
 const replay=get('conversation.js').rehearsal(ctl,meta,lib,take)
 const skin=get('skin.js'),scene=get('scene.js')(rig,meta,imgs)
 const sample=t=>{
   const s=replay.sample(t)
   return ctl.decorate(s.raw,s.elapsed,{articulation:s.voice,delivery:s.delivery,deliveryGain:s.gain})
 }
 return {rig,meta,imgs,skin,sample,scene,hash:take.track.sha256}
}
function label(g,title,x,y,size=22,colour='#70354d'){
 g.font='bold '+size+'px StudioText';g.textAlign='center'
 g.fillStyle=colour;g.fillText(title,x,y)
}
function aligned(g,m,t,x,y,w,h){
 const p=m.sample(t),q=m.rig.solve(m.meta,p)
 const [a,b,c,d,u,v]=q.head
 g.save();g.beginPath();g.rect(x,y,w,h);g.clip()
 g.translate(x+w/2,y+h/2);g.scale(w/103,w/103);g.translate(-241,-115)
 g.transform(a,c,b,d,-a*u-b*v,-c*u-d*v)
 for(const key of ['head','blink','mouth1']){
   if(!m.skin.visible(key,p))continue
   const image=key==='mouth1'?m.skin.mouthFrame(m.imgs,p):m.imgs[key]
   m.skin.draw(g,m.meta,image,key,q)
 }
 g.restore()
}
function draw(models){
 fs.mkdirSync(output,{recursive:true})
 const cases=[['倾听',3.3],['思考',5.54],['问候',10.65]]
 const sheet=createCanvas(1170,56+models.length*288),g=sheet.getContext('2d')
 g.fillStyle='#fff8f3';g.fillRect(0,0,sheet.width,sheet.height)
 g.imageSmoothingQuality='high'
 for(const [j,[text,t]]of cases.entries()){
   const x=116+j*352
   label(g,text,x+173,36)
   for(const [i,m]of models.entries()){
     const y=56+i*288
     if(!j)label(g,m.version,57,y+145,19,i?'#9c3055':'#655262')
     aligned(g,m,t,x,y,346,282)
   }
 }
 fs.writeFileSync(path.join(output,models.length===1?'三种表情.png':'面部表情对齐.png'),sheet.toBuffer('image/png'))
 if(models.length===1)return
 const board=createCanvas(1158,658),c=board.getContext('2d')
 c.fillStyle='#fff8f3';c.fillRect(0,0,1158,658)
 c.imageSmoothingQuality='high'
 for(const [i,m]of models.entries()){
   const x=i*582
   label(c,m.version+(i?'    新版':'    原版'),x+288,39)
   c.save();c.beginPath();c.rect(x,62,576,596);c.clip()
   c.translate(x,62);c.scale(2.88,2.88);c.translate(-163,-79)
   m.scene(c,m.sample(5.54),{backdrop:'dawn'})
   c.restore()
 }
 fs.writeFileSync(path.join(output,'思考手肘对照.png'),board.toBuffer('image/png'))
}
async function main(){
 const old=process.argv[2]?path.resolve(process.argv[2]):null
 const [current,before]=await Promise.all([source(__dirname),old&&source(old)])
 current.version='V'+require('./package.json').version
 draw([current])
 if(before){
   before.version='V'+require(path.join(old,'package.json')).version
   if(before.hash!==current.hash)throw Error('Japanese takes do not match')
   draw([before,current])
 }
}
main().catch(e=>{console.error(e);process.exitCode=1})
