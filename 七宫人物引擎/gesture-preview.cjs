// Offline preview uses exactly the same continuous cuts as the workshop.
const {root,read}=require('./b-local.cjs')
const {createCanvas,GlobalFonts}=require('@napi-rs/canvas')
const fs=require('node:fs'),path=require('node:path'),{spawn}=require('node:child_process')
const {once}=require('node:events'),assert=require('node:assert/strict')
const version=require('./package.json').version,dir=path.join(root,'Previews',version)
function encode(canvas,title){
 const ff=spawn(process.env.FFMPEG||'ffmpeg',['-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgba','-s',canvas.width+'x'+canvas.height,'-r','30','-i','-','-an','-c:v','libx264','-threads','2','-crf','15','-preset','veryfast','-pix_fmt','yuv420p','-movflags','+faststart',path.join(dir,title+'.mp4')],{windowsHide:true,stdio:['pipe','ignore','inherit']})
 const done=once(ff,'close')
 return {
   async write(){if(!ff.stdin.write(canvas.data()))await once(ff.stdin,'drain')},
   async close(){ff.stdin.end();assert.equal((await done)[0],0)}
 }
}
async function render(){
 fs.mkdirSync(dir,{recursive:true})
 const {meta,lib,rig,ctl,imgs}=await read()
 const film=require('./gesture-pose.js').reel(ctl,lib),scene=require('./scene.js')(rig,meta,imgs)
 const font='C:/Windows/Fonts/msyh.ttc'
 if(fs.existsSync(font))GlobalFonts.registerFromPath(font,'StudioText')
 const art=createCanvas(960,1440),ctx=art.getContext('2d');ctx.scale(2,2)
 const page=createCanvas(1480,932),g=page.getContext('2d')
 const board=createCanvas(1600,564),b=board.getContext('2d')
 const single=process.argv.includes('--still')
 const movies=single?[]:[encode(art,'七宫V'+version+'_五个动作连播'),encode(page,'五连播_全身和表情特写')]
 const label=(c,s,x,y,size=23,color='#54263e',align='left')=>{
   c.font='bold '+size+'px StudioText';c.fillStyle=color;c.textAlign=align;c.fillText(s,x,y)
 }
 b.fillStyle='#fffaf7';b.fillRect(0,0,1600,564)
 label(b,'七宫    /    五个日常与魔法动作',24,47,28)
 label(b,'B  款     ·     V'+version,1578,46,20,'#993956','right')
 const stills=[56,150,281,355,519]
 const total=Math.ceil(film.duration*30)
 for(let k=0;k<total;k++){
   const i=stills.indexOf(k)
   if(single&&i<0)continue
   const t=k/30,s=film.sample(t),p=ctl.decorate(s.raw,t,{wind:1,breeze:.5})
   const j=film.cuts.findIndex(([id])=>id===s.base),title=lib.actions[s.base].title
   scene(ctx,p,{backdrop:'dawn'})
   g.fillStyle='#fffaf7';g.fillRect(0,0,1480,932)
   label(g,'0'+(j+1)+'   /   '+title,24,49,30)
   label(g,'七宫动作工坊    ·    V'+version,1456,46,21,'#993956','right')
   g.drawImage(art,24,74,510,765)
   // Same raster and timestamp, with a fixed window for judging hand paths.
   g.drawImage(art,0,30,960,816,556,74,900,765)
   for(const [n,[id]]of film.cuts.entries()){
     const x=24+n*231
     label(g,lib.actions[id].title,x,891,23,n===j?'#9c204c':'#947883')
   }
   label(g,t.toFixed(2)+'  /  '+film.duration.toFixed(2)+' s',1456,891,20,'#8c5267','right')
   g.fillStyle='#f1dde3';g.fillRect(24,910,1432,5)
   g.fillStyle='#ad3962';g.fillRect(24,910,1432*(k+1)/total,5)
   if(i>=0){
     assert.equal(j,i)
     fs.writeFileSync(path.join(dir,title+'.png'),page.toBuffer('image/png'))
     b.drawImage(art,19+i*315,72,302,453)
     label(b,title,170+i*315,553,19,'#67354c','center')
   }
   await Promise.all(movies.map(m=>m.write()))
 }
 await Promise.all(movies.map(m=>m.close()))
 fs.writeFileSync(path.join(dir,'五个动作一览.png'),board.toBuffer('image/png'))
 console.log('PASS',film.duration,total)
}
render().catch(e=>{console.error(e);process.exitCode=1})
