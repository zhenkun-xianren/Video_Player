// Same pose stream and camera for both engines. Only the renderer changes.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {once}=require('node:events'),{spawn}=require('node:child_process')
const {createCanvas,GlobalFonts}=require('@napi-rs/canvas')
const current=require('./b-local.cjs'),{root}=current
const version=require('./package.json').version,out=process.env.QG_PREVIEW||path.join(root,'Previews',version)
const archive=process.env.QG_BASELINE||path.join(root,'Work',version,'source-0812')
const pack=require('./face-turn-examples.json')
const fps=30,still=process.argv.includes('--still')
function encode(canvas,file){
 const cp=spawn(process.env.FFMPEG||'ffmpeg',['-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgba','-s',canvas.width+'x'+canvas.height,'-r',String(fps),'-i','-','-an','-c:v','libx264','-crf','15','-threads','2','-pix_fmt','yuv420p','-preset','veryfast','-movflags','+faststart',path.join(out,file)],{windowsHide:true,stdio:['pipe','ignore','inherit']})
 const done=once(cp,'close')
 return {async write(){if(!cp.stdin.write(canvas.data()))await once(cp.stdin,'drain')},
   async close(){cp.stdin.end();assert.equal((await done)[0],0)}}
}
async function main(){
 const local=await current.read()
 const {rig,meta,lib,imgs}=local
 const {model,engine}=require('./action-kit.js').install(rig,meta,lib,structuredClone(pack))
 rig.linkSleeves(model,imgs)
 const old=await require(path.join(archive,'b-local.cjs')).read()
 assert.equal(require(path.join(archive,'package.json')).version,'0.8.12')
 for(const key in old.meta.layers)assert.deepEqual(old.meta.layers[key],meta.layers[key])
 const scenes=[require(path.join(archive,'scene.js'))(old.rig,old.meta,old.imgs),require('./scene.js')(rig,model,imgs)]
 const plates=scenes.map(()=>createCanvas(960,1440))
 const contexts=plates.map(c=>{const g=c.getContext('2d');g.scale(2,2);return g})
 const frame=createCanvas(1584,864),g=frame.getContext('2d')
 const font='C:/Windows/Fonts/msyh.ttc'
 if(fs.existsSync(font))GlobalFonts.registerFromPath(font,'StudioText')
 function text(t,x,y,size,color='#4f2a3c',align='left'){
   g.textAlign=align;g.fillStyle=color;g.font='bold '+size+'px StudioText';g.fillText(t,x,y)
 }
 fs.mkdirSync(out,{recursive:true})
 const writers=still?[]:[encode(frame,'侧面原画_新旧同帧对照.mp4'),encode(plates[1],'七宫V'+version+'_侧面转头.mp4')]
 const shots=new Map([[3,'正面'],[37,'向左'],[91,'向右'],[184,'说话'],[286,'思考']])
 const frames=pack.actions.map(a=>Math.round(a.duration*fps)),n=frames.reduce((a,b)=>a+b,0)
 const strip=createCanvas(1472,560),h=strip.getContext('2d')
 h.fillStyle='#fff9f5';h.fillRect(0,0,1472,560)
 h.fillStyle='#813357';h.textAlign='center';h.font='bold 24px StudioText'
 let k=0,count=0
 try{
 for(const [j,action]of pack.actions.entries())for(let f=0;f<frames[j];f++,k++){
   if(still&&!shots.has(k))continue
   const p=engine.decorate(engine.pose(action.id,f/fps),k/fps,{wind:1,breeze:.22,breath:true,blink:true})
   const [prior,q]=scenes.map((scene,i)=>scene(contexts[i],p,{backdrop:'dawn'}))
   assert.deepEqual(prior.torso,q.torso)
   const [x,y]=rig.xy(prior.head,[240,106])
   const yaw=q.faceTurn?.degrees||0
   g.fillStyle='#fff9f5';g.fillRect(0,0,1584,864)
   text('转头时的面部立体感',24,48,30)
   text(action.title,792,46,24,'#9e365c','center')
   text((k/fps).toFixed(2)+' s   /   '+(n/fps).toFixed(1)+' s',1560,46,21,'#826273','right')
   g.drawImage(plates[1],24,74,480,720)
   for(let i=0;i<2;i++){
     const tx=524+i*528
     g.drawImage(plates[i],2*x-160,2*y-160,320,320,tx,74,508,508)
     text(i?'V'+version+'   ·   面部曲面与光影':'V0.8.12   ·   原有侧面',tx+254,628,23,i?'#963053':'#705567','center')
   }
   if([3,37,91].includes(k)){
     const i=k===3?1:k===37?0:2
     h.drawImage(plates[1],2*x-146,2*y-146,292,292,16+484*i,16,472,472)
     h.fillText(['向左转','正面','向右转'][i],252+484*i,532)
   }
   text('头部水平转角',542,710,21)
   const cx=1108,px=cx+316*yaw/require('./face-turn.js').limit
   g.fillStyle='#ead6dc';g.fillRect(cx-316,700,632,6)
   g.fillStyle='#ad3e65';g.fillRect(cx,700,px-cx,6);g.beginPath();g.arc(px,703,9,0,Math.PI*2);g.fill()
   text(yaw.toFixed(1)+'°',1540,712,24,'#963053','right')
   for(const [i,label]of ['向左','回正','向右'].entries())text(label,cx+(i-1)*316,746,17,'#815466','center')
   text('七宫    /    V'+version,24,835,21,'#963053')
   text(['看远侧眼睛的宽度、鼻尖的轮廓和脸颊的明暗。','看嘴角和眼睑如何随转头贴合脸部。','看指尖能否跟住转动后的下巴。'][j],538,801,20)
   text('同一动作轨道与镜头，读数为新版转角。',538,833,17,'#846275')
   g.fillStyle='#ebdadd';g.fillRect(24,851,1536,4)
   g.fillStyle='#a03961';g.fillRect(24,851,1536*(k+1)/n,4)
   if(shots.has(k))fs.writeFileSync(path.join(out,'转头透视_'+shots.get(k)+'.png'),frame.toBuffer('image/png'))
   for(const writer of writers)await writer.write()
   count++
 }
 }finally{await Promise.all(writers.map(w=>w.close()))}
 fs.writeFileSync(path.join(out,'转头透视_三向特写.png'),strip.toBuffer('image/png'))
 assert.equal(count,still?shots.size:n)
 console.log({count,seconds:n/fps})
}
main().catch(err=>{console.error(err);process.exitCode=1})
