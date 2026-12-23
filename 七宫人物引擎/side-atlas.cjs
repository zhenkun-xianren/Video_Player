// Pack two small UV charts from the side sheet. Runtime builds
// use the checked-in charts, so they never need the source-art directory.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const {loadImage,createCanvas,Path2D}=require('@napi-rs/canvas')
const {root}=require('./local.cjs')
const directory=path.join(root,'Art','Daily-B-turn-0812')
const charts={
 // Source pixels. Local origin is the visible ear canal, not the head pivot.
 templeLeft:[214,354,'M103 209 H322 V493 H103 Z'],
 templeRight:[1172,372,'M1070 218 H1280 V497 H1070 Z'],
 sideLeft:[1130,592,'M1038 505 Q1136 427 1198 438 Q1162 509 1217 621 L1245 720 L1025 765 Z'],
 sideRight:[661,586,'M567 754 Q614 673 580 525 L641 411 L775 435 L775 785 Z']
}
async function compile(){
 const src=process.argv[2]||path.join(directory,'左右侧面原画.png')
 const bytes=fs.readFileSync(src)
 const digest=crypto.createHash('sha256').update(bytes).digest('hex')
 if(digest!=='bf912abfb9afb78b3a8bfad7024f852b7296dce202466dfec33477f1693cd58f')throw Error('侧面原画版本不符')
 const image=await loadImage(src)
 for(const [name,[x,y,outline]]of Object.entries(charts)){
   const atlas=createCanvas(256,352),g=atlas.getContext('2d')
   g.imageSmoothingQuality='high'
   g.translate(128-x,160-y)
   g.save();g.clip(new Path2D(outline))
   g.drawImage(image,0,0);g.restore()
   // Feather only the outer perimeter in hair. The cartilage and locks
   // retain their painted outlines. Both renderers reuse the same chart.
   g.globalCompositeOperation='destination-in'
   g.translate(x,y);g.scale(1,1.47)
   const edge=g.createRadialGradient(0,0,name.startsWith('temple')?30:43,0,0,name.startsWith('temple')?75:99)
   edge.addColorStop(0,'#fff');edge.addColorStop(1,'rgba(255,255,255,0)')
   g.fillStyle=edge;g.fillRect(-140,-160,280,320)
   const tile=createCanvas(64,88),r=tile.getContext('2d')
   r.imageSmoothingQuality='high'
   const half=createCanvas(128,176)
   half.getContext('2d').drawImage(atlas,0,0,128,176)
   r.drawImage(half,0,0,64,88)
   fs.writeFileSync(path.join(__dirname,name+'.png'),tile.toBuffer('image/png'))
 }
}
compile().catch(e=>{console.error(e);process.exitCode=1})
