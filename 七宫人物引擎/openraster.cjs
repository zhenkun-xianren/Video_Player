// OpenRaster interchange. The envelope stores lossless PNGs at their measured
// positions. A reference and eyelid / lip alternatives remain hidden by default.
const fs=require('fs'),path=require('path'),{crc32}=require('zlib')
const {createCanvas}=require('@napi-rs/canvas'),{read,model,root}=require('./b-local.cjs')
function archive(entries){
 const local=[],central=[]
 let offset=0
 for(const [id,value]of entries){
   const name=Buffer.from(id),body=Buffer.from(value)
   const h=Buffer.alloc(30),c=Buffer.alloc(46)
   h.writeUInt32LE(0x04034b50);h.writeUInt16LE(20,4);h.writeUInt16LE(0x800,6)
   h.writeUInt16LE(0x5d8f,12)
   h.writeUInt32LE(crc32(body),14);h.writeUInt32LE(body.length,18)
   h.writeUInt32LE(body.length,22);h.writeUInt16LE(name.length,26)
   c.writeUInt32LE(0x02014b50);c.writeUInt16LE(20,4)
   h.copy(c,6,4);c.writeUInt32LE(offset,42)
   local.push(h,name,body);central.push(c,name)
   offset+=h.length+name.length+body.length
 }
 const end=Buffer.alloc(22)
 end.writeUInt32LE(0x06054b50)
 end.writeUInt16LE(entries.length,8);end.writeUInt16LE(entries.length,10)
 end.writeUInt32LE(central.reduce((n,b)=>n+b.length,0),12);end.writeUInt32LE(offset,16)
 return Buffer.concat([...local,...central,end])
}
async function main(){
 const source=await read(),{rig,ctl}=source
 const {model:meta,images:imgs}=require('./cape-opening.js').prepare(source.meta,source.imgs)
 const entries=[['mimetype','image/openraster']]
 const full=createCanvas(720,1080),p=full.getContext('2d')
 p.scale(1.5,1.5);p.imageSmoothingQuality='high'
 rig.draw(p,source.meta,source.imgs,ctl.pose('idle',0))
 const thumb=createCanvas(160,240);thumb.getContext('2d').drawImage(full,0,0,160,240)
 // A single rendered rest pose is included in the drawing file only.
 const refs={}
 const skin=require('./skin.js')
 const names=meta.layersOrder.map(([k,link,title,hide])=>[k,k==='capeLining'?'披肩 · 袖口里衬':title,hide]).reverse()
 const idle=ctl.pose('idle',0)
 const q=rig.solve(meta,idle)
 // B uses independent UV scales for the face, costume and hands. Bake
 // their registered rest positions to the same canvas before exporting.
 function registered(k,paint){
   const layer=createCanvas(720,1080),g=layer.getContext('2d')
   g.scale(1.5,1.5);g.imageSmoothingQuality='high'
   paint(g)
   refs[k]={box:[0,0],buf:layer.toBuffer('image/png')}
 }
 for(const [side,label]of [['R','右'],['L','左']]){
   const k='hand'+side+'Rest'
   registered(k,g=>rig.handModel.draw(g,meta,idle,q,imgs.handPaint,3,side))
   names.unshift([k,label+'手 · 待机姿势',false])
 }
 for(const [k,link,title,hidden]of meta.layersOrder){
   registered(k,g=>{
     if(!hidden&&skin.has(k))skin.draw(g,meta,imgs[k],k,q)
     else{
       g.transform(...q[link])
       g.drawImage(imgs[k],...meta.layers[k].box)
     }
   })
 }
 let xml='<?xml version="1.0" encoding="UTF-8"?>\n<image w="720" h="1080" name="七宫 · B 轻扶围巾" version="0.0.3" xres="96" yres="96"><stack>\n'
 for(const [k,name,hide] of names){
    const [x,y]=refs[k]?.box??meta.layers[k].box
    const file='data/'+k+'.png'
    entries.push([file,refs[k]?.buf??fs.readFileSync(path.join(model,k+'.png'))])
    xml+='<layer name="'+name+' · '+k+'" opacity="1.0" visibility="'+(hide?'hidden':'visible')+'" composite-op="svg:src-over" x="'+x*1.5+'" y="'+y*1.5+'" src="'+file+'"/>\n'
 }
 xml+='</stack></image>'
 entries.push(['stack.xml',xml],['mergedimage.png',full.toBuffer('image/png')],['Thumbnails/thumbnail.png',thumb.toBuffer('image/png')])
 const dest=path.join(root,'Art','Daily-B-v4')
 fs.mkdirSync(dest,{recursive:true})
 const out=path.join(dest,'七宫_B轻扶围巾_分层源稿.ora')
 if(fs.existsSync(out))throw Error('Source exists. Save a new revision before exporting.')
 fs.writeFileSync(out,archive(entries))
 console.log(out,names.length,'layers')
}
main().catch(e=>{console.error(e);process.exitCode=1})
