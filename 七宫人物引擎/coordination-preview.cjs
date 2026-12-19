// Compare the same timed targets with coordination disabled/enabled,
// then show two reusable posture tracks with a solved skeleton overlay.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {spawn}=require('node:child_process'),{once}=require('node:events')
const {createCanvas,GlobalFonts}=require('@napi-rs/canvas')
const {read,root}=require('./b-local.cjs'),kit=require('./action-kit.js')
const motion=require('./posture-examples.json'),coord=require('./coordination.js')
const version=require('./package.json').version,folder=path.join(root,'Previews',version)
async function main(){
 const {meta,lib,rig,imgs}=await read()
 const pack=structuredClone(require('./spatial-examples.json'))
 const reaches=['aimR','aimL','aimLow'].map(id=>pack.actions.find(a=>a.id===id))
 const old=structuredClone(reaches)
 for(const a of old){a.id+='Old';for(const c of a.contacts)c.follow='off'}
 pack.actions=[...reaches,...old,...motion.actions]
 const {model,engine}=kit.install(rig,meta,lib,pack)
 const scene=require('./scene.js')(rig,model,imgs)
 const font='C:/Windows/Fonts/msyh.ttc'
 if(fs.existsSync(font))GlobalFonts.registerFromPath(font,'StudioText')
 fs.mkdirSync(folder,{recursive:true})
 const output=path.join(folder,'全身联动_前后对照与动作演示.mp4')
 const frame=createCanvas(1200,1024),g=frame.getContext('2d'),fps=30
 const proc=spawn(process.env.FFMPEG||'ffmpeg',['-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgba','-s','1200x1024','-r',String(fps),'-i','-','-an','-c:v','libx264','-crf','15','-pix_fmt','yuv420p','-preset','veryfast','-movflags','+faststart',output],{windowsHide:true,stdio:['pipe','ignore','inherit']})
 const done=once(proc,'close')
 function text(s,x,y,size,color='#452537',align='left'){
   g.textAlign=align;g.font='bold '+size+'px StudioText';g.fillStyle=color;g.fillText(s,x,y)
 }
 const shots=[...reaches,...motion.actions]
 const captions=['视线先移向落点，头颈和重心跟随','换到另一侧，支撑腿跟着改变','低处伸手时，俯身并屈膝','先侧转，再俯身，起身后回正','将转身叠加到已有引导手势']
 let count=0
 for(const [i,a]of shots.entries()){
   const compare=i<reaches.length,n=Math.round(fps*a.duration)
   for(let k=0;k<n;k++,count++){
     const t=k/fps,time=count/fps
     g.fillStyle='#fffbf9';g.fillRect(0,0,1200,1024)
     text(a.title,26,47,30);text('全身联动    /    V'+version+'       0'+(i+1)+'   /   05',1172,45,19,'#92355b','right')
     for(let col=0;col<2;col++){
       const x=24+584*col
       const label=compare?(col?'全身随动':'旧版姿态'):(col?'骨架与支撑脚':'动作预览')
       text(label,x+2,86,20,col?'#983256':'#775966')
       const id=compare&&!col?a.id+'Old':a.id
       const p=engine.decorate(engine.pose(id,t),time,{wind:1,breeze:.38,air:time,articulation:[0,0,0]})
       g.save();g.translate(x,102);g.scale(568/480,568/480)
       g.beginPath();g.rect(0,0,480,720);g.clip()
       const q=scene(g,p,{backdrop:'dawn'})
       if(!compare&&col)coord.guides(g,rig,model,q)
       g.restore()
     }
     text(captions[i],26,995,22)
     text(t.toFixed(2)+'  /  '+a.duration.toFixed(2)+' s',1172,995,19,'#83516b','right')
     g.fillStyle='#f4dee6';g.fillRect(24,1012,1152,4)
     g.fillStyle='#a23562';g.fillRect(24,1012,1152*(k+1)/n,4)
     if(k===Math.round(fps*a.duration*.50))fs.writeFileSync(path.join(folder,'全身联动_'+a.id+'.png'),frame.toBuffer('image/png'))
     if(!proc.stdin.write(frame.data()))await once(proc.stdin,'drain')
   }
 }
 proc.stdin.end();assert.equal((await done)[0],0)
 console.log(output,count)
}
main().catch(e=>{console.error(e);process.exitCode=1})
