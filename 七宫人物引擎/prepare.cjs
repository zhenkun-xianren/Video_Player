// Compile the supplied program 5 atlas into independently addressable cutouts.
// No authored replacement face or hand. All paths use the rig's local coordinates.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const {createCanvas,Path2D,loadImage}=require('@napi-rs/canvas')
const rig=require('./daily-rig.json')
const root=process.env.QG_STUDIO||'D:/QigongStudio'
const source=path.join(root,'Originals',rig.source)
const target=path.join(root,'Models/Daily-v4.1')
const hash=b=>crypto.createHash('sha256').update(b).digest('hex')
const write=(name,data)=>fs.writeFileSync(path.join(target,name),data)
const read=name=>fs.readFileSync(path.join(source,name))
async function main(){
 fs.mkdirSync(target,{recursive:true})
 const files=JSON.parse(read('manifest.json'))
 for(const {file,sha256} of files)if(hash(read(file))!==sha256)throw Error('Changed original '+file)
 const names=['speak','speak-point','speak-both','speak-chest','nod']
 const input=await Promise.all(names.map(n=>loadImage(read('motion/action-'+n+'.png'))))
 const atlas=new Map([[90,input[0]],[210,input[1]],[240,input[2]],[270,input[3]],[120,input[4]]])
 const c=createCanvas(320,480),g=c.getContext('2d')
 let signature=''
 for(const a of input.slice(0,4)){
   g.clearRect(0,0,320,480);g.drawImage(a,0,0)
   const current=hash(c.data())
   if(current!=='78a1046f5cefef4239c81a6e8ccc1b692c2e206cca442b14a74337898ef9495e')throw Error('Unexpected idle pose')
   signature=current
 }
 write('reference.png',c.toBuffer('image/png'))
 const layers={},K=1.5,m=rig.masks
 // Crop only the transparent margins. Preserve each pivot in the original space.
 function layer(name,box,paint){
   const [x,y,w,h]=box,io=createCanvas(w*K,h*K),p=io.getContext('2d')
   p.scale(K,K);p.translate(-x,-y)
   p.imageSmoothingQuality='high'
   function draw(id,shape,dx=0,dy=0){
     p.save()
     if(shape)p.clip(new Path2D(shape))
     if(id===null)p.clearRect(0,0,480,720)
     else{
       const start=id<120?90:Math.floor(id/30)*30
       const f=id-start
       p.drawImage(atlas.get(start),f%6*320,Math.floor(f/6)*480,320,480,dx,dy,480,720)
     }
     p.restore()
   }
   paint(draw,p)
   const buf=io.toBuffer('image/png')
   write(name+'.png',buf)
   layers[name]={box,sha256:hash(buf)}
 }
 layer('head',[60,12,360,248],draw=>{draw(90,m.head);draw(90,m.curl,-23,0)})
 layer('blink',[204,90,72,46],draw=>{draw(285,m.closeR,0,-23);draw(285,m.closeL,0,-26)})
 for(const [k,id,x,y] of [[1,230,2,-11],[2,212,4,-6],[3,216,4,-8]]){
   layer('mouth'+k,[228,120,36,30],draw=>draw(id,m.mouth,x,y))
 }
 layer('legs',[160,436,166,280],draw=>draw(90,m.legs))
 layer('coat',[42,140,386,430],(draw,p)=>{
   // Apply the outer mask once. Clearing through the same antialiased
   // clip twice leaves a thin copy of the source arm along its edge.
   p.save();p.clip(new Path2D(m.collar));draw(90);p.restore()
   draw(null,m.clearR)
   // Cell 123 reveals the original ribbon and embroidery behind her lifted arm.
   draw(null,m.shoulderLeftEdge)
   draw(123,m.revealL,-1,-3);draw(null,m.capEdge)
   draw(90,m.lineL,-22,5);draw(90,m.lineL2,-40,5)
 })
 for(const [k,box] of Object.entries({upperR:[134,230,90,100],capeR:[136,190,102,88]}))layer(k,box,draw=>draw(90,m[k]))
 // Match the width of the bloused sleeves in their local axes while
 // retaining the painted folds and a fixed centerline through each cuff.
 layer('foreR',[114,268,80,76],(draw,p)=>{
   const slope=Math.atan2(24,-33)
   p.save();p.translate(163,296);p.rotate(slope);p.scale(1,.91)
   p.rotate(-slope);p.translate(-163,-296)
   draw(90,m.foreR);p.restore()
   // Keep the frill and remove the original exposed wrist from the sleeve.
   p.translate(...rig.joints.wristR);p.rotate(rig.hand.wristR.axis*Math.PI/180)
   p.clip(new Path2D(rig.hand.wristR.opening));p.clearRect(-40,-40,80,80)
 })
 layer('capeL',[284,180,86,96],draw=>draw(123,m.capeL,-1,-3))
 layer('upperL',[290,212,48,72],(draw,p)=>{
   p.save();p.clip(new Path2D(m.upperL));p.translate(318,250);p.scale(1.11,1.7);p.translate(-321,-243);draw(90);p.restore()
 })
 layer('foreL',[292,192,60,94],(draw,p)=>{p.translate(319,0);p.scale(1.18,1);p.translate(-319,0);draw(90,m.foreL);draw(90,m.elbowL,-4,16);draw(90,m.cuffL,0,-12)})
 // This original paint is sampled via UVs by the hand rig, never drawn as a sprite.
 const original=await loadImage(path.join(source,rig.hand.source))
 const [ox,oy,ow,oh]=rig.hand.patch
 if(original.width!==971||original.height!==1619)throw Error('Unexpected hand artwork dimensions')
 const [bx,by,bw,bh]=rig.hand.backPatch
 const patch=createCanvas(ow+bw,oh),paintCtx=patch.getContext('2d')
 paintCtx.drawImage(original,ox,oy,ow,oh,0,0,ow,oh)
 paintCtx.drawImage(original,bx,by,bw,bh,ow,0,bw,bh)
 const paint=patch.toBuffer('image/png')
 write('handPaint.png',paint)
 layers.handPaint={usage:'texture',sha256:hash(paint)}
 const scenery=await loadImage(path.join(source,'art/views.png'))
 for(const [k,i] of [['dawn',0],['night',3],['room',7]]){
   const scene=createCanvas(360,540)
   scene.getContext('2d').drawImage(scenery,(i%4)*362+1,Math.floor(i/4)*543+1,360,540,0,0,360,540)
   const buf=scene.toBuffer('image/png');write(k+'.png',buf)
   layers[k]={box:[0,0,480,720],sha256:hash(buf)}
 }
 const meta={id:rig.id,revision:rig.revision,source:rig.source,reference:signature,space:rig.space,joints:rig.joints,hand:rig.hand,arms:rig.arms,balance:rig.balance,contact:rig.contact,limits:rig.limits,layersOrder:rig.layersOrder,layers}
 write('model.json',JSON.stringify(meta,null,2)+'\n')
 console.log('Verified',files.length,'files and 4 matching rest cells. Baked',Object.keys(layers).length,'assets')
}
main().catch(e=>{console.error(e);process.exitCode=1})
