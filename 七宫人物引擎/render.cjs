const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {createCanvas}=require('@napi-rs/canvas')
const {read,root}=require('./local.cjs')
const sceneFactory=require('./scene.js')
const {spawn}=require('node:child_process'),{once}=require('node:events')
const out=path.join(root,'Previews/0.5.3')
async function main(){
 const {meta,lib,ctl,imgs,rig}=await read()
 const scene=sceneFactory(rig,meta,imgs)
 const fps=30,n=fps*lib.actions.demo.duration
 const c=createCanvas(720,1080),g=c.getContext('2d')
 const marks=[130,145,157,180,366,442],sheet=createCanvas(3*360,2*540),sh=sheet.getContext('2d')
 const f=spawn(process.env.FFMPEG||'ffmpeg',['-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgba','-s','720x1080','-r','30','-i','-','-an','-vcodec','libx264','-pix_fmt','yuv420p','-crf','15','-preset','veryfast','-movflags','+faststart',path.join(out,'七宫V0.5.3_挥手与眨眼.mp4')],{windowsHide:true,stdio:['pipe','ignore','inherit']})
 const done=once(f,'close')
 for(let i=0;i<n;i++){
   const t=i/fps
   g.setTransform(1.5,0,0,1.5,0,0)
   g.imageSmoothingQuality='high'
   scene(g,ctl.decorate(ctl.pose('demo',t),t),{backdrop:'dawn'})
   if(!f.stdin.write(c.data()))await once(f.stdin,'drain')
   const j=marks.indexOf(i)
   if(j>=0)sh.drawImage(c,j%3*360,Math.floor(j/3)*540,360,540)
 }
 f.stdin.end()
 const [exit]=await done
 assert.equal(exit,0)
 fs.writeFileSync(path.join(out,'六姿势对照.png'),sheet.toBuffer('image/png'))
 console.log(n,'frames rendered')
}
main().catch(e=>{console.error(e);process.exitCode=1})
