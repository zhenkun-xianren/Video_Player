// Stabilize the skull and suppress the same seven floating wisps in both
// versions. Isolate the head without arm occlusion or camera tracking.
const fs=require('node:fs'),path=require('node:path')
const {createCanvas,GlobalFonts}=require('@napi-rs/canvas')
const {spawn}=require('node:child_process'),{once}=require('node:events')
const {read,root}=require('./local.cjs')
const output=path.join(root,'Previews',require('./package.json').version)
const font='C:/Windows/Fonts/msyh.ttc'
if(fs.existsSync(font))GlobalFonts.registerFromPath(font,'StudioText')
async function main(){
 if(!process.argv[2])throw Error('Provide a V0.5.0 source directory')
 const src=path.resolve(process.argv[2])
 const sessions=await Promise.all([require(path.join(src,'local.cjs')).read(),read()])
 const renderers=[require(path.join(src,'skin.js')),require('./skin.js')]
 fs.mkdirSync(output,{recursive:true})
 const frame=createCanvas(1440,900),g=frame.getContext('2d')
 const plate=createCanvas(930,610),ctx=plate.getContext('2d')
 const colors=['#70596b','#982852']
 function draw(t){
   g.fillStyle='#fffbf9';g.fillRect(0,0,1440,900)
   for(const [side,{ctl,rig,imgs,meta}] of sessions.entries()){
     const x=720*side,skin=renderers[side]
     const p=ctl.decorate(ctl.pose('demo',t),t,{wind:1})
     const q=rig.solve(meta,{...p,upper:0,upperL:0,fore:0,foreL:0,pinL:0})
     const {model,images}=side?skin.bundle(meta,imgs):{model:meta,images:imgs}
     const grad=ctx.createLinearGradient(0,0,0,610)
     grad.addColorStop(0,'#ece4ef');grad.addColorStop(1,'#fff0e5')
     ctx.fillStyle=grad;ctx.fillRect(0,0,930,610)
     ctx.save();ctx.translate(465,305);ctx.scale(2.11,2.11);ctx.translate(-240,-139)
     const [a,b,c,d,u,v]=q.head
     ctx.transform(a,-b,-c,d,-a*u-c*v,-b*u-d*v)
     ctx.imageSmoothingQuality='high'
     for(const [key,link] of model.layersOrder){
       if((link!=='head'&&key!=='coat'&&!key.startsWith('cape')&&!key.startsWith('upper'))||key==='blink'&&!p.eyes||key.startsWith('mouth')&&key!=='mouth'+p.mouth)continue
       if(skin.has(key))skin.draw(ctx,model,images[key],key,q)
       else{
         ctx.save();ctx.transform(...q.head)
         ctx.drawImage(images[key],...model.layers[key].box);ctx.restore()
       }
     }
     ctx.restore()
     g.drawImage(plate,x+5,72,710,466)
     for(const [i,centre] of [143,338].entries()){
       g.drawImage(plate,465+(centre-240)*2.11-134,305-117,268,236,x+5+i*358,545,352,310)
     }
     g.fillStyle=colors[side];g.font='bold 26px Arial';g.fillText(side?'V0.5.1':'V0.5.0',x+25,46)
     g.font='23px StudioText';g.fillText(side?'主发束分层':'原版主发束',x+161,46)
     g.font='21px Consolas';g.fillText(t.toFixed(2)+' s',x+593,46)
   }
   g.fillStyle='#70596b';g.font='19px StudioText'
   g.fillText('固定头部，隐藏外围细发，放下手臂   /   下方放大两侧马尾内部的卷发',24,883)
   g.fillStyle=colors[1];g.fillRect(0,894,1440*t/16,6)
 }
 draw(4.27)
 fs.writeFileSync(path.join(output,'主发束新旧对照.png'),frame.toBuffer('image/png'))
 if(process.argv.includes('--sheet'))return
 const dest=path.join(output,'主发束对照_隐藏外围细发.mp4')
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
