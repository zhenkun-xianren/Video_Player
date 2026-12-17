const {read,root}=require('./local.cjs'),fs=require('node:fs'),path=require('node:path')
const {createCanvas,GlobalFonts}=require('@napi-rs/canvas')
const {spawn}=require('node:child_process'),{once}=require('node:events')
const output=path.join(root,'Previews',require('./package.json').version)
const font='C:/Windows/Fonts/msyh.ttc'
if(fs.existsSync(font))GlobalFonts.registerFromPath(font,'StudioText')
async function main(){
 const {rig,ctl,meta,imgs}=await read()
 fs.mkdirSync(output,{recursive:true})
 const dest=path.join(output,'衣料碰撞_开关对照.mp4')
 const canvas=createCanvas(1280,740),g=canvas.getContext('2d')
 const background=g.createLinearGradient(0,72,0,730)
 background.addColorStop(0,'#e8e2ee');background.addColorStop(1,'#ffede5')
 const scenes=[
   ['挥手','demo',3.8,3,1,1.78,182,222,'看画面左侧，肘部抬起时，围巾向外让开'],
   ['短围巾','demo',4.17,1.6,.5,3.23,120,252,'肘部靠近时挤压短围巾，收回时布料稍晚回落'],
   ['袖口与裙摆','demo',7.9,1.9,.5,3.8,166,328,'注意前臂下方的裙褶，袖口靠近后裙边向内收起'],
   ['长围巾','demo',4.02,.95,.5,3.72,344,366,'看裙边与围巾之间的空隙，转身时两侧分担挤压'],
   ['极限测试','stress',0,2.4,1,3.08,298,454,'仅供测试，刻意将围巾甩向腿部，观察末端与长袜间的距离']
 ]
 function draw(scene,age){
   const [title,id,start,duration,rate,scale,cx,cy,note]=scene
   g.fillStyle='#fffbf9';g.fillRect(0,0,1280,740)
   for(const i of [0,1]){
     const x=640*i,t=start+age
     const a=Math.sin(Math.PI*t/duration)
     const p=id==='stress'?
       {...ctl.pose('idle',0),lean:19*a,scarf:5*a,fabric:[0,2*a,0,0,0,3*a],collision:!!i}:
       ctl.decorate(ctl.pose(id,t),t,{collision:!!i})
     g.fillStyle=i?'#94294f':'#685268';g.font='bold 24px StudioText';g.fillText(i?'碰撞开启':'碰撞关闭',x+24,45)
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
 for(const [index,age,name]of [[1,.87,'肘部与短围巾'],[2,.51,'袖口与裙摆'],[3,.32,'裙边与长围巾'],[4,1.2,'极限姿势测试']]){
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
