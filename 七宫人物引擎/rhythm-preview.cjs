const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {spawn}=require('node:child_process'),{once}=require('node:events')
const {createCanvas,GlobalFonts}=require('@napi-rs/canvas')
const {read,root}=require('./b-local.cjs'),kit=require('./action-kit.js')
const motion=require('./posture-examples.json')
const version=require('./package.json').version,folder=path.join(root,'Previews',version)
async function main(){
 const {meta,lib,rig,imgs}=await read()
 const pack=structuredClone(require('./spatial-examples.json'))
 const shots=[
   ['aimLow','natural','自然','留意肩膀带动手臂，指尖准时停在低处'],
   ['aimR','brisk','轻快','起手提早发力，靠近目标时减速'],
   ['offerStage','soft','舒缓','双手柔和展开，手腕和指尖稍后跟上'],
   ['turnBow','natural','自然','先转头，再移重心，行礼后站稳']
 ].map(([id,rhythm,label,caption])=>({
   ...[...pack.actions,...motion.actions].find(a=>a.id===id),rhythm,label,caption
 }))
 pack.actions=shots.flatMap(({label,caption,...a})=>[{...a,id:a.id+'Old',rhythm:'original'},a])
 const {model,engine}=kit.install(rig,meta,lib,pack)
 const scene=require('./scene.js')(rig,model,imgs)
 const font='C:/Windows/Fonts/msyh.ttc'
 if(fs.existsSync(font))GlobalFonts.registerFromPath(font,'StudioText')
 fs.mkdirSync(folder,{recursive:true})
 const output=path.join(folder,'动作节奏_原版与三种新节奏对照.mp4')
 const frame=createCanvas(1200,1024),g=frame.getContext('2d'),fps=30
 const proc=spawn(process.env.FFMPEG||'ffmpeg',['-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgba','-s','1200x1024','-r',String(fps),'-i','-','-an','-c:v','libx264','-crf','15','-pix_fmt','yuv420p','-preset','veryfast','-movflags','+faststart',output],{windowsHide:true,stdio:['pipe','ignore','inherit']})
 const done=once(proc,'close')
 function text(s,x,y,size,color='#452537',align='left'){
   g.textAlign=align;g.font='bold '+size+'px StudioText';g.fillStyle=color;g.fillText(s,x,y)
 }
 let count=0
 for(const [i,a]of shots.entries()){
   const n=Math.round(fps*a.duration)
   for(let k=0;k<n;k++,count++){
     const t=k/fps,time=count/fps
     g.fillStyle='#fffbf9';g.fillRect(0,0,1200,1024)
     text(a.title,26,47,30);text('动作节奏    /    V'+version+'       0'+(i+1)+'   /   04',1172,45,19,'#92355b','right')
     for(let col=0;col<2;col++){
       const x=24+584*col
       const label=col?a.label+'    /    关节错时与重心跟随':'原节奏    /    V0.7.15'
       text(label,x+2,86,20,col?'#983256':'#775966')
       const id=!col?a.id+'Old':a.id
       const p=engine.decorate(engine.pose(id,t),time,{wind:1,breeze:.38,air:time,articulation:[0,0,0]})
       g.save();g.translate(x,102);g.scale(568/480,568/480)
       g.beginPath();g.rect(0,0,480,720);g.clip()
       scene(g,p,{backdrop:'dawn'})
       g.restore()
     }
     text(a.caption,26,995,22)
     text(t.toFixed(2)+'  /  '+a.duration.toFixed(2)+' s',1172,995,19,'#83516b','right')
     g.fillStyle='#f4dee6';g.fillRect(24,1012,1152,4)
     g.fillStyle='#a23562';g.fillRect(24,1012,1152*(k+1)/n,4)
     if(k===Math.round(fps*a.duration*.205))fs.writeFileSync(path.join(folder,'动作节奏_'+a.id+'.png'),frame.toBuffer('image/png'))
     if(!proc.stdin.write(frame.data()))await once(proc.stdin,'drain')
   }
 }
 proc.stdin.end();assert.equal((await done)[0],0)
 console.log(output,count)
}
main().catch(e=>{console.error(e);process.exitCode=1})
