const {render,init,D,createCanvas}=require('./special.cjs')
const {once}=require('node:events'),{spawn}=require('node:child_process')
const fs=require('node:fs'),path=require('node:path')
const folder=path.resolve(process.argv[2]||'.'),fps=30
const save=(name,canvas)=>fs.writeFileSync(path.join(folder,name),canvas.toBuffer('image/png'))
function encode(w,h,rate,name) {
 const enc=spawn(process.env.FFMPEG||'ffmpeg',['-hide_banner','-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgba','-s',w+'x'+h,'-r',String(rate),'-i','-','-an','-vcodec','libx264','-pix_fmt','yuv420p','-preset','veryfast','-crf','15','-movflags','+faststart',path.join(folder,name)],{windowsHide:true,stdio:['pipe','ignore','inherit']})
 const finished=once(enc,'close')
 return {async frame(surface){if(!enc.stdin.write(surface.data()))await once(enc.stdin,'drain')},async close(){enc.stdin.end(); const [code]=await finished;if(code!==0)throw new Error('Encoding failed '+code)}}
}
async function main(){
 fs.mkdirSync(folder,{recursive:true});await init()
 const out=encode(720,1200,fps,'调闹钟_原版手势.mp4')
 const close=encode(602,624,fps/2,'原版手势_半速特写.mp4')
 const canvas=createCanvas(720,1200), zoom=createCanvas(602,624),detail=zoom.getContext('2d')
 const marks=[30,42,46,66,100,108,126,139]
 const sheet=createCanvas(480*4,720*2),cells=sheet.getContext('2d')
 const frame=createCanvas(480,800)
 for(let i=0;i<Math.round(fps*D);i++){
   let t=i/fps
   render(canvas,t)
   await out.frame(canvas)
   detail.drawImage(canvas,0,12,602,624,0,0,602,624)
   await close.frame(zoom)
   if(i===126)save('确认闹钟.png',canvas)
   if(marks.includes(i)){
     const j=marks.indexOf(i)
     render(frame,t,'actor')
     cells.drawImage(frame,0,0,480,720,j%4*480,Math.floor(j/4)*720,480,720)
   }
 }
 save('原版人物_透明关键帧.png',sheet)
 await Promise.all([out.close(),close.close()])
 console.log('OK',fps*D,'frames',folder)
}
main().catch(err=>{console.error(err);process.exit(1)})
