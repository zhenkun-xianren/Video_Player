// Record the same JSON packs the workshop imports, at normal speed.
const fs=require('node:fs'),path=require('node:path')
const {spawn}=require('node:child_process'),{once}=require('node:events')
const {createCanvas,GlobalFonts}=require('@napi-rs/canvas')
const {read,root}=require('./b-local.cjs'),kit=require('./action-kit.js')
const version=require('./package.json').version,out=path.join(root,'Previews',version)
async function main(){
 const {meta,lib,rig,imgs}=await read()
 const examples=require('./action-examples.json'),template=require('./action-template.json')
 const base=kit.install(rig,meta,lib,examples)
 const loaded=kit.install(rig,base.model,base.lib,template)
 const {model,engine}=loaded,order=[...base.ids,...loaded.ids]
 const scene=require('./scene.js')(rig,model,imgs)
 const fps=30,size=2,c=createCanvas(1100,900),g=c.getContext('2d')
 const stage=createCanvas(480*size,720*size),s=stage.getContext('2d')
 s.scale(size,size)
 const font='C:/Windows/Fonts/msyh.ttc'
 if(fs.existsSync(font))GlobalFonts.registerFromPath(font,'StudioText')
 const text=(value,x,y,size,color,bold=false)=>{
   g.fillStyle=color;g.font=(bold?'bold ':'')+size+'px StudioText';g.fillText(value,x,y)
 }
 fs.mkdirSync(out,{recursive:true})
 const file=path.join(out,'动作扩展_配置示例.mp4')
 const child=spawn(process.env.FFMPEG||'ffmpeg',['-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgba','-s','1100x900','-r',String(fps),'-i','-','-an','-c:v','libx264','-pix_fmt','yuv420p','-crf','15','-preset','veryfast','-movflags','+faststart',file],{windowsHide:true,stdio:['pipe','ignore','inherit']})
 const done=once(child,'close')
 let frame=0
 const pointNames={index:'食指',thumb:'拇指',palm:'掌心',ring:'无名指',little:'小指',middle:'中指'}
 for(const [i,id]of order.entries()){
   const a=loaded.lib.actions[id],n=Math.round(a.duration*fps)
   const def=[...examples.actions,...template.actions].find(row=>row.id===id)
   const named=def.contacts?.[0]
   const centre=named?(named.hand==='R'?[214,192]:[294,142]):[247,158]
   const span=named?176:306
   for(let f=0;f<n;f++,frame++){
     const age=f/fps,t=frame/fps
     const p=engine.decorate(engine.pose(id,age),t,{wind:1,breeze:.46,air:t})
     const q=scene(s,p,{backdrop:'dawn'})
     g.fillStyle='#fff9f6';g.fillRect(0,0,c.width,c.height)
     g.imageSmoothingQuality='high'
     g.drawImage(stage,20,18,540,810)
     g.drawImage(stage,(centre[0]-span/2)*size,(centre[1]-span/2)*size,span*size,span*size,593,163,476,476)
     text('七宫动作工坊     /     V'+version,593,57,20,'#963352',true)
     text(String(i+1).padStart(2,'0')+'     '+a.title,593,117,36,'#432438',true)
     const label=named?(named.hand==='R'?'右手':'左手')+' · '+pointNames[named.point]+'     →     '+named.target:'组合    /    '+def.clips.map(v=>loaded.lib.actions[v.action].title).join('  +  ')
     text(label,593,697,22,'#40273b',true)
     text(i===order.length-1?'从独立 JSON 模板导入':def.clips?.length>1?'顺序复用前两个动作':def.clips?'在已有动作上添加接触目标':'关节关键帧与接触目标联动',593,743,21,'#806676')
     const contact=q.actionContacts[0]
     text(contact?'接触权重    '+Math.round(contact.amount*100)+'%':'接触权重    0%',593,796,19,'#953854')
     text(age.toFixed(2)+'  /  '+a.duration.toFixed(2)+' s',920,796,17,'#806676')
     for(let j=0;j<order.length;j++){
       const w=1060/order.length
       g.fillStyle='#eedade';g.fillRect(20+w*j,859,w-6,7)
       g.fillStyle='#9e345c';g.fillRect(20+w*j,859,(w-6)*(j<i?1:j===i?(f+1)/n:0),7)
     }
     if(f===Math.round((named?named.keys[1][0]:1.1)*fps))
       fs.writeFileSync(path.join(out,'扩展动作_'+id+'.png'),c.toBuffer('image/png'))
     if(!child.stdin.write(c.data()))await once(child.stdin,'drain')
   }
 }
 child.stdin.end()
 if((await done)[0])throw Error('Video encoding failed')
 console.log(file,frame)
}
main().catch(error=>{console.error(error);process.exitCode=1})
