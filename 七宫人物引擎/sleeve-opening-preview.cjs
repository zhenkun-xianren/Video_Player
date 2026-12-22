// Render each version from its own simulator. The pose and camera must
// agree, including the elbows. Use each build's own layer binding.
const {createCanvas,GlobalFonts}=require('@napi-rs/canvas')
const {spawn}=require('node:child_process'),{once}=require('node:events')
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {read,root}=require('./b-local.cjs'),version=require('./package.json').version
async function run(){
 const neck=process.argv.includes('--neck'),prior=neck?'0.8.3':'0.8.2'
 const fallback=path.join(root,'Work',neck?'0.8.4':'0.8.3','source-'+prior.replaceAll('.',''))
 const src=path.resolve(process.argv.slice(2).find(x=>!x.startsWith('--'))||fallback)
 const old=k=>require(path.join(src,k)),out=path.join(root,'Previews',version)
 assert.equal(old('package.json').version,prior)
 fs.mkdirSync(out,{recursive:true})
 const [now,prev]=await Promise.all([read(),old('b-local.cjs').read()])
 assert.equal(prev.meta.scarfB.sha256,now.meta.scarfB.sha256)
 assert.deepEqual(prev.meta.joints,now.meta.joints)
 assert.deepEqual(prev.lib.actions,now.lib.actions)
 const films=[old('gesture-pose.js').reel(prev.ctl,prev.lib),require('./gesture-pose.js').reel(now.ctl,now.lib)]
 const models=[prev,now]
 const font='C:/Windows/Fonts/msyh.ttc'
 if(fs.existsSync(font))GlobalFonts.registerFromPath(font,'StudioText')
 const canvas=createCanvas(1184,716),g=canvas.getContext('2d')
 const title=(text,x,y,size,color,align='left')=>{
   g.textAlign=align;g.fillStyle=color;g.font='bold '+size+'px StudioText';g.fillText(text,x,y)
 }
 const subject=neck?'头颈与围巾':'上臂与袖口'
 const file=path.join(out,subject+'_新旧对照.mp4')
 const ff=spawn(process.env.FFMPEG||'ffmpeg',['-loglevel','error','-y','-f','rawvideo','-s','1184x716','-pix_fmt','rgba','-r','30','-i','-','-an','-c:v','libx264','-crf','14','-threads','2','-pix_fmt','yuv420p','-preset','veryfast','-movflags','+faststart',file],{windowsHide:true,stdio:['pipe','ignore','inherit']})
 const done=once(ff,'close')
 const total=360
 for(let i=0;i<total;i++){
   // Three two-second close-ups at half speed, with no interpolated frames.
   const shot=Math.floor(i/120)
   const t=neck?[0,4.1,11.4][shot]+(i%120)/60:7.2+i/60
   const clip=neck?['侧耳倾听','害羞低头','开心起伏'][shot]:'五连播'
   g.fillStyle='#fffaf7';g.fillRect(0,0,1184,716)
   title(neck?'侧头时的下颌与领口':'上臂与袖口的前后关系',24,49,29,'#50293f')
   title(clip+'   /   '+t.toFixed(2)+' s     ·     0.5 ×',1160,46,21,'#963655','right')
   let before
   for(const [j,{ctl,meta,rig,imgs}]of models.entries()){
     const raw=neck&&shot===0?ctl.pose('listen',t):films[j].sample(t).raw
     const p=ctl.decorate(raw,t,{wind:1,breeze:.5})
     const x=24+j*578
     g.save();g.beginPath();g.rect(x,76,558,558);g.clip()
     g.translate(x,76)
     if(neck){g.scale(3.04,3.04);g.translate(-151,-39)}
     else{g.scale(2.25,2.25);g.translate(-32,-111)}
     g.drawImage(imgs.dawn,0,0,480,720)
     const q=rig.draw(g,meta,imgs,p)
     const markers=[...q.points.slice(0,2),...q.points.slice(3),...q.left.slice(1),q.head,q.torso,q.shoeR,q.shoeL]
     if(j===0)before=markers
     else assert(Math.max(...markers.flat().map((v,i)=>Math.abs(v-before.flat()[i])))<1e-5,'hand or torso drift at '+t)
     g.restore()
     const caption=neck?['下颌与围巾之间露出背景','颈部连接下颌和领口']:['里衬挡住上臂','上臂位于荷叶边和里衬之间']
     title('V'+(j?version:prior)+'    '+caption[j],x,677,23,j?'#9a2a53':'#695062')
   }
   g.fillStyle='#f1dfe3';g.fillRect(24,696,1136,4)
   g.fillStyle='#aa365e';g.fillRect(24,696,1136*(i+1)/total,4)
   if((neck?[84,180,330]:[66,324,342]).includes(i))fs.writeFileSync(path.join(out,subject+'_'+t.toFixed(2)+'秒.png'),canvas.toBuffer('image/png'))
   if(!ff.stdin.write(canvas.data()))await once(ff.stdin,'drain')
 }
 ff.stdin.end();assert.equal((await done)[0],0)
 console.log('PASS',total,'paired frames, identical elbow and hand landmarks')
}
run().catch(err=>{console.error(err);process.exitCode=1})
