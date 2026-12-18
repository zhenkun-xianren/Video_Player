const {read,root}=require('./local.cjs'),fs=require('node:fs'),path=require('node:path')
const {createCanvas,GlobalFonts}=require('@napi-rs/canvas')
const {spawn}=require('node:child_process'),{once}=require('node:events')
const output=path.join(root,'Previews',require('./package.json').version)
const font='C:/Windows/Fonts/msyh.ttc'
if(fs.existsSync(font))GlobalFonts.registerFromPath(font,'StudioText')
async function main(){
 if(!process.argv[2])throw Error('Provide V0.5.7 source directory')
 const sessions=await Promise.all([require(path.resolve(process.argv[2],'local.cjs')).read(),read()])
 const stages=sessions.map(({rig,meta,imgs})=>require('./scene.js')(rig,meta,imgs))
 fs.mkdirSync(output,{recursive:true})
 const dest=path.join(output,'视线联动_新旧对照.mp4')
 const canvas=createCanvas(1280,740),g=canvas.getContext('2d')
 const background=g.createLinearGradient(0,72,0,730)
 background.addColorStop(0,'#e8e2ee');background.addColorStop(1,'#ffede5')
 const scenes=[
   ['抬指引导',7.24,2.9,1,1.59,251,148,'上方看动作，下方对齐眼睛。她先看向指示方向，再把目光移回正面'],
   ['视线先行',7.32,.97,.5,1.65,258,148,'留意右栏，转头之前，双眼已经开始移向画面右侧'],
   ['收手前回看',8.55,1.35,.5,1.58,258,148,'约 9.1 秒时手指还举着，视线已经回正'],
   ['双手摊开',.12,2.18,.5,1.39,240,162,'视线短暂移向画面左侧的手，随后重新看向你'],
   ['侧耳倾听',13.57,2.4,1,1.86,244,145,'倾听时目光停稳，保留原有眨眼。下方特写已消除头部转动']
 ]
 function draw(scene,age){
   const [title,start,duration,rate,scale,cx,cy,note]=scene
   g.fillStyle='#fffbf9';g.fillRect(0,0,1280,740)
   for(const i of [0,1]){
     const x=640*i,t=start+age
     const {ctl}=sessions[i]
     const p=ctl.decorate(ctl.pose('demo',t),t)
     g.fillStyle=i?'#94294f':'#685268';g.font='bold 24px StudioText';g.fillText(i?'V0.5.8':'V0.5.7',x+24,45)
     g.font='23px StudioText';g.fillText(title,x+170,44)
     g.font='21px Consolas';g.fillText(t.toFixed(2)+' s',x+500,45)
     g.save()
     g.beginPath();g.rect(x+4,69,632,392);g.clip()
     g.fillStyle=background;g.fillRect(x,69,640,610)
     g.translate(x+320,265)
     g.scale(scale,scale);g.translate(-cx,-cy)
     g.imageSmoothingQuality='high'
     const frame=stages[i](g,p,{backdrop:'dawn'})
     g.restore()
     // Stabilize the magnified eye strip in the skull frame. Both crops
     // come from the same rendered sample, including eyelid coverage.
     const [a,b,c,d,u,v]=frame.head
     g.save()
     g.beginPath();g.rect(x+4,468,632,211);g.clip()
     g.translate(x+320,573.5)
     g.scale(5.3,5.3);g.translate(-241,-115)
     g.transform(a,-b,-c,d,-a*u-b*v,b*u-a*v)
     g.imageSmoothingQuality='high'
     g.drawImage(canvas,x+4,69,632,392,cx-316/scale,cy-196/scale,632/scale,392/scale)
     g.restore()
   }
   g.fillStyle='#6c4a5e';g.font='20px StudioText'
   g.fillText(note,26,717)
   g.fillStyle='#922952';g.font='bold 22px Arial';g.fillText(rate+'×',1165,717)
   g.fillRect(0,734,1280*age/duration,6)
 }
 for(const [index,age,name]of [[1,.30,'转头前看向右侧'],[2,.62,'收手前回看'],[3,1.13,'摊手时回看']]){
   draw(scenes[index],age)
   fs.writeFileSync(path.join(output,name+'.png'),canvas.toBuffer('image/png'))
 }
 if(process.argv.includes('--sheet'))return
 const child=spawn(process.env.FFMPEG||'ffmpeg',['-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgba','-s','1280x740','-r','30','-i','-','-an','-vcodec','libx264','-pix_fmt','yuv420p','-crf','15','-preset','veryfast','-movflags','+faststart',dest],{windowsHide:true,stdio:['pipe','ignore','inherit']})
 const done=once(child,'close')
 let count=0
 for(const scene of scenes){
   const n=Math.round(30*scene[2]/scene[3])
   for(let j=0;j<n;j++){
     draw(scene,j*scene[3]/30)
     if(!child.stdin.write(canvas.data()))await once(child.stdin,'drain')
     count++
   }
 }
 child.stdin.end()
 if((await done)[0]!==0)throw Error('Video encode failed')
 console.log(dest,count)
}
main().catch(e=>{console.error(e);process.exitCode=1})
