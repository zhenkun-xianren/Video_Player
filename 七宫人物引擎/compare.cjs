// Replay one input log through the two live adapters. The camera, painted
// layers, Japanese take and the instant each application event arrives match.
const {read,root}=require('./local.cjs'),fs=require('node:fs'),path=require('node:path')
const {createCanvas,GlobalFonts}=require('@napi-rs/canvas')
const {spawn}=require('node:child_process'),{once}=require('node:events'),vm=require('node:vm')
const dialogue=require('./conversation.js')
const output=path.join(root,'Previews',require('./package.json').version)
const font='C:/Windows/Fonts/msyh.ttc'
if(fs.existsSync(font))GlobalFonts.registerFromPath(font,'StudioText')
async function priorPlayer(dir,{rig,lib,meta},take){
 // Capture the adapter's final pose before the camera transform, then
 // render it with the archived renderer. Images are already decoded by read().
 let pose,sound,last='',index=0
 const host={QG_DAILY:{lib,model:meta,data:{}},Qigong:{...rig,draw(_,model,images,p){pose=p}},
   QigongProsody:require(path.join(dir,'prosody.js'))}
 vm.runInNewContext(fs.readFileSync(path.join(dir,'daily-live.js'),'utf8'),host)
 const player=await host.QigongLive.create({waking:()=>false,endSpeech(){}})
 player.bindVoice(()=>sound)
 const camera={save(){},restore(){},translate(){},scale(){}}
 return time=>{
   while(index<dialogue.events.length&&dialogue.events[index][0]<=time+1e-8){
     const [,phase,id]=dialogue.events[index++]
     if(phase==='finish'){player.endSpeech();continue}
     const key=id+'-'+(phase==='reply')
     if(last!==key)player.change(id,phase==='reply',false)
     last=key
   }
   sound=dialogue.events[index-1][1]==='reply'?dialogue.soundAt(take,time):null
   player.draw(camera,1000+time*1000)
   return pose
 }
}
async function main(){
 if(!process.argv[2])throw Error('Provide V0.6.1 source directory')
 const old=path.resolve(process.argv[2])
 if(require(path.join(old,'package.json')).version!=='0.6.1')throw Error('Expected V0.6.1')
 const sessions=await Promise.all([require(path.join(old,'local.cjs')).read(),read()])
 const stages=sessions.map(({rig,meta,imgs},i)=>require(i?'./scene.js':path.join(old,'scene.js'))(rig,meta,imgs))
 const take=require('./take.cjs').take(),prior=require(path.join(old,'take.cjs')).take()
 if(!prior.bytes.equals(take.bytes)||JSON.stringify(prior.track)!==JSON.stringify(take.track))throw Error('Audio take mismatch')
 const previous=await priorPlayer(old,sessions[0],prior)
 const {ctl,meta,lib}=sessions[1],replay=dialogue.rehearsal(ctl,meta,lib,take)
 fs.mkdirSync(output,{recursive:true})
 const file=path.join(output,'对话衔接_新旧对照.mp4')
 const sheet=process.argv.includes('--sheet')
 const c=createCanvas(1360,814),g=c.getContext('2d')
 const cues={waiting:'等待开口',hearing:'听到声音后靠近，保持倾听',thinking:'先移开目光，再轻轻偏头',
   ready:'回看正面，准备开口',reply:'按实际日语发音说话',finish:'收口，放松肩膀',interrupt:'中止挥手，重新看向你',idle:'自然待机'}
 const segmentColors={waiting:'#aa89a6',hearing:'#388179',thinking:'#615f9c',ready:'#a47540',reply:'#a72e59',finish:'#936978',interrupt:'#c05c31',idle:'#997b83'}
 function draw(frame){
   const t=frame/30,oldPose=previous(t)
   if(sheet&&![99,151,367].includes(frame))return
   const s=replay.sample(t)
   const pose=ctl.decorate(s.raw,s.elapsed,{articulation:s.voice,delivery:s.delivery,deliveryGain:s.gain})
   g.fillStyle='#fffaf7';g.fillRect(0,0,c.width,c.height)
   for(const i of [0,1]){
     const left=i*680
     g.fillStyle=i?'#94274f':'#665167';g.textAlign='left'
     g.font='bold 22px StudioText';g.fillText(i?'V0.6.2':'V0.6.1',left+25,41)
     g.font='22px StudioText';g.fillText(i?'对话衔接':'原版动作',left+152,41)
     g.textAlign='right';g.font='18px StudioText';g.fillStyle='#745468'
     g.fillText(i?cues[s.phase]:t.toFixed(2)+' s',left+650,40)
     g.save()
     g.beginPath();g.rect(left+(i?3:0),64,677,626);g.clip()
     g.translate(left+340,64);g.scale(2.08,2.08);g.translate(-242,-1)
     g.imageSmoothingQuality='high'
     stages[i](g,i?pose:oldPose,{backdrop:'dawn'})
     g.restore()
   }
   const line=take.line(t-dialogue.lead)
   g.fillStyle='#44253b';g.textAlign='center';g.font='bold 25px StudioText'
   g.fillText(line&&s.phase==='reply'?line[3]:dialogue.labels[s.phase],680,739)
   for(const [i,[start,phase]]of dialogue.events.entries()){
     const next=dialogue.events[i+1]?.[0]??replay.duration
     const left=40+1280*start/replay.duration,width=1280*(next-start)/replay.duration-2
     g.fillStyle=segmentColors[phase];g.globalAlpha=t>=start?1:.26
     g.fillRect(left,768,width,9);g.globalAlpha=1
   }
   const x=40+1280*t/replay.duration
   g.fillStyle='#5d1938';g.fillRect(x-1,757,3,30)
   if([99,151,367].includes(frame))fs.writeFileSync(path.join(output,dialogue.labels[s.phase]+'对照.png'),c.toBuffer('image/png'))
 }
 const n=30*replay.duration
 if(sheet){for(let i=0;i<368;i++)draw(i);return}
 const child=spawn(process.env.FFMPEG||'ffmpeg',['-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgba','-s','1360x814','-r','30','-i','-',
   '-i',path.join(path.dirname(take.file),'conversation.wav'),'-map','0:v:0','-map','1:a:0','-c:a','aac','-b:a','128k','-vcodec','libx264','-pix_fmt','yuv420p','-crf','15','-preset','veryfast','-movflags','+faststart',file],
   {windowsHide:true,stdio:['pipe','ignore','inherit']})
 const done=once(child,'close')
 for(let frame=0;frame<n;frame++){
   draw(frame)
   if(!child.stdin.write(c.data()))await once(child.stdin,'drain')
 }
 child.stdin.end()
 if((await done)[0]!==0)throw Error('Video encode failed')
 console.log(file,n)
}
main().catch(e=>{console.error(e);process.exitCode=1})
