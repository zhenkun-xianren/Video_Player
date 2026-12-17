// Keep the cameras fixed in character space. Tracking a wrist hides the
// shoulder and elbow contribution. Render each pose directly at both speeds.
const fs=require('node:fs'),path=require('node:path')
const {createCanvas,GlobalFonts}=require('@napi-rs/canvas')
const {spawn}=require('node:child_process'),{once}=require('node:events')
const {read,root,elbowAngle}=require('./local.cjs')
const output=path.join(root,'Previews',require('./package.json').version)
const font='C:/Windows/Fonts/msyh.ttc'
if(fs.existsSync(font))GlobalFonts.registerFromPath(font,'StudioText')
const ranges=[[246,414,'挥手屈肘'],[672,804,'抬臂确认']] // ticks at 60 Hz
async function main(){
 if(!process.argv[2])throw Error('Provide a V0.4.2 source directory')
 const sessions=await Promise.all([require(path.resolve(process.argv[2],'local.cjs')).read(),read()])
 fs.mkdirSync(output,{recursive:true})
 const frame=createCanvas(1200,672),g=frame.getContext('2d')
 const sheet=createCanvas(1200,840),sg=sheet.getContext('2d')
 function view(ctx,side,t,x,y,w,h,zoom){
   const {ctl,rig,imgs,meta}=sessions[side]
   ctx.save();ctx.translate(x,y);ctx.beginPath();ctx.rect(0,0,w,h);ctx.clip()
   const grad=ctx.createLinearGradient(0,0,0,h);grad.addColorStop(0,'#e9e2ed');grad.addColorStop(1,'#ffede5')
   ctx.fillStyle=grad;ctx.fillRect(0,0,w,h)
   ctx.translate(w/2,0);ctx.scale(zoom,zoom);ctx.translate(-240,-3)
   ctx.imageSmoothingQuality='high'
   const q=rig.draw(ctx,meta,imgs,ctl.decorate(ctl.pose('demo',t),t))
   ctx.restore()
   return elbowAngle(q).toFixed(1)+'°'
 }
 for(const [n,marks]of [[0,[137/30,4.78,5.12]],[1,[11.93,12.2,12.65]]]){
   sg.fillStyle='#fffcfa';sg.fillRect(0,0,1200,840)
   for(const side of [0,1]){
     const y=side*420
     sg.fillStyle=side?'#942951':'#635367';sg.font='bold 24px Arial'
     sg.fillText(side?'V0.4.3':'V0.4.2',24,y+34)
     sg.font='20px StudioText';sg.fillText(ranges[n][2],132,y+34)
     for(const [i,t] of marks.entries()){
       const ctx=sg
       ctx.save();ctx.translate(400*i+2,y+50);ctx.beginPath();ctx.rect(0,0,396,366);ctx.clip()
       const angle=view(ctx,side,t,-54,-136,710,530,1.48)
       ctx.fillStyle='#fffaf4dd';ctx.fillRect(7,331,166,30)
       ctx.fillStyle='#562944';ctx.font='18px Consolas';ctx.fillText(t.toFixed(2)+' s   '+angle,17,352)
       ctx.restore()
     }
   }
   fs.writeFileSync(path.join(output,ranges[n][2]+'对照.png'),sheet.toBuffer('image/png'))
 }
 if(process.argv.includes('--sheet'))return
 const dest=path.join(output,'肘部弯曲_新旧对照.mp4')
 const child=spawn(process.env.FFMPEG||'ffmpeg',['-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgba','-s','1200x672','-r','30','-i','-','-an','-vcodec','libx264','-pix_fmt','yuv420p','-crf','15','-preset','veryfast','-movflags','+faststart',dest],{windowsHide:true,stdio:['pipe','ignore','inherit']})
 const done=once(child,'close')
 let n=0
 for(const step of [2,1])for(const [start,end,label]of ranges)for(let tick=start;tick<end;tick+=step){
   const t=tick/60
   g.fillStyle='#fffbf9';g.fillRect(0,0,1200,672)
   for(let i=0;i<2;i++){
     const x=i*600
     const angle=view(g,i,t,x+3,66,594,598,1.25)
     g.fillStyle=i?'#922452':'#645267';g.font='bold 25px Arial';g.fillText(i?'V0.4.3':'V0.4.2',x+24,42)
     g.font='20px StudioText';g.fillText(label,x+142,41)
     g.font='19px Consolas';g.fillText(angle,x+273,42);g.fillText((step===2?'1.0×':'0.5×')+'     '+t.toFixed(2)+' s',x+398,41)
   }
   g.fillStyle='#97264e';g.fillRect(0,666,1200*(tick-start)/(end-start),6)
   if(!child.stdin.write(frame.data()))await once(child.stdin,'drain')
   n++
 }
 child.stdin.end()
 if((await done)[0]!==0)throw Error('Video encode failed')
 console.log(dest,n)
}
main().catch(e=>{console.error(e);process.exitCode=1})
