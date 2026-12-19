// Identical targets and camera in the two players. Only the full-body
// view and the bottom detail use the new reach solver.
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict')
const {createCanvas,GlobalFonts}=require('@napi-rs/canvas'),{spawn}=require('node:child_process'),{once}=require('node:events')
const {root}=require('./local.cjs'),version=require('./package.json').version
const folder=path.join(root,'Previews',version)
const full=require('./spatial-examples.json')
const low=full.actions.find(a=>a.id==='aimLow')
const mirror=structuredClone(low)
mirror.id='lowLeft';mirror.title='左手指向'
Object.assign(mirror.contacts[0],{hand:'L',target:'lowL'})
const pack={...full,anchors:{...full.anchors,lowL:{bone:'stage',at:[377,331]}},actions:[low,mirror]}
async function open(dir){
 const {rig,meta,lib,imgs}=await require(path.join(dir,'b-local.cjs')).read()
 const {model,engine}=require(path.join(dir,'action-kit.js')).install(rig,meta,lib,pack)
 const scene=require(path.join(dir,'scene.js'))(rig,model,imgs)
 const surface=createCanvas(960,1440),ctx=surface.getContext('2d');ctx.scale(2,2)
 return (id,t)=>{
   scene(ctx,engine.decorate(engine.pose(id,t),t,{wind:1,breeze:.34,air:t,articulation:[0,0,0]}),{backdrop:'dawn'})
   return surface
 }
}
async function main(){
 const old=path.resolve(process.argv[2]||path.join(root,'Work',version,'source-0714'))
 assert.equal(require(path.join(old,'package.json')).version,'0.7.14')
 const players=await Promise.all([open(old),open(__dirname)])
 const font='C:/Windows/Fonts/msyh.ttc'
 if(fs.existsSync(font))GlobalFonts.registerFromPath(font,'StudioText')
 fs.mkdirSync(folder,{recursive:true})
 const output=path.join(folder,'低位伸手_手臂姿势前后对照.mp4')
 const canvas=createCanvas(1240,1000),g=canvas.getContext('2d')
 const proc=spawn(process.env.FFMPEG||'ffmpeg',['-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgba','-s','1240x1000','-r','30','-i','-','-an','-c:v','libx264','-crf','15','-pix_fmt','yuv420p','-preset','veryfast','-movflags','+faststart',output],{windowsHide:true,stdio:['pipe','ignore','inherit']})
 const done=once(proc,'close')
 function label(str,x,y,size,color='#422736',align='left'){
   g.textAlign=align;g.font='bold '+size+'px StudioText';g.fillStyle=color;g.fillText(str,x,y)
 }
 let frames=0
 for(const [i,a]of pack.actions.entries()){
   const count=i?93:155
   for(let f=0;f<count;f++){
     const t=f/count*a.duration
     const [previous,current]=players.map(run=>run(a.id,t))
     g.fillStyle='#fffbf8';g.fillRect(0,0,1240,1000)
     label((i?'左手':'右手')+' · 低位指向',24,53,28)
     label(i?'正常速度':'0.6 倍速',597,52,18,'#875468','right')
     g.drawImage(current,24,80,574,861)
     for(const [j,surface]of [previous,current].entries()){
       const y=j?542:52,x=i?176:9
       label(j?'调整后     V'+version:'调整前     V0.7.14',626,y,22,j?'#9b2f57':'#786171')
       label(j?'肘部向外，手指顺势向下':'肘部向内，前臂横在腰前',1215,y,17,'#795467','right')
       g.drawImage(surface,x*2,301,590,396,626,y+28,590,396)
     }
     label('全身预览    V'+version,25,976,18,'#932f58')
     label(t.toFixed(2)+'   /   3.10 s',596,976,18,'#714e63','right')
     g.fillStyle='#efdee5';g.fillRect(626,963,590,5)
     g.fillStyle='#a33865';g.fillRect(626,963,590*t/a.duration,5)
     if(f===Math.round(count*.55))fs.writeFileSync(path.join(folder,(i?'左':'右')+'手低位对照.png'),canvas.toBuffer('image/png'))
     if(!proc.stdin.write(canvas.data()))await once(proc.stdin,'drain')
     frames++
   }
 }
 proc.stdin.end();assert.equal((await done)[0],0)
 console.log(output,frames)
}
main().catch(e=>{console.error(e);process.exitCode=1})
