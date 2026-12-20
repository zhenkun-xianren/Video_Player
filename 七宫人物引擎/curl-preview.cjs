// Compare the two contact solvers with the same depth curves, gesture and gusts.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {spawn}=require('node:child_process'),{once}=require('node:events')
const {createCanvas,GlobalFonts}=require('@napi-rs/canvas')
const {root,read}=require('./b-local.cjs'),kit=require('./action-kit.js')
const version=require('./package.json').version,folder=path.join(root,'Previews',version)
async function main(){
 const {meta,lib,rig,imgs}=await read()
 const pack=require('./hair-depth-examples.json')
 const {model,engine}=kit.install(rig,meta,lib,pack)
 const scene=require('./scene.js')(rig,model,imgs)
 const before=path.resolve(process.env.QG_PREVIOUS||path.join(root,'Work',version,'source-0721'))
 const old=await require(path.join(before,'b-local.cjs')).read()
 const prev=require(path.join(before,'action-kit.js')).install(old.rig,old.meta,old.lib,pack)
 const oldScene=require(path.join(before,'scene.js'))(old.rig,prev.model,old.imgs)
 const font='C:/Windows/Fonts/msyh.ttc'
 if(fs.existsSync(font))GlobalFonts.registerFromPath(font,'StudioText')
 fs.mkdirSync(folder,{recursive:true})
 const output=path.join(folder,'侧发防穿透_新旧对照.mp4')
 const frame=createCanvas(1200,1024),g=frame.getContext('2d'),fps=30
 const still=process.argv.includes('--still')
 const proc=!still&&spawn(process.env.FFMPEG||'ffmpeg',['-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgba','-s','1200x1024','-r',String(fps),'-i','-','-an','-c:v','libx264','-crf','15','-pix_fmt','yuv420p','-preset','veryfast','-movflags','+faststart',output],{windowsHide:true,stdio:['pipe','ignore','inherit']})
 const done=!still&&once(proc,'close')
 function text(s,x,y,size,color='#452537',align='left'){
   g.textAlign=align;g.font='bold '+size+'px StudioText';g.fillStyle=color;g.fillText(s,x,y)
 }
 let count=0
 for(const [i,a]of pack.actions.entries()){
   const n=Math.round(fps*a.duration)
   const hero=Math.round(fps*[1.4,2.3,2.54][i])
   for(let k=0;k<n;k++,count++){
     if(still&&k!==hero)continue
     const t=k/fps,time=count/fps
     g.fillStyle='#fffbf9';g.fillRect(0,0,1200,1024)
     text(a.title,26,45,30);text('侧发防穿透    /    V'+version+'       0'+(i+1)+'   /   03',1172,44,19,'#92355b','right')
     const p=engine.decorate(engine.pose(a.id,t),time,{wind:1,breeze:.38,air:time,articulation:[0,0,0]})
     const key=i===1?'R':'L'
     let latest
     for(let col=0;col<2;col++){
       const x=24+584*col
       text(col?'V0.7.22   接触期间保持前后顺序':'V0.7.21   原遮挡',x+2,82,19,col?'#983256':'#775966')
       g.save();g.beginPath();g.rect(x,97,568,852);g.clip()
       g.translate(x,97)
       const width=222
       g.scale(568/width,568/width);g.translate(-[219,26,241][i],-57)
       if(col)latest=scene(g,p,{backdrop:'dawn'})
       else oldScene(g,prev.engine.decorate(prev.engine.pose(a.id,t),time,{wind:1,breeze:.38,air:time,articulation:[0,0,0]}),{backdrop:'dawn'})
       g.restore()
     }
     text('相同动作、发束深度与风场    /    '+t.toFixed(2)+' s',26,990,19,'#775966')
     const held=latest.curlOrder
     const blocked=(held[key]^held.desired[key])&held.busy[key]
     const labels={finger:'手指',palm:'手掌',cuff:'袖口',arm:'前臂',upper:'上袖'}
     const active=new Set(latest.hairContact.contacts.filter(c=>c.side===key).map(c=>c.type))
     const parts=Object.keys(labels).filter(k=>active.has(k)).map(k=>labels[k])
     text((key==='R'?'右臂':'左臂')+'  ·  '+(blocked?'保持原层次    ':'')+(parts.length?parts.join('   '):'未接触'),610,990,18,'#933457')
     g.fillStyle='#f4dee6';g.fillRect(24,1011,1152,4)
     g.fillStyle='#a23562';g.fillRect(24,1011,1152*(k+1)/n,4)
     if(k===hero)fs.writeFileSync(path.join(folder,'侧发防穿透_'+a.id+'.png'),frame.toBuffer('image/png'))
     if(!still&&!proc.stdin.write(frame.data()))await once(proc.stdin,'drain')
   }
 }
 if(still)return
 proc.stdin.end();assert.equal((await done)[0],0);console.log(output,count)
}
main().catch(e=>{console.error(e);process.exitCode=1})
