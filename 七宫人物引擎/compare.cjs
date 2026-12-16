// Compare identical existing clips at half speed. Lock the comparison camera
// to garment coordinates, not to the hand whose motion is being measured.
const fs=require('node:fs'),path=require('node:path')
const {once}=require('node:events'),{spawn}=require('node:child_process')
const {createCanvas,GlobalFonts}=require('@napi-rs/canvas')
const {read,root}=require('./local.cjs'),skin=require('./skin.js')
const dir=path.join(root,'Previews/0.4.0')
const font='C:/Windows/Fonts/msyh.ttc'
if(fs.existsSync(font))GlobalFonts.registerFromPath(font,'StudioText')
const face=size=>size+'px StudioText, "Microsoft YaHei", sans-serif'
const diff=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
async function main(){
 if(!process.argv[2])throw Error('Provide the V0.3.0 engine source folder')
 const prev=path.resolve(process.argv[2])
 const sessions=await Promise.all([require(path.join(prev,'local.cjs')).read(),read()])
 const canvas=createCanvas(1200,720),g=canvas.getContext('2d')
 g.imageSmoothingEnabled=true;g.imageSmoothingQuality='high'
 const out=path.join(dir,'扶领与收手_半速对照.mp4')
 fs.mkdirSync(dir,{recursive:true})
 const f=spawn(process.env.FFMPEG||'ffmpeg',['-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgba','-s','1200x720','-r','30','-i','-','-an','-vcodec','libx264','-pix_fmt','yuv420p','-crf','15','-preset','veryfast','-movflags','+faststart',out],{windowsHide:true,stdio:['pipe','ignore','inherit']})
 const done=once(f,'close')
 const scenes=sessions.map(({meta,imgs,ctl,rig},index)=>{
   function tips(q){
     return ['index','middle','ring'].map(name=>{
       const joint=q.leftHand.joints.find(f=>f.name===name)
       return rig.handModel.world(meta,q.handL,joint.world.at(-1),'L')
     })
   }
   const rest=tips(rig.solve(meta,ctl.pose('idle',0)))
   const bind=rest.map(v=>skin.pin(meta,'coat',v))
   const player=ctl.player('both')
   let maximum=0
   return (frame,hold)=>{
     const time=hold?frame/60:(frame-210)/60
     if(!hold){
       if(frame===210)player.seek(0)
       else player.advance(1/60)
       if(frame===281)player.play('listen')
     }
     const p=ctl.decorate(hold?ctl.pose('wave',time):player.sample(),time)
     const q=rig.solve(meta,p)
     const targets=bind.map(fn=>fn(q)),pads=tips(q)
     const slip=Math.max(...targets.map((v,i)=>diff(v,pads[i])))
     if(hold)maximum=Math.max(maximum,slip)
     const [x,y]=targets[1]
     const z=hold?5.5:2.02
     g.save();g.translate(index*600,0)
     g.fillStyle=index?'#8d2952':'#675166'
     g.font='bold 24px Arial';g.fillText(index?'V0.4.0':'V0.3.0',26,41)
     g.font=face(20)
     g.fillText(hold?'挥手时扶住领结':frame<281?'双手摊开':'打断后回到领口',132,40)
     g.fillStyle='#796577';g.font='18px Consolas'
     g.fillText('0.5×    '+time.toFixed(2)+' s',426,39)
     const grad=g.createLinearGradient(0,66,0,652)
     grad.addColorStop(0,'#e9e1ec');grad.addColorStop(1,'#f9ede4')
     g.fillStyle=grad;g.fillRect(0,66,600,584)
     g.save();g.beginPath();g.rect(0,66,600,584);g.clip()
     g.translate(hold?234:200,hold?312:304)
     g.scale(z,z);g.translate(-x,-y)
     rig.draw(g,meta,imgs,p)
     g.restore()
     if(hold){
       const dot=(v,r,fill,stroke)=>{
         g.beginPath();g.arc(234+(v[0]-x)*z,312+(v[1]-y)*z,r,0,2*Math.PI)
         g.strokeStyle=stroke;g.lineWidth=2;g.stroke()
         if(fill){g.fillStyle=fill;g.fill()}
       }
       targets.forEach(v=>{dot(v,6.6,null,'#302038');dot(v,5.6,null,'#42f8cf')})
       pads.forEach(v=>dot(v,2.8,'#fff3ab','#52163a'))
     }
     g.fillStyle='#372238';g.font=face(19)
     g.fillText(hold?'三指最大偏移   '+slip.toFixed(2)+' px':'原动作时间   '+time.toFixed(2)+' 秒',26,692)
     g.fillStyle=index?'#147260':'#98513d'
     g.fillText(hold?'本段峰值   '+maximum.toFixed(2)+' px':frame<281?'即将打断':'倾听',364,692)
     g.restore()
   }
 })
 for(let frame=0;frame<360;frame++){
   g.fillStyle='#fffaf8';g.fillRect(0,0,1200,720)
   for(const scene of scenes)scene(frame,frame<210)
   g.fillStyle='#fffaf8';g.fillRect(598,0,4,720)
   g.fillStyle='#942956';g.fillRect(0,714,1200*frame/359,6)
   if(!f.stdin.write(canvas.data()))await once(f.stdin,'drain')
   if([127,312].includes(frame))fs.writeFileSync(path.join(dir,frame===127?'扶领对照.png':'收手对照.png'),canvas.toBuffer('image/png'))
 }
 f.stdin.end()
 const [exit]=await done
 if(exit!==0)throw Error('Comparison export failed')
 console.log(out)
}
main().catch(e=>{console.error(e);process.exitCode=1})
