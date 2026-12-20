// Silent front/rear demonstration. Both views share the exact live pose.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {spawn}=require('node:child_process'),{once}=require('node:events')
const {createCanvas,GlobalFonts}=require('@napi-rs/canvas')
const {root,read}=require('./b-local.cjs'),kit=require('./action-kit.js')
const version=require('./package.json').version,folder=path.join(root,'Previews',version)
async function main(){
 const {meta,lib,rig,imgs}=await read()
 const pack=require('./depth-examples.json')
 const {model,engine}=kit.install(rig,meta,lib,pack)
 const scene=require('./scene.js')(rig,model,imgs)
 const font='C:/Windows/Fonts/msyh.ttc'
 if(fs.existsSync(font))GlobalFonts.registerFromPath(font,'StudioText')
 fs.mkdirSync(folder,{recursive:true})
 const output=path.join(folder,'前后遮挡_背手与挥手.mp4')
 const frame=createCanvas(1200,1024),g=frame.getContext('2d'),fps=30
 const proc=spawn(process.env.FFMPEG||'ffmpeg',['-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgba','-s','1200x1024','-r',String(fps),'-i','-','-an','-c:v','libx264','-crf','15','-pix_fmt','yuv420p','-preset','veryfast','-movflags','+faststart',output],{windowsHide:true,stdio:['pipe','ignore','inherit']})
 const done=once(proc,'close')
 function text(s,x,y,size,color='#452537',align='left'){
   g.textAlign=align;g.font='bold '+size+'px StudioText';g.fillStyle=color;g.fillText(s,x,y)
 }
 let count=0
 for(const [i,a]of pack.actions.entries()){
   const n=Math.round(fps*a.duration)
   for(let k=0;k<n;k++,count++){
     const t=k/fps,time=count/fps
     g.fillStyle='#fffbf9';g.fillRect(0,0,1200,1024)
     text(a.title,26,45,30);text('前后遮挡    /    V'+version+'       0'+(i+1)+'   /   03',1172,44,19,'#92355b','right')
     const p=engine.decorate(engine.pose(a.id,t),time,{wind:1,breeze:.38,air:time,articulation:[0,0,0]})
     let depth
     for(let col=0;col<2;col++){
       const x=24+584*col
       text(col?'手臂特写':'全身',x+2,82,19,col?'#983256':'#775966')
       g.save();g.beginPath();g.rect(x,97,568,852);g.clip()
       g.translate(x,97)
       const width=col?(i===2?390:358):480
       g.scale(568/width,568/width);g.translate(-240+width/2,0)
       depth=scene(g,p,{backdrop:'dawn'}).armDepth
       g.restore()
     }
     for(const [j,key]of ['R','L'].entries()){
       const x=24+j*584,d=depth[key],color=j?'#346a77':'#933457'
       text((j?'左臂':'右臂')+'  ·  '+(d>.8?'身后':d>.55?'腰侧':d>.29?'身侧':'身前'),x+1,990,20,color)
       g.fillStyle='#eee2e5';g.fillRect(x+154,979,338,7)
       g.fillStyle=color;g.fillRect(x+154,979,d*338,7)
       text(Math.round(d*100)+'%',x+565,990,18,color,'right')
     }
     g.fillStyle='#f4dee6';g.fillRect(24,1011,1152,4)
     g.fillStyle='#a23562';g.fillRect(24,1011,1152*(k+1)/n,4)
     if(k===Math.round(fps*a.duration*.47))fs.writeFileSync(path.join(folder,'前后遮挡_'+a.id+'.png'),frame.toBuffer('image/png'))
     if(!proc.stdin.write(frame.data()))await once(proc.stdin,'drain')
   }
 }
 proc.stdin.end();assert.equal((await done)[0],0);console.log(output,count)
}
main().catch(e=>{console.error(e);process.exitCode=1})
