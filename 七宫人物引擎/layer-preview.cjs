// A deterministic preview of the same pack that drives the editor.
const {read,root}=require('./b-local.cjs'),kit=require('./action-kit.js')
const {labels}=require('./action-layers.js'),pack=require('./layer-examples.json')
const {createCanvas,GlobalFonts}=require('@napi-rs/canvas')
const {spawn}=require('node:child_process'),{once}=require('node:events')
const path=require('node:path'),fs=require('node:fs')
const version=require('./package.json').version,out=path.join(root,'Previews',version)
async function main(){
 const {meta,lib,rig,imgs}=await read()
 const result=kit.install(rig,meta,lib,pack)
 const scene=require('./scene.js')(rig,result.model,imgs)
 const font='C:/Windows/Fonts/msyh.ttc'
 if(fs.existsSync(font))GlobalFonts.registerFromPath(font,'StudioText')
 const c=createCanvas(1280,900),g=c.getContext('2d'),fps=30
 const colors=['#bd476c','#8c659b','#bd763d','#337e80','#536ea1','#a7435a']
 function text(str,x,y,size,color='#402437',bold=false,align='left'){
   g.textAlign=align;g.font=(bold?'bold ':'')+size+'px StudioText';g.fillStyle=color;g.fillText(str,x,y)
 }
 fs.mkdirSync(out,{recursive:true})
 const file=path.join(out,'分区组合_全身与时间轴.mp4')
 const child=spawn(process.env.FFMPEG||'ffmpeg',['-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgba','-s','1280x900','-r',String(fps),'-i','-','-an','-c:v','libx264','-crf','15','-pix_fmt','yuv420p','-preset','veryfast','-movflags','+faststart',file],{windowsHide:true,stdio:['pipe','ignore','inherit']})
 const done=once(child,'close')
 let frame=0
 for(const [i,a]of pack.actions.entries()){
   const n=Math.round(fps*a.duration)
   const rows=Object.entries(labels).map(([zone,name])=>[name,a.clips.find(c=>c.zones.includes(zone))])
   for(let f=0;f<n;f++,frame++){
     const t=f/fps
     const raw=result.engine.pose(a.id,t)
     const p=result.engine.decorate(raw,frame/fps,{wind:1,breeze:.48,air:frame/fps,articulation:[0,0,0]})
     g.fillStyle='#fffaf8';g.fillRect(0,0,1280,900)
     g.save();g.translate(20,18);g.scale(1.2,1.2)
     g.beginPath();g.rect(0,0,480,720);g.clip()
     scene(g,p,{backdrop:'dawn'});g.restore()
     text('七宫动作工坊    /    V'+version,649,75,21,'#903153',true)
     text('分区组合     '+(i+1)+' / '+pack.actions.length,1227,75,19,'#8c6978',false,'right')
     text(a.title,648,157,44,'#382335',true)
     text(t.toFixed(2)+'  /  '+a.duration.toFixed(2)+' s',1227,152,21,'#8b6577',false,'right')
     for(const [j,[name,clip]]of rows.entries()){
       const y=231+j*91
       const live=clip&&t>=clip.at&&t<clip.at+clip.span
       text(name,649,y,20,'#775c6d')
       text(clip?lib.actions[clip.action].title:'保持自然',1227,y,22,live?colors[j]:'#836f79',true,'right')
       g.fillStyle='#eee3e6';g.fillRect(650,y+18,577,9)
       if(clip){
         const x=650+577*clip.at/a.duration,w=577*clip.span/a.duration
         g.fillStyle=colors[j];g.globalAlpha=.36;g.fillRect(x,y+18,w,9);g.globalAlpha=1
         const length=Math.max(0,Math.min(1,(t-clip.at)/clip.span))
         g.fillRect(x,y+18,length*w,9)
       }
       g.fillStyle='#5b1f3e';g.fillRect(649+577*t/a.duration,y+14,3,17)
     }
     text('左右以人物自身为准',649,808,18,'#896f80')
     text('动作来源与播放进度',1227,808,18,'#896f80',false,'right')
     if(f===Math.round(n*.44))fs.writeFileSync(path.join(out,'分区_'+a.id+'.png'),c.toBuffer('image/png'))
     if(!child.stdin.write(c.data()))await once(child.stdin,'drain')
   }
 }
 child.stdin.end()
 if((await done)[0])throw Error('Video encoding failed')
 console.log(file,frame)
}
main().catch(e=>{console.error(e);process.exitCode=1})
