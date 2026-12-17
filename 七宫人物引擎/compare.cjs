const {read,root}=require('./local.cjs'),fs=require('node:fs'),path=require('node:path')
const {createCanvas,GlobalFonts}=require('@napi-rs/canvas')
const {spawn}=require('node:child_process'),{once}=require('node:events')
const output=path.join(root,'Previews',require('./package.json').version)
const font='C:/Windows/Fonts/msyh.ttc'
if(fs.existsSync(font))GlobalFonts.registerFromPath(font,'StudioText')
async function main(){
 if(!process.argv[2])throw Error('Provide the V0.5.3 source directory')
 const sessions=await Promise.all([require(path.resolve(process.argv[2],'local.cjs')).read(),read()])
 fs.mkdirSync(output,{recursive:true})
 const dest=path.join(output,'呼吸与衣摆_新旧对照.mp4')
 const canvas=createCanvas(1280,740),g=canvas.getContext('2d')
 const background=g.createLinearGradient(0,72,0,730)
 background.addColorStop(0,'#e8e2ee');background.addColorStop(1,'#ffede5')
 const scenes=[
   ['待机呼吸','idle',0,4,1,2.1,244,169,'看领口两侧，吸气时双肩稍晚抬起，呼气时缓缓落下'],
   ['挥手与收手','demo',3.6,3.5,1,1.24,235,286,'看画面右侧，转身后长围巾末端跟着回落'],
   ['收手慢放','demo',5.9,1.25,.5,2.22,315,396,'看裙摆和长围巾末端，注意它们停下的先后顺序'],
   ['点头与收势','demo',11.3,2.4,.5,1.54,233,271,'看画面左侧的短围巾，肩膀停下后末端仍有轻微回摆']
 ]
 function draw(scene,age){
   const [title,id,start,duration,rate,scale,cx,cy,note]=scene
   g.fillStyle='#fffbf9';g.fillRect(0,0,1280,740)
   for(const [i,{rig,ctl,meta,imgs}] of sessions.entries()){
     const x=640*i,t=start+age
     const p=ctl.decorate(ctl.pose(id,t),t)
     g.fillStyle=i?'#94294f':'#685268';g.font='bold 26px Arial';g.fillText(i?'V0.5.4':'V0.5.3',x+24,45)
     g.font='23px StudioText';g.fillText(title,x+170,44)
     g.font='21px Consolas';g.fillText(t.toFixed(2)+' s',x+500,45)
     g.save()
     g.beginPath();g.rect(x+4,69,632,610);g.clip()
     g.fillStyle=background;g.fillRect(x,69,640,610)
     g.translate(x+320,374)
     g.scale(scale,scale);g.translate(-cx,-cy)
     g.imageSmoothingQuality='high'
     rig.draw(g,meta,imgs,p)
     g.restore()
   }
   g.fillStyle='#6c4a5e';g.font='20px StudioText'
   g.fillText(note,26,717)
   g.fillStyle='#922952';g.font='bold 22px Arial';g.fillText(rate+'×',1165,717)
   g.fillRect(0,734,1280*age/duration,6)
 }
 for(const [index,age,name]of [[0,.88,'待机呼吸'],[2,.65,'衣摆对照']]){
   draw(scenes[index],age)
   fs.writeFileSync(path.join(output,name+'.png'),canvas.toBuffer('image/png'))
 }
 if(process.argv.includes('--sheet'))return
 const child=spawn(process.env.FFMPEG||'ffmpeg',['-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgba','-s','1280x740','-r','30','-i','-','-an','-vcodec','libx264','-pix_fmt','yuv420p','-crf','15','-preset','veryfast','-movflags','+faststart',dest],{windowsHide:true,stdio:['pipe','ignore','inherit']})
 const done=once(child,'close')
 let count=0
 for(const scene of scenes){
   const n=Math.round(30*scene[3]/scene[4])
   for(let j=0;j<n;j++){
     draw(scene,j*scene[4]/30)
     if(!child.stdin.write(canvas.data()))await once(child.stdin,'drain')
     count++
   }
 }
 child.stdin.end()
 if((await done)[0]!==0)throw Error('Video encode failed')
 console.log(dest,count)
}
main().catch(e=>{console.error(e);process.exitCode=1})
