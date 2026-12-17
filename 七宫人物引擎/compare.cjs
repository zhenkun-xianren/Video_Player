const {read,root}=require('./local.cjs'),fs=require('node:fs'),path=require('node:path')
const {createCanvas,GlobalFonts}=require('@napi-rs/canvas')
const {spawn}=require('node:child_process'),{once}=require('node:events')
const output=path.join(root,'Previews',require('./package.json').version)
const font='C:/Windows/Fonts/msyh.ttc'
if(fs.existsSync(font))GlobalFonts.registerFromPath(font,'StudioText')
async function main(){
 const {rig,ctl,meta,imgs}=await read()
 fs.mkdirSync(output,{recursive:true})
 const dest=path.join(output,'发束碰撞_开关对照.mp4')
 const canvas=createCanvas(1280,740),g=canvas.getContext('2d')
 const background=g.createLinearGradient(0,72,0,730)
 background.addColorStop(0,'#e8e2ee');background.addColorStop(1,'#ffede5')
 const scenes=[
   ['挥手',3.8,3,1,1.56,229,181,1,'只切换发束碰撞，两边都保留衣料碰撞、呼吸和自然风'],
   ['手臂与发梢',1.58,1.6,.5,3.14,345,204,1,'看画面右侧的下卷，前臂经过时轻抬，离开后回落'],
   ['肩膀与下卷',4.2,1.8,.5,3.14,145,191,1,'看画面左侧，挥手时靠近肩膀的发卷提起，脸和手保持原轨迹'],
   ['微风与围巾',5.15,1.25,.5,3.55,134,203,1.8,'两侧均为微风档，注意最外侧的发尾和围巾上沿'],
   ['点头收手',11.4,2.3,1,1.52,236,193,1,'点头收手时，看两侧发束如何先后回落']
 ]
 function draw(scene,age){
   const [title,start,duration,rate,scale,cx,cy,wind,note]=scene
   g.fillStyle='#fffbf9';g.fillRect(0,0,1280,740)
   for(const i of [0,1]){
     const x=640*i,t=start+age
     const p=ctl.decorate(ctl.pose('demo',t),t,{hairCollision:!!i,wind})
     g.fillStyle=i?'#94294f':'#685268';g.font='bold 24px StudioText';g.fillText(i?'发束碰撞开':'发束碰撞关',x+24,45)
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
 for(const [index,age,name]of [[1,.85,'手臂与发梢'],[2,.82,'肩膀与下卷'],[3,.56,'微风与围巾']]){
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
