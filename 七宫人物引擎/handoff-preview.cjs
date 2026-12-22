// Matched cameras for B. Replay the same commands through both releases,
// keeping each renderer's own support timing. Both crops are in world space.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const {once}=require('node:events'),{spawn}=require('node:child_process')
const {createCanvas,GlobalFonts}=require('@napi-rs/canvas')
const current=require('./b-local.cjs'),{root}=current
const version=require('./package.json').version,out=process.env.QG_PREVIEW||path.join(root,'Previews',version)
async function main(){
 const src=path.resolve(process.argv.slice(2).find(x=>!x.startsWith('--'))||path.join(root,'Work',version,'source-087'))
 assert.equal(require(path.join(src,'package.json')).version,'0.8.7')
 const prev=require(path.join(src,'b-local.cjs'))
 const models=await Promise.all([prev.read(),current.read()])
 assert.deepEqual(models[0].lib.actions,models[1].lib.actions)
 assert.deepEqual(models[0].meta.layers,models[1].meta.layers)
 const cameras=models.map(({rig,ctl,meta,imgs},i)=>{
   const atlas=createCanvas(960,1440),ctx=atlas.getContext('2d');ctx.scale(2,2)
   const scene=require(i?'./scene.js':path.join(src,'scene.js'))(rig,meta,imgs)
   const kit=require(i?'./action-kit.js':path.join(src,'action-kit.js'))
   const pack=structuredClone(require('./handoff-examples.json'))
   const {model,lib}=kit.install(rig,meta,models[i].lib,pack)
   const player=rig.create(model,lib)
   return {atlas,ctx,scene,pl:player.player('idle'),rig,meta,ctl:player}
 })
 const font='C:/Windows/Fonts/msyh.ttc'
 if(fs.existsSync(font))GlobalFonts.registerFromPath(font,'StudioText')
 const frame=createCanvas(1536,908),g=frame.getContext('2d')
 fs.mkdirSync(out,{recursive:true})
 const fps=30,n=360,filename=path.join(out,'动作衔接_收脚与起步对照.mp4')
 const still=process.argv.includes('--still')
 const proc=!still&&spawn(process.env.FFMPEG||'ffmpeg',['-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgba','-s','1536x908','-r',String(fps),'-i','-','-an','-c:v','libx264','-crf','15','-threads','2','-pix_fmt','yuv420p','-preset','veryfast','-movflags','+faststart',filename],{windowsHide:true,stdio:['pipe','ignore','inherit']})
 const done=!still&&once(proc,'close')
 const at=new Map([[0,['wave','挥手']],[45,['pauseListen','换脚　·　站稳再倾听']],
   [105,['pauseListen','同侧　·　站稳再倾听']],[165,['pauseWave','换脚　·　站稳再挥手']],
   [248,['wave','连续挥手　·　保持站位']],[288,['listen','直接转为倾听']],[333,['idle','收脚']]])
 const plates=new Map([[69,'换脚'],[129,'同侧'],[189,'停顿'],[267,'连续挥手']])
 function label(t,x,y,size=22,color='#50293f',align='left'){
   g.fillStyle=color;g.textAlign=align;g.font='bold '+size+'px StudioText';g.fillText(t,x,y)
 }
 let title,id,count=0,mark=0
 const deviations=[0,0]
 try{
 for(let k=0;k<n;k++){
   if(k)for(const camera of cameras)camera.pl.advance(1/fps,false,id==='listen'||id==='think')
   if(at.has(k)){
     ;[id,title]=at.get(k);mark=k
     for(const camera of cameras)camera.pl.play(id)
   }
   if(still&&!plates.has(k))continue
   const t=k/fps
   g.fillStyle='#fffaf7';g.fillRect(0,0,1536,908)
   label('收脚与起步',24,49,30)
   label(title,768,46,25,'#953753','center')
   label(t.toFixed(2)+' s    /    12.00 s',1510,46,21,'#836075','right')
   let support
   const status=[],time=(k-mark)/fps,rest=id.startsWith('pause')
   for(const [i,{ctx,atlas,scene,pl,ctl,meta,rig}]of cameras.entries()){
     const p=ctl.decorate(pl.sample(),t,{wind:1,breeze:.32,air:t})
     const q=scene(ctx,p,{backdrop:'dawn'}),x=528+i*504
     if(i){
       g.drawImage(atlas,24,74,480,720)
       const r=Math.round(q.legs.R.weight*100)
       support='右腿支撑 '+r+'%       左腿支撑 '+(100-r)+'%'
     }
     if(rest&&k-mark===24)deviations[i]+=Math.abs(p.stride)
     const raised=['R','L'].find(s=>q['ground'+s].lift>.05)
     status.push(raised?(raised==='R'?'右脚':'左脚')+'离地  '+q['ground'+raised].lift.toFixed(1)+' px':
       Math.abs(p.stride)<.03?'双脚就位':(p.stride<0?'右脚':'左脚')+'侧站')
     g.drawImage(atlas,240,710,480,720,x,74,480,720)
     for(const s of ['R','L']){
       const j=meta.joints,b=rig.xy(q['knee'+s],j['knee'+s])
       // A short guide stops outside the leg so the knee remains visible.
       const sign=s==='R'?-1:1,edge=x+(s==='R'?13:467),y=74+(b[1]-355)*2
       g.lineCap='round';g.beginPath();g.moveTo(edge,y);g.lineTo(x+(b[0]-120)*2+sign*52,y)
       g.strokeStyle='#341833ab';g.lineWidth=5;g.stroke()
       g.strokeStyle=i?'#91f6df':'#fff2e3';g.lineWidth=2;g.stroke()
       const foot=q['ground'+s],fx=x+(j['toe'+s][0]+foot.dx-120)*2,fy=74+(j['toe'+s][1]+foot.floor-355)*2+6
       g.beginPath();g.moveTo(fx-28,fy);g.lineTo(fx+28,fy)
       g.strokeStyle='#341833ab';g.lineWidth=7;g.stroke()
       g.strokeStyle=foot.lift>.05?'#ffc458':'#78efcd';g.lineWidth=3.5;g.stroke()
     }
   }
   label('V'+version+'   全身',24,835,23,'#992956')
   label(rest?'切换后 '+time.toFixed(2)+' 秒　·　预定第 0.80 秒起步':support,24,870,18,'#745169')
   for(const [i,caption]of ['V0.8.7   原版','V'+version+'   按起步时间衔接'].entries()){
     label(caption,528+504*i,835,23,i?'#992956':'#76596c')
     label(status[i],528+504*i,870,18,'#745169')
   }
   g.fillStyle='#f5dfe6';g.fillRect(24,888,1488,5)
   g.fillStyle='#a93a62';g.fillRect(24,888,1488*(k+1)/n,5)
   if(plates.has(k))fs.writeFileSync(path.join(out,'动作衔接_'+plates.get(k)+'.png'),frame.toBuffer('image/png'))
   if(!still&&!proc.stdin.write(frame.data()))await once(proc.stdin,'drain')
   count++
 }
 }finally{if(!still)proc.stdin.end()}
 if(!still){assert.equal((await done)[0],0);assert.equal(count,n);assert(deviations[1]<1e-6&&deviations[0]>1)}
 console.log({count,deviations})
}
main().catch(e=>{console.error(e);process.exitCode=1})
