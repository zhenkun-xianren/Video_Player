// Paired controllers replay the same sequence of mid-gesture requests.
const {createCanvas,GlobalFonts}=require('@napi-rs/canvas'),{spawn}=require('node:child_process')
const {once}=require('node:events'),fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path')
const {read,root}=require('./b-local.cjs'),version=require('./package.json').version
const overlay=require('./shoulder-girdle.js').overlay
async function run(){
 const src=path.resolve(process.argv[2]||path.join(root,'Work',version,'source-084'))
 const prev=require(path.join(src,'b-local.cjs')),out=process.env.QG_PREVIEW||path.join(root,'Previews',version)
 assert.equal(require(path.join(src,'package.json')).version,'0.8.4')
 const models=await Promise.all([prev.read(),read()])
 assert.deepEqual(models[0].lib.actions,models[1].lib.actions)
 assert.deepEqual(models[0].meta.layers,models[1].meta.layers)
 const players=models.map(m=>m.ctl.player('idle'))
 const font='C:/Windows/Fonts/msyh.ttc'
 if(fs.existsSync(font))GlobalFonts.registerFromPath(font,'StudioText')
 const stage=createCanvas(1536,664),g=stage.getContext('2d')
 function text(value,x,y,size,color='#50293f',align='left'){
   g.textAlign=align;g.font='bold '+size+'px StudioText';g.fillStyle=color
   g.fillText(value,x,y)
 }
 fs.mkdirSync(out,{recursive:true})
 const file=path.join(out,'锁骨与肩胛_连续动作对照.mp4')
 const ff=spawn(process.env.FFMPEG||'ffmpeg',['-loglevel','error','-y','-f','rawvideo','-s','1536x664','-pix_fmt','rgba','-r','30','-i','-','-an','-c:v','libx264','-crf','15','-threads','2','-pix_fmt','yuv420p','-preset','veryfast','-movflags','+faststart',file],{windowsHide:true,stdio:['pipe','ignore','inherit']})
 const done=once(ff,'close'),count=336
 const sequence=[[0,'wave','挥手'],[81,'listen','侧耳倾听'],[154,'bashful','双肩内收'],[222,'both','双臂展开'],[296,'idle','自然回位']]
 let peak=0
 try{
   for(let i=0;i<count;i++){
     const [start,id,title]=sequence.findLast(([n])=>n<=i)
     g.fillStyle='#fffaf7';g.fillRect(0,0,1536,664)
     text('锁骨与肩胛联动',24,46,28)
     text(title,768,44,24,'#973855','center')
     text((i/30).toFixed(2)+' s    /    11.20 s',1510,43,20,'#836075','right')
     let baseline,frame
     for(const [j,{ctl,rig,meta,imgs}] of models.entries()){
       const pl=players[j]
       if(i)pl.advance(1/30)
       if(i===start)pl.play(id)
       const pose=ctl.decorate(pl.sample(),pl.elapsed,{wind:1,breeze:.5,air:i/30})
       const x=24+502*j
       g.save();g.beginPath();g.rect(x,68,484,484);g.clip()
       g.translate(x,68);g.scale(484/364,484/364);g.translate(-58,-20)
       g.drawImage(imgs.dawn,0,0,480,720)
       const q=rig.draw(g,meta,imgs,pose)
       const targets=[q.head,q.torso,...q.points.slice(3),...q.left.slice(1),q.hand,q.handL].flat()
       if(!j)baseline=targets
       else{
         frame=q
         peak=Math.max(peak,...targets.map((x,k)=>Math.abs(x-baseline[k])))
       }
       g.restore()
     }
     g.drawImage(stage,526,68,484,484,1028,68,484,484)
     g.save();g.beginPath();g.rect(1028,68,484,484);g.clip();g.translate(1028,68);g.scale(484/364,484/364);g.translate(-58,-20)
     g.lineJoin='round';g.lineCap='round'
     for(const pts of [frame.points.slice(2,5),frame.left.slice(0,3)]){
       g.beginPath();for(const pt of pts)g.lineTo(...pt)
       g.lineWidth=4;g.strokeStyle='#4a193ad9';g.stroke()
       g.lineWidth=2;g.strokeStyle='#b1ffe2';g.stroke()
     }
     overlay(g,frame);g.restore()
     text('V0.8.4   原动作',24,594,23,'#76596c')
     text('V'+version+'   肩部联动',526,594,23,'#9a2a53')
     text('金线为锁骨，蓝色三角为肩胛骨',1028,594,21)
     const info=['R','L'].map(side=>{
       const d=frame.girdle[side]
       return (side==='R'?'右肩':'左肩')+'    锁骨抬升 '+d.elevation.toFixed(1)+'°    肩胛转动 '+d.rotation.toFixed(1)+'°'
     })
     text('两版共用同一段动作，按人物自身左右标注',24,630,17,'#76596c')
     text(info[0],526,630,18,'#76596c')
     text(info[1],1028,630,18,'#76596c')
     g.fillStyle='#efdde1';g.fillRect(24,646,1488,4)
     g.fillStyle='#a62f56';g.fillRect(24,646,1488*(i+1)/count,4)
     if([48,123,201,269].includes(i))fs.writeFileSync(path.join(out,'肩部联动_'+title+'.png'),stage.toBuffer('image/png'))
     if(!ff.stdin.write(stage.data()))await once(ff.stdin,'drain')
   }
 }finally{ff.stdin.end()}
 assert.equal((await done)[0],0)
 console.log({count,peak})
 assert(peak<1e-5,'elbow, head or hand drift')
}
run().catch(e=>{console.error(e);process.exitCode=1})
