// Replay the same dialogue log with both versions of the controller. The camera, painted
// layers, Japanese take and the instant each application event arrives match.
const {read,root}=require('./b-local.cjs'),fs=require('node:fs'),path=require('node:path')
const {createCanvas,GlobalFonts}=require('@napi-rs/canvas')
const {spawn}=require('node:child_process'),{once}=require('node:events')
const dialogue=require('./conversation.js')
const output=path.join(root,'Previews',require('./package.json').version)
const font='C:/Windows/Fonts/msyh.ttc'
if(fs.existsSync(font))GlobalFonts.registerFromPath(font,'StudioText')
async function main(){
 if(!process.argv[2])throw Error('Provide V0.7.1 source directory')
 const old=path.resolve(process.argv[2])
 if(require(path.join(old,'package.json')).version!=='0.7.1')throw Error('Expected V0.7.1')
 const sessions=await Promise.all([require(path.join(old,'b-local.cjs')).read(),read()])
 const stages=sessions.map(({rig,meta,imgs},i)=>require(i?'./scene.js':path.join(old,'scene.js'))(rig,meta,imgs))
 const take=require('./take.cjs').take(),prior=require(path.join(old,'take.cjs')).take()
 if(!prior.bytes.equals(take.bytes)||JSON.stringify(prior.track)!==JSON.stringify(take.track))throw Error('Audio take mismatch')
 const {ctl:previousCtl,meta:previousMeta,lib:previousLib}=sessions[0]
 const legacy=require(path.join(old,'conversation.js'))
 if(JSON.stringify(legacy.events)!==JSON.stringify(dialogue.events))throw Error('Timeline mismatch')
 const previous=legacy.rehearsal(previousCtl,previousMeta,previousLib,prior)
 const {ctl,meta,lib}=sessions[1],replay=dialogue.rehearsal(ctl,meta,lib,take)
 fs.mkdirSync(output,{recursive:true})
 const file=path.join(output,'B款_换步与打断对照.mp4')
 const sheet=process.argv.includes('--sheet')
 const c=createCanvas(1200,1070),g=c.getContext('2d')
 const cues={waiting:'等待开口',hearing:'侧耳倾听',thinking:'托肘抵颏',
   ready:'回看正面，准备开口',reply:'按实际日语发音说话',finish:'收口，放松肩膀',interrupt:'中止挥手，重新看向你',idle:'自然待机'}
 const segmentColors={waiting:'#aa89a6',hearing:'#388179',thinking:'#615f9c',ready:'#a47540',reply:'#a72e59',finish:'#936978',interrupt:'#c05c31',idle:'#997b83'}
 function draw(frame){
   const t=frame/30
   if(sheet&&![38,143,319,365].includes(frame))return
   const s=replay.sample(t),priorState=previous.sample(t)
   const oldPose=previousCtl.decorate(priorState.raw,priorState.elapsed,{wind:1,breeze:.48,air:priorState.elapsed,articulation:priorState.voice,delivery:priorState.delivery,deliveryGain:priorState.gain})
   const pose=ctl.decorate(s.raw,s.elapsed,{wind:1,breeze:.48,air:s.elapsed,articulation:s.voice,delivery:s.delivery,deliveryGain:s.gain})
   g.fillStyle='#fffaf7';g.fillRect(0,0,c.width,c.height)
   for(const i of [0,1]){
     const left=i*600
     g.fillStyle=i?'#94274f':'#665167';g.textAlign='left'
     g.font='bold 22px StudioText';g.fillText(i?'V0.7.2':'V0.7.1',left+25,41)
     g.font='22px StudioText';g.fillText(i?'B · 换步联动':'B · 原版站姿',left+152,41)
     g.textAlign='right';g.font='18px StudioText';g.fillStyle='#745468'
     g.fillText(i?(s.base==='greet'?'松开围巾，抬手问候':cues[s.phase]):t.toFixed(2)+' s',left+575,40)
     g.save()
     g.beginPath();g.rect(left+(i?3:0),64,597,891);g.clip()
     g.translate(left+300,64);g.scale(1.24,1.24);g.translate(-240,0)
     g.imageSmoothingQuality='high'
     stages[i](g,i?pose:oldPose,{backdrop:'dawn'})
     g.restore()
   }
   const line=take.line(t-dialogue.lead)
   g.fillStyle='#44253b';g.textAlign='center';g.font='bold 25px StudioText'
   g.fillText(line&&s.phase==='reply'?line[3]:dialogue.labels[s.phase],600,1001)
   for(const [i,[start,phase]]of dialogue.events.entries()){
     const next=dialogue.events[i+1]?.[0]??replay.duration
     const left=40+1120*start/replay.duration,width=1120*(next-start)/replay.duration-2
     g.fillStyle=segmentColors[phase];g.globalAlpha=t>=start?1:.26
     g.fillRect(left,1028,width,9);g.globalAlpha=1
   }
   const x=40+1120*t/replay.duration
   g.fillStyle='#5d1938';g.fillRect(x-1,1017,3,30)
   if([38,143,319,365].includes(frame))fs.writeFileSync(path.join(output,({38:'倾听迈步',143:'思考收步',319:'挥手换脚',365:'打断回位'})[frame]+'对照.png'),c.toBuffer('image/png'))
 }
 const n=30*replay.duration
 if(sheet){for(let i=0;i<368;i++)draw(i);return}
 const child=spawn(process.env.FFMPEG||'ffmpeg',['-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgba','-s','1200x1070','-r','30','-i','-',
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
