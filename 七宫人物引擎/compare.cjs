// Two synchronized views. Remove the full head transform, including rotation,
// so the viewer can see the silhouette change even at a fixed eye line.
const fs=require('node:fs'),path=require('node:path')
const {createCanvas,GlobalFonts}=require('@napi-rs/canvas')
const {spawn}=require('node:child_process'),{once}=require('node:events')
const {read,root}=require('./local.cjs')
const output=path.join(root,'Previews',require('./package.json').version)
const font='C:/Windows/Fonts/msyh.ttc'
if(fs.existsSync(font))GlobalFonts.registerFromPath(font,'StudioText')
const options=[['soft','温柔微笑'],['joy','开心眯眼'],['curious','好奇'],['intent','认真'],
 ['sleepy','困倦'],['bright','明朗'],['gentle','关切'],['glance','侧望']]
async function main(){
 if(!process.argv[2])throw Error('Provide a V0.4.3 source directory')
 const sessions=await Promise.all([require(path.resolve(process.argv[2],'local.cjs')).read(),read()])
 fs.mkdirSync(output,{recursive:true})
 const frame=createCanvas(1440,900),g=frame.getContext('2d')
 const plate=createCanvas(930,610),ctx=plate.getContext('2d')
 const colors=['#70596b','#982852']
 function view(side,t,expression){
   const {ctl,rig,imgs,meta}=sessions[side]
   const base=ctl.pose(expression?'idle':'demo',t)
   const override=expression&&ctl.expressions()
   if(override)override.set(expression,base,true)
   const p=ctl.decorate(override?override.apply(base):base,t)
   const [a,b,c,d,x,y]=rig.solve(meta,p).head
   const grad=ctx.createLinearGradient(0,0,0,610)
   grad.addColorStop(0,'#ece4ef');grad.addColorStop(1,'#fff0e5')
   ctx.fillStyle=grad;ctx.fillRect(0,0,930,610)
   ctx.save();ctx.translate(465,305);ctx.scale(2,2);ctx.translate(-240,-142)
   ctx.transform(a,-b,-c,d,-a*x-c*y,-b*x-d*y)
   ctx.imageSmoothingQuality='high'
   rig.draw(ctx,meta,imgs,p);ctx.restore()
 }
 const sheet=createCanvas(1200,618),sg=sheet.getContext('2d')
 sg.fillStyle='#fff9f6';sg.fillRect(0,0,1200,618)
 for(const [i,[id,label]] of options.entries()){
   view(1,0,id)
   const x=300*(i%4),y=309*Math.floor(i/4)
   sg.drawImage(plate,465-124,305-156,248,216,x+3,y+3,294,256)
   sg.fillStyle=colors[1];sg.font='21px StudioText';sg.textAlign='center';sg.fillText(label,x+150,y+291)
 }
 fs.writeFileSync(path.join(output,'八种表情.png'),sheet.toBuffer('image/png'))
 function draw(t){
   g.fillStyle='#fffbf9';g.fillRect(0,0,1440,900)
   for(const i of [0,1]){
     const x=720*i
     view(i,t)
     g.drawImage(plate,x+5,72,710,466)
     g.drawImage(plate,268,146,394,174,x+5,545,710,314)
     g.fillStyle=colors[i];g.font='bold 26px Arial';g.fillText(i?'V0.5.0':'V0.4.3',x+25,46)
     g.font='23px StudioText';g.fillText(i?'分束发丝与表情':'原版发型与表情',x+161,46)
     g.font='21px Consolas';g.fillText(t.toFixed(2)+' s',x+593,46)
   }
   g.fillStyle='#70596b';g.font='19px StudioText';g.fillText('固定头部位置和角度  ·  上方观察发梢和卷曲，下方观察眼神和嘴角',24,885)
   g.fillStyle=colors[1];g.fillRect(0,894,1440*t/16,6)
 }
 draw(5.18)
 fs.writeFileSync(path.join(output,'头发与表情对照.png'),frame.toBuffer('image/png'))
 if(process.argv.includes('--sheet'))return
 const dest=path.join(output,'发丝与表情_固定头部对照.mp4')
 const child=spawn(process.env.FFMPEG||'ffmpeg',['-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgba','-s','1440x900','-r','30','-i','-','-an','-vcodec','libx264','-pix_fmt','yuv420p','-crf','15','-preset','veryfast','-movflags','+faststart',dest],{windowsHide:true,stdio:['pipe','ignore','inherit']})
 const done=once(child,'close')
 for(let n=0;n<480;n++){
   draw(n/30)
   if(!child.stdin.write(frame.data()))await once(child.stdin,'drain')
 }
 child.stdin.end()
 if((await done)[0]!==0)throw Error('Video encode failed')
 console.log(dest,480)
}
main().catch(e=>{console.error(e);process.exitCode=1})
