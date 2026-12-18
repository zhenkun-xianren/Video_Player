// Render the very same PCM take with the two checked-out pose solvers.
// The shared camera stays fixed so both neck and facial motion are visible.
const {read,root}=require('./local.cjs'),fs=require('node:fs'),path=require('node:path')
const {createCanvas,GlobalFonts}=require('@napi-rs/canvas')
const {spawn}=require('node:child_process'),{once}=require('node:events')
const output=path.join(root,'Previews',require('./package.json').version)
const font='C:/Windows/Fonts/msyh.ttc'
if(fs.existsSync(font))GlobalFonts.registerFromPath(font,'StudioText')
async function main(){
 if(!process.argv[2])throw Error('Provide V0.6.0 source directory')
 const old=path.resolve(process.argv[2]),previous=require(path.join(old,'package.json')).version
 if(previous!=='0.6.0')throw Error('Expected the original Japanese player')
 const sessions=await Promise.all([require(path.join(old,'local.cjs')).read(),read()])
 const stages=sessions.map(({rig,meta,imgs},i)=>require(i?'./scene.js':path.join(old,'scene.js'))(rig,meta,imgs))
 const take=require('./take.cjs').take()
 const prior=require(path.join(old,'take.cjs')).take()
 if(!prior.bytes.equals(take.bytes)||JSON.stringify(prior.track)!==JSON.stringify(take.track))throw Error('Audio take mismatch')
 fs.mkdirSync(output,{recursive:true})
 const file=path.join(output,'日语语气联动_新旧对照.mp4')
 const c=createCanvas(1440,842),g=c.getContext('2d')
 const {bytes,track}=take,wave=[]
 for(let i=0;i<340;i++){
   let peak=0
   for(let k=Math.floor(i*track.size/340);k<Math.floor((i+1)*track.size/340);k++){
     peak=Math.max(peak,Math.abs(bytes.readInt16LE(44+2*k)))
   }
   wave.push(2+42*Math.sqrt(peak/32768))
 }
 const cues=[['起声前轻吸气',.53,.73],['轻点头',.73,1.34],['挥手时呼吸',3.86,4.32],['强调问候',4.32,4.83],
   ['两声招呼，一次点头',4.86,5.92],['抬眉引导',7.52,8.24],['跟随重音',8.24,9.39],
   ['轻轻点头',10.97,11.98],['问句起声',12.19,13.02],['抬眉、侧头',13.02,13.78],['转入倾听',13.78,14.7]]
 function draw(frame){
   const t=frame/30,progress=t/take.duration
   g.fillStyle='#fffaf7';g.fillRect(0,0,c.width,c.height)
   g.textAlign='left'
   for(const i of [0,1]){
     const left=i*720,{ctl,meta}=sessions[i]
     const driver=i?take:prior
     const pose=ctl.decorate(ctl.pose('demo',t),t,{articulation:driver.sample(t),delivery:i?take.motion(t,meta.joints):null})
     g.fillStyle=i?'#932454':'#685268'
     g.font='bold 23px StudioText';g.fillText(i?'V0.6.1':'V0.6.0',left+25,42)
     g.font='22px StudioText';g.fillText(i?'口型 + 语气联动':'口型同步',left+154,42)
     g.font='18px StudioText';g.fillStyle='#765667'
     const cue=cues.find(([,a,b])=>a<=t&&t<b)
     g.textAlign='right'
     g.fillText(i?cue?.[0]||'':t.toFixed(2)+' s',left+688,41)
     g.textAlign='left'
     g.save()
     g.beginPath();g.rect(left+(i?3:0),65,717,636);g.clip()
     g.translate(left+360,65);g.scale(2.20,2.20);g.translate(-243,0)
     g.imageSmoothingQuality='high'
     stages[i](g,pose,{backdrop:'dawn'})
     g.restore()
   }
   g.fillStyle='#422339';g.textAlign='center';g.font='bold 26px StudioText'
   g.fillText(take.line(t)?.[3]||'',720,750)
   const pos=40+1360*progress
   for(const [i,h]of wave.entries()){
     g.fillStyle=40+i*4<pos?'#a43e62':'#e0cbd3'
     g.fillRect(40+i*4,791-h/2,2.6,h)
   }
   g.fillStyle='#902049';g.fillRect(pos,765,2,53)
 }
 if(process.argv.includes('--sheet')){
   for(const [k,title] of [[24,'起声'],[162,'轻点头'],[404,'问句']]){
     draw(k)
     fs.writeFileSync(path.join(output,title+'对照.png'),c.toBuffer('image/png'))
   }
   return
 }
 const child=spawn(process.env.FFMPEG||'ffmpeg',['-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgba','-s','1440x842','-r','30','-i','-',
   '-i',take.file,'-map','0:v:0','-map','1:a:0','-c:a','aac','-b:a','128k','-vcodec','libx264','-pix_fmt','yuv420p','-crf','15','-preset','veryfast','-movflags','+faststart',file],
   {windowsHide:true,stdio:['pipe','ignore','inherit']})
 const done=once(child,'close')
 const n=30*take.duration
 for(let frame=0;frame<n;frame++){
   draw(frame)
   if(!child.stdin.write(c.data()))await once(child.stdin,'drain')
 }
 child.stdin.end()
 if((await done)[0]!==0)throw Error('Video encode failed')
 console.log(file,n)
}
main().catch(e=>{console.error(e);process.exitCode=1})
