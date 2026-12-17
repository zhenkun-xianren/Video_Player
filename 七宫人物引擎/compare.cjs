const {read,root}=require('./local.cjs'),fs=require('node:fs'),path=require('node:path')
const {createCanvas,GlobalFonts}=require('@napi-rs/canvas')
const {spawn}=require('node:child_process'),{once}=require('node:events')
const output=path.join(root,'Previews',require('./package.json').version)
const font='C:/Windows/Fonts/msyh.ttc'
if(fs.existsSync(font))GlobalFonts.registerFromPath(font,'StudioText')
async function main(){
 if(!process.argv[2])throw Error('Provide V0.5.6 source directory')
 const sessions=await Promise.all([require(path.resolve(process.argv[2],'local.cjs')).read(),read()])
 const stages=sessions.map(({rig,meta,imgs})=>require('./scene.js')(rig,meta,imgs))
 fs.mkdirSync(output,{recursive:true})
 const dest=path.join(output,'抬臂与袖口_新旧对照.mp4')
 const canvas=createCanvas(1280,740),g=canvas.getContext('2d')
 const background=g.createLinearGradient(0,72,0,730)
 background.addColorStop(0,'#e8e2ee');background.addColorStop(1,'#ffede5')
 const scenes=[
   ['抬指引导',7.64,2.6,1,2.12,321,195,'看画面右侧的抬臂和收手。两栏保留同样的手势和动作时间'],
   ['肘弯特写',8.35,1.4,.5,3.66,352,224,'看披肩下沿和肘部，袖管从褶边下面伸出，弯肘时布褶连续'],
   ['双手摊开',.38,2.95,.5,2.74,346,214,'看手掌翻转时的袖口和披肩金边'],
   ['收回扶领',10.9,2.7,1,2.44,326,206,'收手时，披肩和袖口随手臂回到原位']
 ]
 function draw(scene,age){
   const [title,start,duration,rate,scale,cx,cy,note]=scene
   g.fillStyle='#fffbf9';g.fillRect(0,0,1280,740)
   for(const i of [0,1]){
     const x=640*i,t=start+age
     const {ctl}=sessions[i]
     const p=ctl.decorate(ctl.pose('demo',t),t)
     g.fillStyle=i?'#94294f':'#685268';g.font='bold 24px StudioText';g.fillText(i?'V0.5.7':'V0.5.6',x+24,45)
     g.font='23px StudioText';g.fillText(title,x+170,44)
     g.font='21px Consolas';g.fillText(t.toFixed(2)+' s',x+500,45)
     g.save()
     g.beginPath();g.rect(x+4,69,632,610);g.clip()
     g.fillStyle=background;g.fillRect(x,69,640,610)
     g.translate(x+320,374)
     g.scale(scale,scale);g.translate(-cx,-cy)
     g.imageSmoothingQuality='high'
     stages[i](g,p,{backdrop:'dawn'})
     g.restore()
   }
   g.fillStyle='#6c4a5e';g.font='20px StudioText'
   g.fillText(note,26,717)
   g.fillStyle='#922952';g.font='bold 22px Arial';g.fillText(rate+'×',1165,717)
   g.fillRect(0,734,1280*age/duration,6)
 }
 for(const [index,age,name]of [[1,.75,'抬臂对照_9.10秒'],[2,1.02,'摊手对照'],[3,1.28,'收手对照']]){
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
