const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {createCanvas,GlobalFonts}=require('@napi-rs/canvas')
const {read,root}=require('./local.cjs')
const sceneFactory=require('./scene.js')
const {spawn}=require('node:child_process'),{once}=require('node:events')
const out=path.join(root,'Previews/0.6.1')
async function main(){
 const {meta,lib,ctl,imgs,rig}=await read()
 const scene=sceneFactory(rig,meta,imgs),take=require('./take.cjs').take()
 const fps=30,n=fps*lib.actions.demo.duration
 const portrait=process.argv.includes('--portrait')
 const c=createCanvas(portrait?1440:720,portrait?900:1080),g=c.getContext('2d')
 if(portrait){
   for(const [family,name]of [['Zh','msyh.ttc'],['Jp','YuGothM.ttc']]){
     const file=path.join('C:/Windows/Fonts',name)
     if(fs.existsSync(file))GlobalFonts.registerFromPath(file,family)
   }
 }
 const render=portrait?createCanvas(1440,2160):c,ctx=render.getContext('2d')
 const movie=portrait?'日语同步_全身和口型特写.mp4':'七宫V0.6.1_日语语气联动.mp4'
 const marks=[25,46,135,249,350,432],sheet=createCanvas(3*360,2*540),sh=sheet.getContext('2d')
 const f=spawn(process.env.FFMPEG||'ffmpeg',['-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgba','-s',c.width+'x'+c.height,'-r','30','-i','-','-i',take.file,'-map','0:v:0','-map','1:a:0','-c:a','aac','-b:a','128k','-vcodec','libx264','-pix_fmt','yuv420p','-crf','15','-preset','veryfast','-movflags','+faststart',path.join(out,movie)],{windowsHide:true,stdio:['pipe','ignore','inherit']})
 const done=once(f,'close')
 for(let i=0;i<n;i++){
   const t=i/fps
   const scale=portrait?3:1.5
   ctx.setTransform(scale,0,0,scale,0,0)
   ctx.imageSmoothingQuality='high'
   scene(ctx,ctl.decorate(ctl.pose('demo',t),t,{articulation:take.sample(t),delivery:take.motion(t,meta.joints)}),{backdrop:'dawn'})
   if(portrait){
     g.imageSmoothingQuality='high'
     g.drawImage(render,0,0,600,900)
     g.drawImage(render,330,15,840,900,600,0,840,900)
     g.fillStyle='#fff5ed';g.fillRect(598,0,4,900)
     const line=take.line(t)
     if(line){
       const fade=g.createLinearGradient(0,640,0,900)
       fade.addColorStop(0,'#29183400');fade.addColorStop(1,'#240d27ed')
       g.fillStyle=fade;g.fillRect(602,640,838,260)
       g.textAlign='center';g.fillStyle='#fff7ee';g.font='bold 32px Jp,Zh'
       g.fillText(line[2],1020,790,797)
       g.fillStyle='#ffedcc';g.font='26px Zh';g.fillText(line[3],1020,841,794)
     }
     if(i===26)fs.writeFileSync(path.join(out,'同步特写.png'),c.toBuffer('image/png'))
   }
   if(!f.stdin.write(c.data()))await once(f.stdin,'drain')
   const j=marks.indexOf(i)
   if(!portrait&&j>=0)sh.drawImage(c,j%3*360,Math.floor(j/3)*540,360,540)
 }
 f.stdin.end()
 const [exit]=await done
 assert.equal(exit,0)
 if(!portrait)fs.writeFileSync(path.join(out,'六姿势对照.png'),sheet.toBuffer('image/png'))
 console.log(n,'frames rendered')
}
main().catch(e=>{console.error(e);process.exitCode=1})
