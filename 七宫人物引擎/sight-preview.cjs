// Matched cameras for B. Replay the same commands through both releases,
// keeping each renderer's own support timing. Both crops are in world space.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const {once}=require('node:events'),{spawn}=require('node:child_process')
const {createCanvas,GlobalFonts}=require('@napi-rs/canvas')
const current=require('./b-local.cjs'),{root}=current
const version=require('./package.json').version,out=process.env.QG_PREVIEW||path.join(root,'Previews',version)
async function main(){
 const {rig,meta,lib,imgs}=await current.read()
 const pack=structuredClone(require('./sight-examples.json'))
 const {engine,model}=require('./action-kit.js').install(rig,meta,lib,pack)
 rig.linkSleeves(model,imgs)
 const scene=require('./scene.js')(rig,model,imgs)
 const atlas=createCanvas(960,1440),ctx=atlas.getContext('2d')
 ctx.scale(2,2)
 const font='C:/Windows/Fonts/msyh.ttc'
 if(fs.existsSync(font))GlobalFonts.registerFromPath(font,'StudioText')
 const frame=createCanvas(1536,908),g=frame.getContext('2d')
 fs.mkdirSync(out,{recursive:true})
 const fps=30,n=339,filename=path.join(out,'视线联动_全身与眼神特写.mp4')
 const still=process.argv.includes('--still')
 const proc=!still&&spawn(process.env.FFMPEG||'ffmpeg',['-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgba','-s','1536x908','-r',String(fps),'-i','-','-an','-c:v','libx264','-crf','15','-threads','2','-pix_fmt','yuv420p','-preset','veryfast','-movflags','+faststart',filename],{windowsHide:true,stdio:['pipe','ignore','inherit']})
 const done=!still&&once(proc,'close')
 const plates=new Map([[17,'视线先行'],[22,'头部跟上'],[38,'肩膀转向'],[112,'扫视'],[159,'注视'],[263,'切换目标']])
 const starts=[0,99,219]
 const titles=['看向右侧再回正','短暂扫视与停留','左右换目标']
 function text(t,x,y,size=22,color='#50293f',align='left'){
   g.fillStyle=color;g.textAlign=align;g.font='bold '+size+'px StudioText';g.fillText(t,x,y)
 }
 function gauge(y,name,val,color,degree){
   const center=1047
   g.lineCap='round'
   const stroke=(x1,y1,x2,y2,c,w)=>{
     g.strokeStyle=c;g.lineWidth=w;g.beginPath();g.moveTo(x1,y1);g.lineTo(x2,y2);g.stroke()
   }
   text(name,551,y+7,22,color)
   stroke(699,y,1395,y,'#eadfe2',7)
   stroke(center,y-14,center,y+14,'#bb9da8',2)
   const x=center+Math.max(-1,Math.min(1,val))*348
   stroke(center,y,x,y,color,7)
   g.beginPath();g.arc(x,y,10,0,2*Math.PI);g.fillStyle=color;g.fill()
   text(degree,1490,y+7,21,color,'right')
 }
 let count=0
 try{
 for(let k=0;k<n;k++){
   if(still&&!plates.has(k))continue
   const i=k<starts[1]?0:k<starts[2]?1:2
   const a=pack.actions[i],t=k/fps,local=Math.min(a.duration,(k-starts[i])/fps)
   const p=engine.decorate(engine.pose(a.id,local),t,{wind:1,breeze:.25,air:t,breath:false,blink:false})
   const q=scene(ctx,p,{backdrop:'dawn'})
   g.fillStyle='#fffaf7';g.fillRect(0,0,1536,908)
   text('视线与身体联动',24,49,30)
   text(titles[i],768,46,25,'#953753','center')
   text(t.toFixed(2)+' s    /    '+(n/fps).toFixed(2)+' s',1510,46,21,'#836075','right')
   g.drawImage(atlas,24,74,480,720)
   g.drawImage(atlas,236,106,492,246,528,74,984,492)
   text('向左',699,603,17,'#946780','center')
   text('正前方',1047,603,17,'#946780','center')
   text('向右',1395,603,17,'#946780','center')
   // Undo the eye-line basis to label the screen direction, not iris pixels.
   const [gx,gy]=q.gaze,[c,s]=q.neckB
   const x=c*(.956*gx+.294*gy)-s*(-.294*gx+.956*gy)
   gauge(641,'眼神',x,'#93315c',Math.round(x*100)+'%')
   gauge(705,'头部',q.pose.tilt/5.9,'#9f602a',q.pose.tilt.toFixed(1)+'°')
   gauge(769,'躯干',q.pose.turn/5.8,'#236966',q.pose.turn.toFixed(1)+'°')
   text('七宫   /   V'+version,24,840,24,'#992956')
   text('全身与面部同步播放',24,872,18,'#745169')
   text('水平跟随',543,836,23,'#50293f')
   text('眼神显示水平偏移，头部和躯干显示各自的姿态控制角。左右以画面为准。',543,869,18,'#745169')
   g.fillStyle='#f5dfe6';g.fillRect(24,888,1488,5)
   g.fillStyle='#a93a62';g.fillRect(24,888,1488*(k+1)/n,5)
   if(plates.has(k))fs.writeFileSync(path.join(out,'视线联动_'+plates.get(k)+'.png'),frame.toBuffer('image/png'))
   if(!still&&!proc.stdin.write(frame.data()))await once(proc.stdin,'drain')
   count++
 }
 }finally{if(!still)proc.stdin.end()}
 if(!still){assert.equal((await done)[0],0);assert.equal(count,n)}
 console.log({count,seconds:n/fps})
}
main().catch(e=>{console.error(e);process.exitCode=1})
