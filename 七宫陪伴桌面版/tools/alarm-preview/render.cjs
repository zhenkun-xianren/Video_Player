const {render,init,D,createCanvas,FPS}=require('./special.cjs')
const {once}=require('node:events'),{spawn}=require('node:child_process')
const fs=require('node:fs'),path=require('node:path')
const folder=path.resolve(process.argv[2]||'.'),fps=FPS
const save=(name,canvas)=>fs.writeFileSync(path.join(folder,name),canvas.toBuffer('image/png'))
function encode(w,h,rate,name) {
 const enc=spawn(process.env.FFMPEG||'ffmpeg',['-hide_banner','-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgba','-s',w+'x'+h,'-r',String(rate),'-i','-','-an','-vcodec','libx264','-pix_fmt','yuv420p','-preset','veryfast','-crf','15','-movflags','+faststart',path.join(folder,name)],{windowsHide:true,stdio:['pipe','ignore','inherit']})
 const finished=once(enc,'close')
 return {async frame(surface){if(!enc.stdin.write(surface.data()))await once(enc.stdin,'drain')},async close(){enc.stdin.end(); const [code]=await finished;if(code!==0)throw new Error('Encoding failed '+code)}}
}
async function main(){
 fs.mkdirSync(folder,{recursive:true});await init()
 const prior=process.argv[3]?require(path.resolve(process.argv[3],'special.cjs')):null
 const pair=createCanvas(1444,784),screen=pair.getContext('2d'),before=createCanvas(720,1200)
 if(prior) await prior.init()
 const comparison=prior?encode(1444,784,fps/2,'头身同步_前后对比_半速.mp4'):null
 const out=encode(720,1200,fps,'七宫_魔法闹钟_头身同步.mp4')
 const close=encode(720,794,fps/2,'头身同步_半速特写.mp4')
 const canvas=createCanvas(720,1200), zoom=createCanvas(720,794),detail=zoom.getContext('2d')
 const marks=[0,42,117,188,207,219,231,237,243,249,254,327]
 const sheet=createCanvas(480*4,720*3),cells=sheet.getContext('2d')
 const frame=createCanvas(480,800)
 for(let i=0;i<Math.round(fps*D);i++){
   let t=i/fps
   render(canvas,t)
   await out.frame(canvas)
   if(i>=192){
     detail.drawImage(canvas,0,0,720,794,0,0,720,794)
     await close.frame(zoom)
   }
   if(comparison&&i>=192){
     prior.render(before,t)
     screen.fillStyle='#1d122a'
     screen.fillRect(0,0,1444,784)
     screen.fillStyle='#80517c';screen.fillRect(720,58,4,694)
     screen.drawImage(before,0,0,720,694,0,58,720,694)
     screen.drawImage(canvas,0,0,720,694,724,58,720,694)
     screen.font='bold 26px QG';screen.textBaseline='middle'
     screen.fillStyle='#efdaeb';screen.fillText('上一版',26,29)
     screen.fillStyle='#ffe1a4';screen.fillText('头身同步',750,29)
     screen.font='19px QG';screen.fillStyle='#d7c6ef'
     const label=t<2.68?'举指施法':t<4.96?'贴胸蓄力':t<6.64?'双手展开':t<7.6?'收手':t<8.55?'闹钟确认':'回到待机'
     screen.fillText(label+'   /   0.5×',535,29)
     screen.fillText(label+'   /   0.5×',1259,29)
     screen.fillStyle='#efc58e';screen.fillRect(0,752,1444*(i+1-192)/(D*fps-192),4)
     screen.fillStyle='#e6d4f2';screen.font='16px QG'
     screen.fillText('原速时间  '+t.toFixed(2)+' 秒',20,770)
     screen.fillText('07:30    星轨魔法闹钟',1265,770)
     await comparison.frame(pair)
   }
   if(i===243)save('同步点头.png',canvas)
   if(marks.includes(i)){
     const j=marks.indexOf(i)
     render(frame,t)
     cells.drawImage(frame,0,0,480,720,j%4*480,Math.floor(j/4)*720,480,720)
   }
 }
 save('头身同步分解.png',sheet)
 await Promise.all([out.close(),close.close(),comparison?.close()])
 console.log('OK',fps*D,'frames',folder)
}
main().catch(err=>{console.error(err);process.exit(1)})
