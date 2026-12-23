// Same pose, camera and clock in both views. Toggle only arm gain.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {once}=require('node:events'),{spawn}=require('node:child_process')
const {createCanvas,GlobalFonts}=require('@napi-rs/canvas')
const current=require('./b-local.cjs'),{root}=current
const version=require('./package.json').version,out=process.env.QG_PREVIEW||path.join(root,'Previews',version)
const fps=30
function encode(canvas,file){
 const cp=spawn(process.env.FFMPEG||'ffmpeg',['-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgba','-s',canvas.width+'x'+canvas.height,'-r',String(fps),'-i','-','-an','-c:v','libx264','-crf','15','-threads','2','-pix_fmt','yuv420p','-preset','veryfast','-movflags','+faststart',path.join(out,file)],{windowsHide:true,stdio:['pipe','ignore','inherit']})
 const done=once(cp,'close')
 return {async write(){if(!cp.stdin.write(canvas.data()))await once(cp.stdin,'drain')},
   async close(){cp.stdin.end();assert.equal((await done)[0],0)}}
}
async function main(){
 const {rig,meta,ctl,imgs}=await current.read()
 const scene=require('./scene.js')(rig,meta,imgs)
 const player=ctl.player('wave')
 const panels=[0,1].map(()=>createCanvas(960,1440))
 const contexts=panels.map(c=>{const g=c.getContext('2d');g.scale(2,2);return g})
 const sheet=createCanvas(1540,864),g=sheet.getContext('2d')
 const font='C:/Windows/Fonts/msyh.ttc'
 if(fs.existsSync(font))GlobalFonts.registerFromPath(font,'StudioText')
 function label(t,x,y,size,color='#59334a',align='left'){
   g.textAlign=align;g.fillStyle=color;g.font='bold '+size+'px StudioText';g.fillText(t,x,y)
 }
 fs.mkdirSync(out,{recursive:true})
 const writers=[encode(panels[1],'七宫V'+version+'_手臂随动.mp4'),encode(sheet,'手臂随动_同帧对照.mp4')]
 const clips=[['wave',99,'挥手','观察垂在身侧的手臂，手腕和手指比手肘稍晚停下。'],
   ['nod',42,'点头','肩膀下沉时，指尖轻轻跟随。'],
   ['tilt',45,'歪头','身体改变重心，空闲的手自然回摆。'],
   ['listen',61,'倾听','手掌靠近耳边时，接触动作接管手臂。'],
   ['idle',53,'回到待机','手臂落下，回到放松的姿势。']]
 const stills=new Map([[25,'挥手'],[115,'点头'],[231,'倾听'],[290,'待机']])
 let k=0
 try{
 for(const [id,n,title,sub]of clips){
   if(k)player.play(id)
   for(let f=0;f<n;f++,k++){
     const raw=player.sample()
     const poses=contexts.map((ctx,i)=>scene(ctx,ctl.decorate(raw,player.elapsed,
       {armFollow:!!i,wind:1,breeze:.22,blink:true,breath:true}),{backdrop:'dawn'}))
     const [x,y]=poses[0].left[2]
     const left=Math.min(245,Math.max(160,x-112)),top=Math.min(193,Math.max(76,y-128))
     g.fillStyle='#fff9f6';g.fillRect(0,0,sheet.width,sheet.height)
     label('七宫   /   手臂随动',24,48,29)
     label(title,770,46,23,'#973658','center')
     label((k/fps).toFixed(2)+' s    /    10 s',1516,45,20,'#816070','right')
     g.drawImage(panels[1],24,72,480,720)
     for(const [i,plate] of panels.entries()){
       const x0=524+504*i,color=i?'#993754':'#79566a'
       g.drawImage(plate,2*left,2*top,400,496,x0,72,488,605)
       label(i?'开启随动':'关闭随动',x0+244,722,25,color,'center')
       label('腕角  '+poses[i].armLimits.L.wrist.toFixed(1)+'°',x0+244,760,19,'#816070','center')
     }
     label('V'+version,24,832,20,'#943453')
     label(sub,524,822,21)
     g.fillStyle='#ebdadd';g.fillRect(24,849,1492,4)
     g.fillStyle='#a03961';g.fillRect(24,849,1492*(k+1)/300,4)
     if(stills.has(k))fs.writeFileSync(path.join(out,'手臂随动_'+stills.get(k)+'.png'),sheet.toBuffer('image/png'))
     for(const writer of writers)await writer.write()
     player.advance(1/fps)
   }
 }
 }finally{await Promise.all(writers.map(w=>w.close()))}
 assert.equal(k,300);console.log({frames:k,seconds:k/fps})
}
main().catch(e=>{console.error(e);process.exitCode=1})
