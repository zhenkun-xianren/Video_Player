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
 if(!process.argv[2])throw Error('Provide V0.7.22 source directory')
 const old=path.resolve(process.argv[2])
 if(require(path.join(old,'package.json')).version!=='0.7.22')throw Error('Expected V0.7.22')
 const sessions=await Promise.all([require(path.join(old,'b-local.cjs')).read(),read()])
 const stages=sessions.map(({rig,meta,imgs},i)=>require(i?'./scene.js':path.join(old,'scene.js'))(rig,meta,imgs))
 const take=require('./take.cjs').take(),prior=require(path.join(old,'take.cjs')).take()
 if(!prior.bytes.equals(take.bytes)||JSON.stringify(prior.track)!==JSON.stringify(take.track))throw Error('Audio take mismatch')
 const {ctl:previousCtl,meta:previousMeta,lib:previousLib}=sessions[0]
 const legacy=require(path.join(old,'conversation.js'))
 if(JSON.stringify(legacy.events)!==JSON.stringify(dialogue.events))throw Error('Timeline mismatch')
 const reentry=process.argv.includes('--reentry')
 const sustained=reentry||process.argv.includes('--sustain')
 const silent=reentry?dialogue.reentryPreview:dialogue.holdPreview
 const previous=sustained?silent(previousCtl,previousMeta,previousLib,legacy.create):legacy.rehearsal(previousCtl,previousMeta,previousLib,prior)
 const {ctl,meta,lib}=sessions[1],replay=sustained?silent(ctl,meta,lib):dialogue.rehearsal(ctl,meta,lib,take)
 fs.mkdirSync(output,{recursive:true})
 const fingers=process.argv.includes('--fingers')
 const hair=process.argv.includes('--hair')
 const sleeves=hair||process.argv.includes('--sleeves')
 // Half-speed, 2 seconds of source time per view. Keep the camera fixed
 // on the B shoulder so that the moving edge remains easy to compare.
 const shots=hair?[
   [.64,337,176,'侧耳倾听 · 手指拨开发束'],
   [4.15,334,184,'转入思考 · 发梢回落'],
   [9.87,132,183,'挥手 · 袖口带起卷发'],
   [11.66,133,184,'收手 · 肩头与围巾']
 ]:[
   [.52,320,235,'画面右侧 · 抬手停住'],
   [4.22,310,238,'画面右侧 · 转入思考'],
   [10.64,164,242,'画面左侧 · 挥手收势'],
   [13.91,320,246,'画面右侧 · 反向再落下']
 ]
 const close=sleeves||fingers||process.argv.includes('--arc')
 const file=path.join(output,hair?'发束与手臂_半速对照.mp4':reentry?'打断与回接_新旧对照.mp4':sustained?'长对话_倾听思考对照.mp4':sleeves?'衣袖回落_半速.mp4':fingers?'手指动作_半速.mp4':close?'耳边转下巴_半速.mp4':'B款_动作回归对照.mp4')
 const sheet=process.argv.includes('--sheet')
 const c=createCanvas(1200,sleeves||fingers?800:1070),g=c.getContext('2d')
 const cues={waiting:'等待开口',hearing:'侧耳倾听',thinking:'托肘抵颏',
   ready:'回看正面，准备开口',reply:'按实际日语发音说话',finish:'收口，放松肩膀',interrupt:'中止挥手，重新看向你',idle:'自然待机'}
 const segmentColors={waiting:'#aa89a6',hearing:'#388179',thinking:'#615f9c',ready:'#a47540',reply:'#a72e59',finish:'#936978',interrupt:'#c05c31',idle:'#997b83'}
 function draw(frame){
   const shot=sleeves?shots[Math.floor(frame/120)]:null
   const t=sustained?frame/30:sleeves?shot[0]+(frame%120)/60:fingers?(frame<78?4.25+frame/60:10+(frame-78)/60):close?4.1+frame/60:frame/30
   if(sheet&&!(reentry?[67,68,78,105,210,211,230,255,287,313]:sustained?[84,181,251,390]:sleeves?[37,165,328,385,469]:fingers?[34,100,150,214]:[35,150,364,423]).includes(frame))return
   const s=replay.sample(t),priorState=previous.sample(t)
   const oldPose=previousCtl.decorate(priorState.raw,priorState.elapsed,{wind:1,breeze:.48,air:priorState.elapsed,articulation:priorState.voice,delivery:priorState.delivery,deliveryGain:priorState.gain})
   const pose=ctl.decorate(s.raw,s.elapsed,{wind:1,breeze:.48,air:s.elapsed,articulation:s.voice,delivery:s.delivery,deliveryGain:s.gain})
   // Both panels follow the same point in the previous skeleton.
   // Preserve the full view in normal mode and never re-time the voice.
   const focus=fingers?sessions[0].rig.solve(previousMeta,oldPose):null
   const centre=fingers?(frame<78?focus.left[3]:focus.points[5]):null
   const phaseLabel=reentry?dialogue.reentryLabel(s):t<.25?'自然待机':t<5.75?'持续倾听':t<11?'托肘思考':t<12.5?'挥手问候':t<14.5?'打断后倾听':'回到待机'
   const caption=t<6?'从耳边到下巴':t<10.82?'松开围巾 · 翻掌':t<11.86?'挥手问候':'收手 · 回到围巾'
   g.fillStyle='#fffaf7';g.fillRect(0,0,c.width,c.height)
   for(const i of [0,1]){
     const left=i*600
     g.fillStyle=i?'#94274f':'#665167';g.textAlign='left'
     g.font='bold 22px StudioText';g.fillText(i?'V0.7.23':'V0.7.22',left+25,41)
     g.font='22px StudioText';g.fillText(i?'B · 重心与脚步':'B · 调整前',left+152,41)
     g.textAlign='right';g.font='18px StudioText';g.fillStyle='#745468'
     g.fillText(i?(sustained?phaseLabel:hair?'发梢与袖口':sleeves?'衣袖惯性':fingers?caption:s.base==='greet'?'松开围巾，抬手问候':cues[s.phase]):t.toFixed(2)+' s',left+575,40)
     g.save()
     g.beginPath();g.rect(left+(i?3:0),64,597,sleeves||fingers?632:891);g.clip()
     const zoom=reentry?1.54:sustained?2.02:hair?2.72:sleeves?3.24:fingers?5.35:close?2.24:1.24
     g.translate(left+300,sleeves||fingers?380:64);g.scale(zoom,zoom)
     if(sleeves)g.translate(-shot[1],-shot[2])
     else if(fingers)g.translate(-centre[0],-centre[1])
     else g.translate(close?-246:-240,sustained?-5:0)
     g.imageSmoothingQuality='high'
     stages[i](g,i?pose:oldPose,{backdrop:'dawn'})
     g.restore()
   }
   if(sleeves){
     g.fillStyle='#44253b';g.textAlign='center';g.font='bold 25px StudioText'
     g.fillText(shot[3]+'     /     0.5×',600,744)
     g.fillStyle='#eadce3';g.fillRect(40,768,1120,7)
     g.fillStyle='#a72e59';g.fillRect(40,768,1120*frame/479,7)
     const still=hair?{37:'拨开发束',165:'发梢回落',328:'挥手卷发',385:'手掌与头发',469:'肩头与围巾'}[frame]:{37:'抬臂',165:'披肩回落',328:'收手',385:'反向抬手',469:'宽袖摆动'}[frame]
     if(still)fs.writeFileSync(path.join(output,still+'近景.png'),c.toBuffer('image/png'))
     return
   }
   if(fingers){
     g.fillStyle='#44253b';g.textAlign='center';g.font='bold 25px StudioText'
     g.fillText((frame<78?'画面右手':'画面左手')+'     /     0.5×',600,744)
     g.fillStyle='#eadce3';g.fillRect(40,768,1120,7)
     g.fillStyle='#a72e59';g.fillRect(40,768,1120*frame/239,7)
     const still={34:'指尖转向',100:'拇指与小指',150:'手掌展开',214:'收手手型'}[frame]
     if(still)fs.writeFileSync(path.join(output,still+'特写.png'),c.toBuffer('image/png'))
     return
   }
   if(close){
     g.fillStyle='#44253b';g.textAlign='center';g.font='bold 25px StudioText'
     g.fillText('倾听 → 思考     /     0.5×',600,1001)
     g.fillStyle='#ebdce4';g.fillRect(40,1028,1120,8)
     g.fillStyle='#a72e59';g.fillRect(40,1028,1120*frame/119,8)
     if(frame===50)fs.writeFileSync(path.join(output,'耳边转下巴_特写.png'),c.toBuffer('image/png'))
     return
   }
   const line=sustained?null:take.line(t-dialogue.lead)
   g.fillStyle='#44253b';g.textAlign='center';g.font='bold 25px StudioText'
   g.fillText(sustained?(phaseLabel+'     /     '+t.toFixed(2)+' s'):line&&s.phase==='reply'?line[3]:dialogue.labels[s.phase],600,1001)
   for(const [i,[start,phase]]of replay.events.entries()){
     const next=replay.events[i+1]?.[0]??replay.duration
     const left=40+1120*start/replay.duration,width=1120*(next-start)/replay.duration-2
     g.fillStyle=segmentColors[phase];g.globalAlpha=t>=start?1:.26
     g.fillRect(left,1028,width,9);g.globalAlpha=1
   }
   const x=40+1120*t/replay.duration
   g.fillStyle='#5d1938';g.fillRect(x-1,1017,3,30)
   if(sustained){
     if(reentry){
       if([67,68,78,105,210,211,230,255,287,313].includes(frame))
         fs.writeFileSync(path.join(output,'回接_'+t.toFixed(2)+'秒.png'),c.toBuffer('image/png'))
       return
     }
     const still={84:'倾听调整',181:'倾听转思考',251:'思考回看',390:'挥手打断'}[frame]
     if(still)fs.writeFileSync(path.join(output,still+'近景.png'),c.toBuffer('image/png'))
     return
   }
   if([35,150,364,423].includes(frame))fs.writeFileSync(path.join(output,({35:'抬手',150:'转入思考',364:'收手',423:'再次抬手'})[frame]+'对照.png'),c.toBuffer('image/png'))
 }
 const n=sleeves?480:fingers?240:close?120:30*replay.duration
 if(sheet){for(let i=0;i<n;i++)draw(i);return}
 const child=spawn(process.env.FFMPEG||'ffmpeg',['-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgba','-s',c.width+'x'+c.height,'-r','30','-i','-',
   ...(close||sustained?['-an']:['-i',path.join(path.dirname(take.file),'conversation.wav'),'-map','0:v:0','-map','1:a:0','-c:a','aac','-b:a','128k']),'-vcodec','libx264','-pix_fmt','yuv420p','-crf','15','-preset','veryfast','-movflags','+faststart',file],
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
