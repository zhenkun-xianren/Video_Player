// Silent, matched cameras. The enlarged view samples the same rendered
// frame as the full figure. Its floor reference never tracks the pelvis.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const {once}=require('node:events'),{spawn}=require('node:child_process')
const {createCanvas,GlobalFonts}=require('@napi-rs/canvas')
const {read,root}=require('./b-local.cjs')
const version=require('./package.json').version,out=path.join(root,'Previews',version)
async function main(){
 const {rig,ctl,meta,imgs}=await read()
 const scene=require('./scene.js')(rig,meta,imgs),pl=ctl.player('idle')
 const font='C:/Windows/Fonts/msyh.ttc'
 if(fs.existsSync(font))GlobalFonts.registerFromPath(font,'StudioText')
 const atlas=createCanvas(960,1440),ctx=atlas.getContext('2d')
 ctx.scale(2,2)
 const frame=createCanvas(1200,1000),g=frame.getContext('2d')
 fs.mkdirSync(out,{recursive:true})
 const fps=30,n=432,filename=path.join(out,'重心与脚步_全身和落脚特写.mp4')
 const still=process.argv.includes('--still')
 const proc=!still&&spawn(process.env.FFMPEG||'ffmpeg',['-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgba','-s','1200x1000','-r',String(fps),'-i','-','-an','-c:v','libx264','-crf','15','-threads','2','-pix_fmt','yuv420p','-preset','veryfast','-movflags','+faststart',filename],{windowsHide:true,stdio:['pipe','ignore','inherit']})
 const done=!still&&once(proc,'close')
 const at=new Map([[0,['idle','自然站立']],[51,['wave','挥手']],[142,['listen','侧耳倾听']],[214,['think','思考']],[302,['wave','挥手']],[325,['listen','挥手中途转为倾听']],[390,['idle','回到站姿']]])
 const plates=new Map([[70,'挥手起步'],[185,'倾听落脚'],[270,'思考提踵'],[347,'打断换脚']])
 function label(t,x,y,size=22,color='#50293f',align='left'){
   g.fillStyle=color;g.textAlign=align;g.font='bold '+size+'px StudioText';g.fillText(t,x,y)
 }
 let title,id
 for(let k=0;k<n;k++){
   if(k)pl.advance(1/fps,false,id==='listen'||id==='think')
   if(at.has(k)){
     ;[id,title]=at.get(k)
     if(k)pl.play(id)
   }
   if(still&&!plates.has(k))continue
   const t=k/fps
   const p=ctl.decorate(pl.sample(),t,{wind:1,breeze:.32,air:t})
   const q=scene(ctx,p,{backdrop:'dawn'})
   g.fillStyle='#fffbf8';g.fillRect(0,0,1200,1000)
   label(title,24,49,31)
   label('重心与脚步     /     V'+version,1174,46,20,'#a43461','right')
   g.drawImage(atlas,24,77,556,834)
   // World window x=113..371, y=347..720.
   g.drawImage(atlas,226,694,516,746,600,77,576,834)
   const scale=576/258
   for(const side of ['R','L']){
     const d=q['ground'+side],toe=meta.joints['toe'+side]
     const x=600+(toe[0]+d.dx-113)*scale,y=77+(toe[1]+d.floor-347)*834/373+8
     const air=d.lift>.05
     g.lineCap='round';g.beginPath();g.moveTo(x-34,y);g.lineTo(x+34,y)
     g.strokeStyle='#401e3ed9';g.lineWidth=8;g.stroke()
     g.strokeStyle=air?'#ffc458':'#78efcd';g.lineWidth=4;g.stroke()
   }
   const {groundR:r,groundL:l}=q
   const support=r.lift>.05||r.heel>.08?'左脚支撑':l.lift>.05||l.heel>.08?'右脚支撑':'双脚着地'
   label('全身     /     '+t.toFixed(2)+' s',25,955,21)
   label(support,602,955,23,'#8c2950')
   for(const [i,name]of ['着地','离地'].entries()){
     g.fillStyle=i?'#e6a537':'#1a987f';g.beginPath();g.arc(968+i*115,948,7,0,Math.PI*2);g.fill()
     label(name,986+i*115,955,18,'#563944')
   }
   g.fillStyle='#f5dfe6';g.fillRect(24,981,1152,5)
   g.fillStyle='#a93a62';g.fillRect(24,981,(k+1)*1152/n,5)
   if(plates.has(k))fs.writeFileSync(path.join(out,plates.get(k)+'.png'),frame.toBuffer('image/png'))
   if(!still&&!proc.stdin.write(frame.data()))await once(proc.stdin,'drain')
 }
 if(still)return
 proc.stdin.end();assert.equal((await done)[0],0)
 console.log(filename,n)
}
main().catch(e=>{console.error(e);process.exitCode=1})
