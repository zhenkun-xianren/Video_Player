// Render each version from its own simulator. The pose and camera must
// agree. The elbows may open out, but the hand targets must stay put.
const {createCanvas,GlobalFonts}=require('@napi-rs/canvas')
const {spawn}=require('node:child_process'),{once}=require('node:events')
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {read,root}=require('./b-local.cjs'),version=require('./package.json').version
async function run(){
 const src=path.resolve(process.argv[2]||path.join(root,'Work',version,'source-081'))
 const old=k=>require(path.join(src,k)),out=path.join(root,'Previews',version)
 assert.equal(old('package.json').version,'0.8.1')
 fs.mkdirSync(out,{recursive:true})
 const now=await read(),prev=old('b-local.cjs').bind()
 assert.deepEqual(prev.meta.layers,now.meta.layers)
 assert.deepEqual(prev.lib.actions,now.lib.actions)
 const films=[old('gesture-pose.js').reel(prev.ctl,prev.lib),require('./gesture-pose.js').reel(now.ctl,now.lib)]
 const models=[prev,now]
 const font='C:/Windows/Fonts/msyh.ttc'
 if(fs.existsSync(font))GlobalFonts.registerFromPath(font,'StudioText')
 const canvas=createCanvas(1184,716),g=canvas.getContext('2d')
 const title=(text,x,y,size,color,align='left')=>{
   g.textAlign=align;g.fillStyle=color;g.font='bold '+size+'px StudioText';g.fillText(text,x,y)
 }
 const file=path.join(out,'上臂和前臂_新旧对照.mp4')
 const ff=spawn(process.env.FFMPEG||'ffmpeg',['-loglevel','error','-y','-f','rawvideo','-s','1184x716','-pix_fmt','rgba','-r','30','-i','-','-an','-c:v','libx264','-crf','14','-threads','2','-pix_fmt','yuv420p','-preset','veryfast','-movflags','+faststart',file],{windowsHide:true,stdio:['pipe','ignore','inherit']})
 const done=once(ff,'close')
 const total=360
 for(let i=0;i<total;i++){
   // Half speed, from the open palms to the two lifts and release.
   const t=7.2+i/60
   g.fillStyle='#fffaf7';g.fillRect(0,0,1184,716)
   title('上臂与前臂的衔接',24,49,29,'#50293f')
   title('五连播   /   '+t.toFixed(2)+' s     ·     0.5 ×',1160,46,21,'#963655','right')
   let before
   for(const [j,{ctl,meta,rig}]of models.entries()){
     const s=films[j].sample(t),p=ctl.decorate(s.raw,t,{wind:1,breeze:.5})
     const x=24+j*578
     g.save();g.beginPath();g.rect(x,76,558,558);g.clip()
     g.translate(x,76);g.scale(2.25,2.25);g.translate(-32,-111)
     g.drawImage(now.imgs.dawn,0,0,480,720)
     const q=rig.draw(g,meta,now.imgs,p)
     const markers=[q.points[4],q.points[5],q.left[2],q.left[3],q.head,q.torso,q.shoeR,q.shoeL]
     if(j===0)before=markers
     else assert(Math.max(...markers.flat().map((v,i)=>Math.abs(v-before.flat()[i])))<1e-5,'hand or torso drift at '+t)
     g.restore()
     title(j?'V'+version+'    大臂展开，肘部顺接':'V0.8.1    原版',x,677,23,j?'#9a2a53':'#695062')
   }
   g.fillStyle='#f1dfe3';g.fillRect(24,696,1136,4)
   g.fillStyle='#aa365e';g.fillRect(24,696,1136*(i+1)/total,4)
   if(i===66||i===324)fs.writeFileSync(path.join(out,'肘部衔接_'+t.toFixed(2)+'秒.png'),canvas.toBuffer('image/png'))
   if(!ff.stdin.write(canvas.data()))await once(ff.stdin,'drain')
 }
 ff.stdin.end();assert.equal((await done)[0],0)
 console.log('PASS',total,'paired frames, identical skeletons')
}
run().catch(err=>{console.error(err);process.exitCode=1})
