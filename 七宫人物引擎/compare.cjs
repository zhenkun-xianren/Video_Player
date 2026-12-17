// Compare one action at a time. Use the same clock for the wave and nod.
// Only the last automatic blink is aligned by its own centre in each clip.
const {read,root}=require('./local.cjs'),fs=require('node:fs'),path=require('node:path')
const {createCanvas,GlobalFonts}=require('@napi-rs/canvas')
const {spawn}=require('node:child_process'),{once}=require('node:events')
const output=path.join(root,'Previews',require('./package.json').version)
const font='C:/Windows/Fonts/msyh.ttc'
if(fs.existsSync(font))GlobalFonts.registerFromPath(font,'StudioText')
async function main(){
 if(!process.argv[2])throw Error('Provide the V0.5.2 source directory')
 const sessions=await Promise.all([require(path.resolve(process.argv[2],'local.cjs')).read(),read()])
 fs.mkdirSync(output,{recursive:true})
 const dest=path.join(output,'挥手和眨眼_新旧对照.mp4')
 const canvas=createCanvas(1280,740),g=canvas.getContext('2d')
 const background=g.createLinearGradient(0,72,0,730)
 background.addColorStop(0,'#e8e2ee');background.addColorStop(1,'#ffede5')
 const scenes=[
   ['挥手',3.75,3.75,3.3,1],
   ['挥手',3.75,3.75,3.3,.5],
   ['点头闭眼',11.85,11.85,.75,.25],
   ['末次眨眼',15.41,14.43,.58,.25]
 ]
 function draw(scene,age,index){
   const [title,before,after,duration,rate]=scene
   g.fillStyle='#fffbf9';g.fillRect(0,0,1280,740)
   for(const [i,{rig,ctl,meta,imgs}] of sessions.entries()){
     const x=640*i,t=(i?after:before)+age
     const p=ctl.decorate(ctl.pose('demo',t),t)
     g.fillStyle=i?'#94294f':'#685268';g.font='bold 26px Arial';g.fillText(i?'V0.5.3':'V0.5.2',x+24,45)
     g.font='23px StudioText';g.fillText(title,x+170,44)
     g.font='21px Consolas';g.fillText(t.toFixed(2)+' s',x+500,45)
     g.save()
     g.beginPath();g.rect(x+4,69,632,610);g.clip()
     g.fillStyle=background;g.fillRect(x,69,640,610)
     g.translate(x+320,374)
     if(index<2){
       g.scale(1.53,1.53);g.translate(-221,-197)
     }else{
       g.scale(4.42,4.42);g.translate(-242,-109)
       const [a,b,c,d,u,v]=rig.solve(meta,p).head
       g.transform(a,-b,-c,d,-a*u-c*v,-b*u-d*v)
     }
     g.imageSmoothingQuality='high'
     rig.draw(g,meta,imgs,p)
     g.restore()
   }
   g.fillStyle='#6c4a5e';g.font='20px StudioText'
   g.fillText(index===3?'按最后一次闭眼的时刻对齐，时间取自各自的组合演示':'同一动作时间',26,717)
   g.fillStyle='#922952';g.font='bold 22px Arial';g.fillText(rate+'×',1165,717)
   g.fillRect(0,734,1280*age/duration,6)
 }
 for(const [index,age,name]of [[0,1.46,'挥手对照'],[3,.30,'眨眼对照']]){
   draw(scenes[index],age,index)
   fs.writeFileSync(path.join(output,name+'.png'),canvas.toBuffer('image/png'))
 }
 if(process.argv.includes('--sheet'))return
 const child=spawn(process.env.FFMPEG||'ffmpeg',['-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgba','-s','1280x740','-r','30','-i','-','-an','-vcodec','libx264','-pix_fmt','yuv420p','-crf','15','-preset','veryfast','-movflags','+faststart',dest],{windowsHide:true,stdio:['pipe','ignore','inherit']})
 const done=once(child,'close')
 let count=0
 for(const [i,scene]of scenes.entries()){
   const n=Math.round(30*scene[3]/scene[4])
   for(let j=0;j<n;j++){
     draw(scene,j*scene[4]/30,i)
     if(!child.stdin.write(canvas.data()))await once(child.stdin,'drain')
     count++
   }
 }
 child.stdin.end()
 if((await done)[0]!==0)throw Error('Video encode failed')
 console.log(dest,count)
}
main().catch(e=>{console.error(e);process.exitCode=1})
