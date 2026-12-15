// Render the same motion from two local versions for visual review.
// argv[2] is the source directory of the V0.2.3 engine.
const fs=require('node:fs'),path=require('node:path')
const {once}=require('node:events'),{spawn}=require('node:child_process')
const {createCanvas}=require('@napi-rs/canvas')
const {read,root}=require('./local.cjs')
const dir=path.join(root,'Previews/0.3.0')
async function main(){
 if(!process.argv[2])throw Error('Provide the 0.2.3 engine source folder')
 const prev=path.resolve(process.argv[2])
 const sessions=await Promise.all([require(path.join(prev,'local.cjs')).read(),read()])
 const canvas=createCanvas(1200,700),g=canvas.getContext('2d')
 g.imageSmoothingEnabled=true;g.imageSmoothingQuality='high'
 const out=path.join(dir,'双手特写_新旧对照.mp4')
 fs.mkdirSync(dir,{recursive:true})
 const f=spawn(process.env.FFMPEG||'ffmpeg',['-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgba','-s','1200x700','-r','30','-i','-','-an','-vcodec','libx264','-pix_fmt','yuv420p','-crf','15','-preset','veryfast','-movflags','+faststart',out],{windowsHide:true,stdio:['pipe','ignore','inherit']})
 const done=once(f,'close')
 for(let frame=0;frame<480;frame++){
   const t=frame/30
   g.fillStyle='#fffaf8';g.fillRect(0,0,1200,700)
   for(const [index,{meta,imgs,ctl,rig}]of sessions.entries()){
     const p=ctl.decorate(ctl.pose('demo',t),t)
     const q=rig.solve(meta,p)
     const left=t<3.72||t>=7.32&&t<10.48
     const [x,y]=left?q.left[3]:q.points[5]
     g.save();g.translate(index*600,0)
     g.fillStyle=index?'#923258':'#705967'
     g.font='bold 26px Arial';g.fillText(index?'V0.3.0':'V0.2.3',26,43)
     g.font='18px Arial';g.fillStyle='#856c7a';g.fillText((left?'L':'R')+'     '+t.toFixed(2)+' s',460,42)
     const grad=g.createLinearGradient(0,68,0,680);grad.addColorStop(0,'#e4dfef');grad.addColorStop(1,'#f7e8e2')
     g.fillStyle=grad;g.fillRect(0,66,600,622)
     g.beginPath();g.rect(0,66,600,622);g.clip()
     g.translate(300,377);g.scale(4.05,4.05);g.translate(-x,-y)
     rig.draw(g,meta,imgs,p)
     g.restore()
   }
   g.fillStyle='#fffaf8';g.fillRect(598,0,4,700)
   g.fillStyle='#942956';g.fillRect(0,688,1200*t/16,6)
   if(!f.stdin.write(canvas.data()))await once(f.stdin,'drain')
   if([48,144,259].includes(frame))fs.writeFileSync(path.join(dir,'手部对照_'+frame+'.png'),canvas.toBuffer('image/png'))
 }
 f.stdin.end()
 const [exit]=await done
 if(exit!==0)throw Error('Comparison export failed')
 console.log(out)
}
main().catch(e=>{console.error(e);process.exitCode=1})
