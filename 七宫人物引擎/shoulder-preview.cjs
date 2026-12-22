// Paired controllers replay the same sequence of mid-gesture requests.
const {createCanvas,GlobalFonts}=require('@napi-rs/canvas'),{spawn}=require('node:child_process')
const {once}=require('node:events'),fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path')
const {read,root}=require('./b-local.cjs'),version=require('./package.json').version
const spine=require('./spine.js')
const overlay=require('./shoulder-girdle.js').overlay
async function run(){
 const src=path.resolve(process.argv[2]||path.join(root,'Work','0.8.6','source-085'))
 const prev=require(path.join(src,'b-local.cjs')),out=process.env.QG_PREVIEW||path.join(root,'Previews',version)
 assert.equal(require(path.join(src,'package.json')).version,'0.8.5')
 const models=await Promise.all([prev.read(),read()])
 assert.deepEqual(models[0].lib.actions,models[1].lib.actions)
 assert.deepEqual(models[0].meta.layers,models[1].meta.layers)
 const players=models.map(m=>m.ctl.player('idle'))
 const font='C:/Windows/Fonts/msyh.ttc'
 if(fs.existsSync(font))GlobalFonts.registerFromPath(font,'StudioText')
 const stage=createCanvas(1536,736),g=stage.getContext('2d')
 function text(value,x,y,size,color='#50293f',align='left'){
   g.textAlign=align;g.font='bold '+size+'px StudioText';g.fillStyle=color
   g.fillText(value,x,y)
 }
 fs.mkdirSync(out,{recursive:true})
 const file=path.join(out,'肩胸腰胯_连续动作对照.mp4')
 const ff=spawn(process.env.FFMPEG||'ffmpeg',['-loglevel','error','-y','-f','rawvideo','-s','1536x736','-pix_fmt','rgba','-r','30','-i','-','-an','-c:v','libx264','-crf','15','-threads','2','-pix_fmt','yuv420p','-preset','veryfast','-movflags','+faststart',file],{windowsHide:true,stdio:['pipe','ignore','inherit']})
 const done=once(ff,'close'),count=336
 const sequence=[[0,'wave','挥手'],[81,'listen','侧耳倾听'],[154,'bashful','双肩内收'],[222,'both','双臂展开'],[296,'idle','自然回位']]
 let soleDrift=0,peak=0,neck=0
 try{
   for(let i=0;i<count;i++){
     const [start,id,title]=sequence.findLast(([n])=>n<=i)
     g.fillStyle='#fffaf7';g.fillRect(0,0,1536,736)
     text('肩膀、胸椎与腰胯联动',24,46,28)
     text(title,768,44,24,'#973855','center')
     text((i/30).toFixed(2)+' s    /    11.20 s',1510,43,20,'#836075','right')
     let baseline,frame,stride
     for(const [j,{ctl,rig,meta,imgs}] of models.entries()){
       const pl=players[j]
       if(i)pl.advance(1/30)
       if(i===start)pl.play(id)
       const pose=ctl.decorate(pl.sample(),pl.elapsed,{wind:1,breeze:.5,air:i/30})
       // Match feet in this isolated upper-body comparison. The foot
       // preview below the workshop uses each release's own step clock.
       if(j===0)stride=pose.stride
       else pose.stride=stride
       const x=24+502*j
       g.save();g.beginPath();g.rect(x,68,484,556);g.clip()
       g.translate(x,68);g.scale(484/401,484/401);g.translate(-39.5,-4)
       g.drawImage(imgs.dawn,0,0,480,720)
       const q=rig.draw(g,meta,imgs,pose)
       const targets={soles:[...q.shoeR,...q.shoeL],hip:rig.xy(q.pelvis,meta.joints.hip),neck:q.points[1]}
       if(!j)baseline=targets
       else{
         frame=q
         soleDrift=Math.max(soleDrift,...targets.soles.map((x,k)=>Math.abs(x-baseline.soles[k])))
         const dist=name=>Math.hypot(...targets[name].map((x,k)=>x-baseline[name][k]))
         peak=Math.max(peak,dist('hip'));neck=Math.max(neck,dist('neck'))
       }
       g.restore()
     }
     g.drawImage(stage,526,68,484,556,1028,68,484,556)
     g.save();g.beginPath();g.rect(1028,68,484,556);g.clip();g.translate(1028,68);g.scale(484/401,484/401);g.translate(-39.5,-4)
     g.lineJoin='round';g.lineCap='round'
     for(const pts of [frame.points.slice(2,5),frame.left.slice(0,3)]){
       g.beginPath();for(const pt of pts)g.lineTo(...pt)
       g.lineWidth=4;g.strokeStyle='#4a193ad9';g.stroke()
       g.lineWidth=2;g.strokeStyle='#b1ffe2';g.stroke()
     }
     spine.overlay(g,frame,models[1].rig.xy,models[1].meta)
     overlay(g,frame);g.restore()
     text('V0.8.5   肩部联动',24,666,23,'#76596c')
     text('V'+version+'   肩胸腰胯联动',526,666,23,'#9a2a53')
     text('青线为胸椎，粉线为腰胯',1028,666,21)
     const {chest,flex,lumbar,roll,dx}=frame.spine
     const fmt=x=>(Math.abs(x)<.05?0:x).toFixed(1)
     text('同一时刻、相同动作，脚步保持一致',24,702,17,'#76596c')
     text('胸椎侧弯 '+fmt(chest)+'°    '+(flex<-.05?'上提 ':'下沉 ')+fmt(Math.abs(flex))+' px',526,702,18,'#76596c')
     text('腰部 '+fmt(lumbar)+'°    骨盆 '+fmt(roll)+'°    横移 '+fmt(dx)+' px',1028,702,18,'#76596c')
     g.fillStyle='#efdde1';g.fillRect(24,718,1488,4)
     g.fillStyle='#a62f56';g.fillRect(24,718,1488*(i+1)/count,4)
     if([48,123,201,269].includes(i))fs.writeFileSync(path.join(out,'肩胸腰胯_'+title+'.png'),stage.toBuffer('image/png'))
     if(!ff.stdin.write(stage.data()))await once(ff.stdin,'drain')
   }
 }finally{ff.stdin.end()}
 assert.equal((await done)[0],0)
 console.log({count,peak,neck,soleDrift})
 assert(peak>1&&neck>3&&soleDrift<1e-6,'insufficient torso response or foot drift')
}
run().catch(e=>{console.error(e);process.exitCode=1})
