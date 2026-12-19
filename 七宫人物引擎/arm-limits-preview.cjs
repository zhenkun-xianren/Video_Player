// The left panel always runs a separate V0.7.16 solver from the backup.
// Use the identical portable motion JSON, pose clock and scene on both sides.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {spawn}=require('node:child_process'),{once}=require('node:events')
const {createCanvas,GlobalFonts}=require('@napi-rs/canvas')
const {root}=require('./b-local.cjs')
const version=require('./package.json').version,folder=path.join(root,'Previews',version)
async function main(){
 const prior=path.resolve(process.argv[2]||path.join(root,'Work',version,'source-0716'))
 assert.equal(require(path.join(prior,'package.json')).version,'0.7.16')
 const pack=require('./arm-limits-examples.json'),shots=pack.actions
 const rigs=await Promise.all([prior,__dirname].map(async dir=>{
   const {meta,lib,rig,imgs}=await require(path.join(dir,'b-local.cjs')).read()
   const {model,engine}=require(path.join(dir,'action-kit.js')).install(rig,meta,lib,pack)
   return {engine,scene:require(path.join(dir,'scene.js'))(rig,model,imgs)}
 }))
 const captions=['屈肘接近上限时提前减速，避免前臂折回上臂。','手腕随前臂转动，手指与袖口仍然连在一起。','伸直时停在肘关节边界，避免手臂向反方向弯曲。']
 const font='C:/Windows/Fonts/msyh.ttc'
 if(fs.existsSync(font))GlobalFonts.registerFromPath(font,'StudioText')
 fs.mkdirSync(folder,{recursive:true})
 const output=path.join(folder,'关节保护_屈肘扭腕与反折对照.mp4')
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
     text(a.title,26,47,30);text('关节保护    /    V'+version+'       0'+(i+1)+'   /   03',1172,45,19,'#92355b','right')
     let change
     for(let col=0;col<2;col++){
       const x=24+584*col,{engine,scene}=rigs[col]
       text(col?'启用保护    /    V0.7.17':'原始曲线    /    V0.7.16',x+2,86,20,col?'#983256':'#775966')
       const p=engine.decorate(engine.pose(a.id,t),time,{wind:1,breeze:.38,air:time,articulation:[0,0,0]})
       g.save();g.beginPath();g.rect(x,102,568,852);g.clip()
       g.translate(x,102);g.scale(568/316,568/316);g.translate(-121,0)
       const q=scene(g,p,{backdrop:'dawn'})
       if(col)change=q.armLimits.L.changes.find(c=>c.key===(i===1?'wrist':'elbow'))
       g.restore()
     }
     if(change)for(let col=0;col<2;col++){
       const x=24+584*col,angle=col?change.after:change.before
       text((i===1?'腕偏角  ':'肘屈曲  ')+angle.toFixed(1)+'°',x+566,86,19,col?'#236c59':'#a04a2f','right')
     }
     text(captions[i],26,995,21)
     text(t.toFixed(2)+'  /  '+a.duration.toFixed(2)+' s',1172,995,19,'#83516b','right')
     g.fillStyle='#f4dee6';g.fillRect(24,1012,1152,4)
     g.fillStyle='#a23562';g.fillRect(24,1012,1152*(k+1)/n,4)
     if(k===Math.round(fps*a.duration*.49))fs.writeFileSync(path.join(folder,'关节保护_'+a.id+'.png'),frame.toBuffer('image/png'))
     if(!proc.stdin.write(frame.data()))await once(proc.stdin,'drain')
   }
 }
 proc.stdin.end();assert.equal((await done)[0],0)
 console.log(output,count)
}
main().catch(e=>{console.error(e);process.exitCode=1})
