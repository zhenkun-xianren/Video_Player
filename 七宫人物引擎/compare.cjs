// Repeat the same live cuts at normal speed and half speed. One actor,
// a fixed camera, and no air force so only head motion drives the hair.
const {read,root}=require('./local.cjs'),fs=require('node:fs'),path=require('node:path')
const {createCanvas,GlobalFonts}=require('@napi-rs/canvas')
const {spawn}=require('node:child_process'),{once}=require('node:events')
const output=path.join(root,'Previews',require('./package.json').version)
const font='C:/Windows/Fonts/msyh.ttc'
if(fs.existsSync(font))GlobalFonts.registerFromPath(font,'StudioText')
async function main(){
 const {rig,imgs,meta,ctl,lib}=await read()
 fs.mkdirSync(output,{recursive:true})
 const dest=path.join(output,'挥手转倾听_无风慢放.mp4')
 const canvas=createCanvas(960,880),g=canvas.getContext('2d')
 const child=spawn(process.env.FFMPEG||'ffmpeg',['-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgba','-s','960x880','-r','30','-i','-','-an','-vcodec','libx264','-pix_fmt','yuv420p','-crf','15','-preset','veryfast','-movflags','+faststart',dest],{windowsHide:true,stdio:['pipe','ignore','inherit']})
 const done=once(child,'close')
 const plan=new Map([[66,'listen'],[174,'nod'],[234,'idle']])
 const frames=300
 const background=g.createLinearGradient(0,75,0,880)
 background.addColorStop(0,'#e5e2f1');background.addColorStop(1,'#ffebdf')
 for(const step of [2,1]){
   const player=ctl.player('wave')
   for(let frame=0;frame<frames;frame+=step){
     if(frame)player.advance(step/60)
     if(plan.has(frame))player.play(plan.get(frame))
     const p=ctl.decorate(player.sample(),player.elapsed,{wind:1,breeze:0})
     g.fillStyle=background;g.fillRect(0,0,960,880)
     g.save();g.translate(480,78);g.scale(2,2);g.translate(-240,0)
     g.imageSmoothingQuality='high';rig.draw(g,meta,imgs,p);g.restore()
     g.fillStyle='#fffaf7';g.fillRect(0,0,960,78)
     g.fillStyle='#8c2950';g.font='bold 27px StudioText';g.fillText(lib.actions[player.id].title,34,49)
     g.fillStyle='#66495d';g.font='23px StudioText'
     g.fillText(ctl.expressionLabel(player.id,player.age),230,49)
     g.fillText('无风跟随',632,49)
     g.font='bold 23px Arial';g.fillText(step===2?'1.0×':'0.5×',833,49)
     g.fillStyle='#af4569';g.fillRect(0,74,960*frame/frames,4)
     if(frame===102&&step===2)fs.writeFileSync(path.join(output,'倾听.png'),canvas.toBuffer('image/png'))
     if(!child.stdin.write(canvas.data()))await once(child.stdin,'drain')
   }
 }
 child.stdin.end()
 if((await done)[0]!==0)throw Error('Video encode failed')
 console.log(dest,frames*1.5)
}
main().catch(e=>{console.error(e);process.exitCode=1})
