// Compare two real playback engines with the same B rig, JSON pack and
// uninterrupted controller clocks. Do not seek to neutral between clips.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {spawn}=require('node:child_process'),{once}=require('node:events')
const {createCanvas,GlobalFonts}=require('@napi-rs/canvas')
const {read,root}=require('./b-local.cjs'),version=require('./package.json').version
const pack=require('./layer-examples.json')
const out=path.join(root,'Previews',version)
async function main(){
 const old=path.resolve(process.argv[2]||path.join(root,'Work',version,'source-0711'))
 const directories=[old,__dirname]
 const players=await Promise.all(directories.map(async dir=>{
   const {meta,lib,imgs,rig}=await require(path.join(dir,'b-local.cjs')).read()
   const {engine,model}=require(path.join(dir,'action-kit.js')).install(rig,meta,lib,pack)
   const scene=require(path.join(dir,'scene.js'))(rig,model,imgs)
   return {scene,engine,player:engine.player('listen'),version:require(path.join(dir,'package.json')).version}
 }))
 assert.equal(players[0].version,'0.7.11')
 const font='C:/Windows/Fonts/msyh.ttc'
 if(fs.existsSync(font))GlobalFonts.registerFromPath(font,'StudioText')
 fs.mkdirSync(out,{recursive:true})
 const W=1160,H=960,fps=30,c=createCanvas(W,H),g=c.getContext('2d')
 const output=path.join(out,'自动衔接_新旧版连续对照.mp4')
 const proc=spawn(process.env.FFMPEG||'ffmpeg',['-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgba','-s',W+'x'+H,'-r',String(fps),'-i','-','-an','-c:v','libx264','-crf','15','-pix_fmt','yuv420p','-preset','veryfast','-movflags','+faststart',output],{windowsHide:true,stdio:['pipe','ignore','inherit']})
 const done=once(proc,'close')
 function label(str,x,y,size,color='#421e35',align='left'){
   g.textAlign=align;g.font='bold '+size+'px StudioText';g.fillStyle=color;g.fillText(str,x,y)
 }
 const steps=[['listen',1.28,'侧耳倾听'],['mixListen',1.72,'倾听  →  侧耳点头'],['mixGuide',1.88,'侧耳点头  →  双手引导'],['mixWaveNod',1.55,'双手引导  →  挥手点头'],['lift',2.8,'挥手点头  →  抬手回应']]
 const total=steps.reduce((a,s)=>a+s[1],0)
 let start=0,index=0,last=0
 for(let f=0;f<Math.round(total*fps);f++){
   const t=f/fps
   if(index+1<steps.length&&t>=start+steps[index][1]){
     start+=steps[index++][1]
     for(const {player}of players){player.advance(start-last);player.play(steps[index][0])}
     last=start
   }
   g.fillStyle='#fffaf7';g.fillRect(0,0,W,H)
   for(const [i,{scene,player,engine,version}]of players.entries()){
     const left=20+570*i
     player.advance(t-last)
     const p=engine.decorate(player.sample(),t,{wind:1,breeze:.35,air:t,articulation:[0,0,0]})
     label((i?'自动衔接':'上一版')+'    V'+version,left+3,41,24,i?'#a52e57':'#785865')
     label(i?'同一动作库':'同一时间轴',left+546,40,17,'#8a727d','right')
     g.save();g.translate(left,61);g.scale(550/480,550/480)
     g.beginPath();g.rect(0,0,480,720);g.clip();scene(g,p,{backdrop:'dawn'});g.restore()
   }
   last=t
   label(steps[index][2],24,931,24)
   label(t.toFixed(2)+' s',1135,930,21,'#8f425d','right')
   g.fillStyle='#f3e1e7';g.fillRect(20,949,1120,4)
   g.fillStyle='#a63060';g.fillRect(20,949,1120*t/total,4)
   if([55,110,166].includes(f))fs.writeFileSync(path.join(out,'衔接对照_'+f+'.png'),c.toBuffer('image/png'))
   if(!proc.stdin.write(c.data()))await once(proc.stdin,'drain')
 }
 proc.stdin.end()
 assert.equal((await done)[0],0)
 console.log(output,Math.round(total*fps))
}
main().catch(e=>{console.error(e);process.exitCode=1})
