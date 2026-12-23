// Matched cameras for B. Replay the same commands through both releases,
// keeping each renderer's own support timing. Both crops are in world space.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const {once}=require('node:events'),{spawn}=require('node:child_process')
const {createCanvas,GlobalFonts}=require('@napi-rs/canvas')
const current=require('./b-local.cjs'),{root}=current
const version=require('./package.json').version,out=process.env.QG_PREVIEW||path.join(root,'Previews',version)
async function main(){
 const src=path.resolve(process.argv.slice(2).find(x=>!x.startsWith('--'))||path.join(root,'Work','0.8.9','source-088'))
 assert.equal(require(path.join(src,'package.json')).version,'0.8.8')
 const prev=require(path.join(src,'b-local.cjs'))
 const models=await Promise.all([prev.read(),current.read()])
 assert.deepEqual(models[0].lib.actions,models[1].lib.actions)
 assert.deepEqual(models[0].meta.layers,models[1].meta.layers)
 const cameras=models.map(({rig,meta,imgs},i)=>{
   const atlas=createCanvas(960,1440),ctx=atlas.getContext('2d');ctx.scale(2,2)
   const scene=require(i?'./scene.js':path.join(src,'scene.js'))(rig,meta,imgs)
   const kit=require(i?'./action-kit.js':path.join(src,'action-kit.js'))
   const pack=structuredClone(require('./anticipation-examples.json'))
   const {model,lib}=kit.install(rig,meta,models[i].lib,pack)
   const player=rig.create(model,lib)
   return {atlas,ctx,scene,ctl:player}
 })
 const font='C:/Windows/Fonts/msyh.ttc'
 if(fs.existsSync(font))GlobalFonts.registerFromPath(font,'StudioText')
 const frame=createCanvas(1536,908),g=frame.getContext('2d')
 fs.mkdirSync(out,{recursive:true})
 const fps=30,n=315,filename=path.join(out,'起势与收势_全身对照.mp4')
 const still=process.argv.includes('--still')
 const proc=!still&&spawn(process.env.FFMPEG||'ffmpeg',['-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgba','-s','1536x908','-r',String(fps),'-i','-','-an','-c:v','libx264','-crf','15','-threads','2','-pix_fmt','yuv420p','-preset','veryfast','-movflags','+faststart',filename],{windowsHide:true,stdio:['pipe','ignore','inherit']})
 const done=!still&&once(proc,'close')
 const titles=['抬手　·　先移重心，再举手','转身　·　腰胯先蓄力，胸肩随动','低头　·　轻轻抬起，再向下点头']
 const plates=new Map([[11,'抬手准备'],[37,'抬手收势'],[119,'转身准备'],[145,'转身收势'],[224,'低头准备'],[248,'低头收势']])
 function label(t,x,y,size=22,color='#50293f',align='left'){
   g.fillStyle=color;g.textAlign=align;g.font='bold '+size+'px StudioText';g.fillText(t,x,y)
 }
 const pack=require('./anticipation-examples.json'),peak=[0,0,0]
 let count=0
 try{
 for(let k=0;k<n;k++){
   if(still&&!plates.has(k))continue
   const index=Math.floor(k/105),t=k/fps,{id,duration}=pack.actions[index]
   const local=Math.min(duration,(k%105)/fps)
   g.fillStyle='#fffaf7';g.fillRect(0,0,1536,908)
   label('起势与收势',24,49,30)
   label(titles[index],768,46,25,'#953753','center')
   label(t.toFixed(2)+' s    /    10.50 s',1510,46,21,'#836075','right')
   let baseline
   for(const [i,{ctx,atlas,scene,ctl}]of cameras.entries()){
     const raw=ctl.pose(id,local)
     const q=scene(ctx,ctl.decorate(raw,t,{wind:1,breeze:.32,air:t}),{backdrop:'dawn'})
     const x=528+i*504,neck=q.points[1],hip=q.spine.hip
     if(i){
       g.drawImage(atlas,24,74,480,720)
       const delta=Math.hypot(neck[0]-baseline[0],neck[1]-baseline[1])
       peak[index]=Math.max(peak[index],delta)
       label('V'+version+'   全身',24,835,23,'#992956')
       label('同一时刻的颈根位置相差  '+delta.toFixed(1)+' px',24,870,18,'#745169')
     }else baseline=neck
     g.drawImage(atlas,192,0,576,864,x,74,480,720)
     // Short marks at the sides of the crop track real joint heights.
     for(const [pt,color]of [[neck,'#9ff9f0'],[hip,'#ffc586']]){
       const y=74+pt[1]*5/3
       g.lineCap='round';g.beginPath()
       for(const s of [1,-1]){
         const edge=x+(s===1?10:470)
         g.moveTo(edge,y);g.lineTo(edge+35*s,y)
       }
       g.strokeStyle='#341833ab';g.lineWidth=6;g.stroke()
       g.strokeStyle=color;g.lineWidth=3;g.stroke()
     }
     label(i?'V'+version+'   起势与收势':'V0.8.8   原动作',x,835,23,i?'#992956':'#76596c')
     label('青线为颈根高度　　橙线为骨盆高度',x,870,18,'#745169')
   }
   g.fillStyle='#f5dfe6';g.fillRect(24,888,1488,5)
   g.fillStyle='#a93a62';g.fillRect(24,888,1488*(k+1)/n,5)
   if(plates.has(k))fs.writeFileSync(path.join(out,'起势与收势_'+plates.get(k)+'.png'),frame.toBuffer('image/png'))
   if(!still&&!proc.stdin.write(frame.data()))await once(proc.stdin,'drain')
   count++
 }
 }finally{if(!still)proc.stdin.end()}
 if(!still){assert.equal((await done)[0],0);assert.equal(count,n)}
 console.log({count,peak})
 assert(peak.every(x=>x>1.5))
}
main().catch(e=>{console.error(e);process.exitCode=1})
