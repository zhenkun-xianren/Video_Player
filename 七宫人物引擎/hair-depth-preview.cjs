// Silent hair depth demonstration. Both views share the exact live pose.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {spawn}=require('node:child_process'),{once}=require('node:events')
const {createCanvas,GlobalFonts}=require('@napi-rs/canvas')
const {root,read}=require('./b-local.cjs'),kit=require('./action-kit.js')
const version=require('./package.json').version,folder=path.join(root,'Previews',version)
async function main(){
 const {meta,lib,rig,imgs}=await read()
 const pack=require('./hair-depth-examples.json')
 const {model,engine}=kit.install(rig,meta,lib,pack)
 const scene=require('./scene.js')(rig,model,imgs)
 const font='C:/Windows/Fonts/msyh.ttc'
 if(fs.existsSync(font))GlobalFonts.registerFromPath(font,'StudioText')
 fs.mkdirSync(folder,{recursive:true})
 const output=path.join(folder,'发束遮挡_手臂穿过侧发.mp4')
 const frame=createCanvas(1200,1024),g=frame.getContext('2d'),fps=30
 const still=process.argv.includes('--still')
 const proc=!still&&spawn(process.env.FFMPEG||'ffmpeg',['-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgba','-s','1200x1024','-r',String(fps),'-i','-','-an','-c:v','libx264','-crf','15','-pix_fmt','yuv420p','-preset','veryfast','-movflags','+faststart',output],{windowsHide:true,stdio:['pipe','ignore','inherit']})
 const done=!still&&once(proc,'close')
 function text(s,x,y,size,color='#452537',align='left'){
   g.textAlign=align;g.font='bold '+size+'px StudioText';g.fillStyle=color;g.fillText(s,x,y)
 }
 let count=0
 for(const [i,a]of pack.actions.entries()){
   const n=Math.round(fps*a.duration)
   const hero=Math.round(fps*[2.38,1.53,2.66][i])
   for(let k=0;k<n;k++,count++){
     if(still&&k!==hero)continue
     const t=k/fps,time=count/fps
     g.fillStyle='#fffbf9';g.fillRect(0,0,1200,1024)
     text(a.title,26,45,30);text('发束遮挡    /    V'+version+'       0'+(i+1)+'   /   03',1172,44,19,'#92355b','right')
     const p=engine.decorate(engine.pose(a.id,t),time,{wind:1,breeze:.38,air:time,articulation:[0,0,0]})
     const key=i===1?'R':'L'
     let depth
     for(let col=0;col<2;col++){
       const x=24+584*col
       text(col?'当前  ·  接触期间保持前后顺序':'对照  ·  手臂始终在发前',x+2,82,19,col?'#983256':'#775966')
       g.save();g.beginPath();g.rect(x,97,568,852);g.clip()
       g.translate(x,97)
       const width=284
       g.scale(568/width,568/width);g.translate(-[182,32,194][i],-14)
       const params=col?p:{...p,curlOrder:null,hairDepthR:-1,hairDepthL:-1}
       depth=scene(g,params,{backdrop:'dawn'}).hairDepth[key]
       g.restore()
     }
     text('同一姿势与风场    /    '+t.toFixed(2)+' s',26,990,19,'#775966')
     text((key==='R'?'右臂':'左臂')+'目标 · '+(depth>.68?'发后':depth>.06?'发束间':'发前'),610,990,20,'#933457')
     g.fillStyle='#f0dee6';g.fillRect(765,979,334,7)
     g.fillStyle='#ad3f67';g.fillRect(765,979,334*depth,7)
     text(Math.round(depth*100)+'%',1172,990,18,'#933457','right')
     g.fillStyle='#f4dee6';g.fillRect(24,1011,1152,4)
     g.fillStyle='#a23562';g.fillRect(24,1011,1152*(k+1)/n,4)
     if(k===hero)fs.writeFileSync(path.join(folder,'发束遮挡_'+a.id+'.png'),frame.toBuffer('image/png'))
     if(!still&&!proc.stdin.write(frame.data()))await once(proc.stdin,'drain')
   }
 }
 if(still)return
 proc.stdin.end();assert.equal((await done)[0],0);console.log(output,count)
}
main().catch(e=>{console.error(e);process.exitCode=1})
