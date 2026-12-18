const {read,root}=require('./local.cjs'),fs=require('node:fs'),path=require('node:path')
const {createCanvas,GlobalFonts}=require('@napi-rs/canvas')
const {spawn}=require('node:child_process'),{once}=require('node:events')
const output=path.join(root,'Previews',require('./package.json').version)
const font='C:/Windows/Fonts/msyh.ttc'
if(fs.existsSync(font))GlobalFonts.registerFromPath(font,'StudioText')
async function main(){
 if(!process.argv[2])throw Error('Provide V0.5.9 source directory')
 const sessions=await Promise.all([require(path.resolve(process.argv[2],'local.cjs')).read(),read()])
 const stages=sessions.map(({rig,meta,imgs})=>require('./scene.js')(rig,meta,imgs))
 fs.mkdirSync(output,{recursive:true})
 const dest=path.join(output,'圆润笑口_新旧对照.mp4')
 const canvas=createCanvas(1280,740),g=canvas.getContext('2d')
 const background=g.createLinearGradient(0,72,0,730)
 background.addColorStop(0,'#e8e2ee');background.addColorStop(1,'#ffede5')
 const scenes=[
   ['摊手说话',.63,1.8,1,1.85,242,124,'左侧是上一版，右侧是圆润笑口。两边的说话节奏相同，下方特写已固定头部位置'],
   ['起音与张口',.915,.48,.25,2.35,243,120,'嘴角随着张口逐渐放松，下缘展开成圆弧，保留上唇中间的小弯度'],
   ['收圆与放松',1.35,.56,.25,2.35,245,120,'小口转为圆口时嘴角向中间靠拢，随后回到微笑'],
   ['句尾收口',1.89,.46,.25,2.35,245,120,'收口时两边都回到原画中的微笑'],
   ['挥手说话',4.45,1.97,.5,1.76,236,134,'挥手时笑意更明显，观察上唇两侧与下缘的弧度'],
   ['双手确认',11,1.89,1,1.82,246,130,'最后一段恢复常速，两侧同步播放']
 ]
 function draw(scene,age){
   const [title,start,duration,rate,scale,cx,cy,note]=scene
   g.fillStyle='#fffbf9';g.fillRect(0,0,1280,740)
   for(const i of [0,1]){
     const x=640*i,t=start+age
     const {ctl}=sessions[i]
     const p=ctl.decorate(ctl.pose('demo',t),t)
     g.fillStyle=i?'#94294f':'#685268';g.font='bold 24px StudioText';g.fillText(i?'V0.5.10':'V0.5.9',x+24,45)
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
     // Stabilize the magnified mouth region in the skull frame. Both crops
     // come from the same rendered sample, including jaw motion.
     const [a,b,c,d,u,v]=frame.head
     g.save()
     g.beginPath();g.rect(x+4,468,632,211);g.clip()
     g.translate(x+320,573.5)
     g.scale(7.45,7.45);g.translate(-246,-137)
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
 for(const [index,age,name]of [[1,.225,'圆润笑口'],[1,.112,'张口过程'],[4,.45,'挥手笑口'],[2,.207,'圆口对照'],[3,.225,'句尾收口']]){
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
