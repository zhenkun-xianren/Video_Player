const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {createCanvas,GlobalFonts}=require('@napi-rs/canvas')
const {read,root}=require('./b-local.cjs')
const sceneFactory=require('./scene.js')
const {spawn}=require('node:child_process'),{once}=require('node:events')
const out=path.join(root,'Previews/0.7.0')
async function main(){
 const {meta,lib,ctl,imgs,rig}=await read()
 const scene=sceneFactory(rig,meta,imgs),take=require('./take.cjs').take()
 const dialogue=require('./conversation.js'),replay=dialogue.rehearsal(ctl,meta,lib,take)
 const fps=30,n=fps*replay.duration
 if(process.argv.includes('--sheet')){
   const board=createCanvas(1938,720),g=board.getContext('2d')
   g.fillStyle='#fff8ef';g.fillRect(0,0,1938,720)
   for(const [i,t]of [0,3.3,5.94,10.95].entries()){
     const s=replay.sample(t),p=ctl.decorate(s.raw,s.elapsed,{wind:1,breeze:.48,air:s.elapsed,articulation:s.voice,delivery:s.delivery,deliveryGain:s.gain})
     g.save();g.translate(i*486,0);g.beginPath();g.rect(0,0,480,720);g.clip()
     g.imageSmoothingQuality='high';scene(g,p,{backdrop:'dawn'});g.restore()
   }
   fs.writeFileSync(path.join(out,'轻扶围巾.png'),board.toBuffer('image/png'))
   return
 }
 const both=process.argv.includes('--both'),portrait=both||process.argv.includes('--portrait')
 const c=createCanvas(portrait?1440:720,portrait?900:1080),g=c.getContext('2d')
 if(portrait){
   for(const [family,name]of [['Zh','msyh.ttc'],['Jp','YuGothM.ttc']]){
     const file=path.join('C:/Windows/Fonts',name)
     if(fs.existsSync(file))GlobalFonts.registerFromPath(file,family)
   }
 }
 const render=portrait?createCanvas(960,1440):c,ctx=render.getContext('2d')
 const movie=portrait?'日语同步_全身和表情特写.mp4':'七宫V0.7.0_轻扶围巾.mp4'
 const marks=[8,98,178,219,331,425],sheet=createCanvas(3*360,2*540),sh=sheet.getContext('2d')
 function encoder(canvas,name){
 const f=spawn(process.env.FFMPEG||'ffmpeg',['-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgba','-s',canvas.width+'x'+canvas.height,'-r','30','-i','-','-i',path.join(path.dirname(take.file),'conversation.wav'),'-map','0:v:0','-map','1:a:0','-c:a','aac','-b:a','128k','-vcodec','libx264','-pix_fmt','yuv420p','-crf','15','-preset','veryfast','-movflags','+faststart',path.join(out,name)],{windowsHide:true,stdio:['pipe','ignore','inherit']})
 const done=once(f,'close')
 return {async frame(){if(!f.stdin.write(canvas.data()))await once(f.stdin,'drain')},
   async finish(){f.stdin.end();assert.equal((await done)[0],0)}}
 }
 const video=encoder(c,movie),full=both?createCanvas(720,1080):null
 const fullVideo=both?encoder(full,'七宫V0.7.0_轻扶围巾.mp4'):null
 const fullCtx=full?.getContext('2d')
 for(let i=0;i<n;i++){
   const t=i/fps
   const scale=portrait?2:1.5
   ctx.setTransform(scale,0,0,scale,0,0)
   ctx.imageSmoothingQuality='high'
   const state=replay.sample(t)
   scene(ctx,ctl.decorate(state.raw,state.elapsed,{wind:1,breeze:.48,air:state.elapsed,articulation:state.voice,delivery:state.delivery,deliveryGain:state.gain}),{backdrop:'dawn'})
   if(both){
     fullCtx.imageSmoothingQuality='high'
     fullCtx.drawImage(render,0,0,720,1080)
     await fullVideo.frame()
   }
   if(portrait){
     g.imageSmoothingQuality='high'
     g.drawImage(render,0,0,600,900)
     g.drawImage(render,84,0,792,848,600,0,840,900)
     g.fillStyle='#fff5ed';g.fillRect(598,0,4,900)
     g.fillStyle='#321b30cf';g.beginPath();g.roundRect(630,29,164,47,26);g.fill()
     g.font='bold 24px Zh';g.textAlign='center';g.fillStyle='#ffebce'
     g.fillText(dialogue.labels[state.phase],712,61)
     const line=take.line(t-dialogue.lead)
     if(line){
       const fade=g.createLinearGradient(0,700,0,900)
       fade.addColorStop(0,'#29183400');fade.addColorStop(1,'#240d27ed')
       g.fillStyle=fade;g.fillRect(602,700,838,200)
       g.textAlign='center';g.fillStyle='#fff7ee';g.font='bold 32px Jp,Zh'
       g.fillText(line[2],1020,800,797)
       g.fillStyle='#ffedcc';g.font='26px Zh';g.fillText(line[3],1020,851,794)
     }
     if(i===331)fs.writeFileSync(path.join(out,'同步特写.png'),c.toBuffer('image/png'))
   }
   await video.frame()
   const j=marks.indexOf(i)
   if((both||!portrait)&&j>=0)sh.drawImage(full||c,j%3*360,Math.floor(j/3)*540,360,540)
 }
 await Promise.all([video.finish(),fullVideo?.finish()])
 if(both||!portrait)fs.writeFileSync(path.join(out,'六姿势对照.png'),sheet.toBuffer('image/png'))
 console.log(n,'frames rendered')
}
main().catch(e=>{console.error(e);process.exitCode=1})
