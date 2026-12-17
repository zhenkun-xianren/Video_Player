const fs=require('fs'),path=require('path'),{createCanvas,GlobalFonts}=require('@napi-rs/canvas')
const {read,root}=require('./local.cjs'),{spawn}=require('child_process'),{once}=require('events')
const folder=path.join(root,'Previews',require('./package.json').version)
const fontFile='C:/Windows/Fonts/msyh.ttc'
if(fs.existsSync(fontFile))GlobalFonts.registerFromPath(fontFile,'StudioText')
const timecodes=[0,1.6,4.9,5.28,6.3,12.3]
function panel(g,session,index,t,x,y,w,h,zoom){
 const {rig,meta,ctl,imgs}=session
 const p=ctl.decorate(ctl.pose('demo',t),t),q=rig.solve(meta,p)
 const [cx,cy]=q.points[4]
 g.save()
 g.beginPath();g.rect(x,y,w,h);g.clip()
 g.fillStyle=index?'#f5e9e7':'#f1eaf1';g.fillRect(x,y,w,h)
 g.translate(x+w/2,y+h/2);g.scale(zoom,zoom);g.translate(-cx,-cy)
 rig.draw(g,meta,imgs,p)
 g.restore()
}
async function main(){
 if(!process.argv[2])throw Error('Pass the V0.4.0 engine source directory')
 const sessions=await Promise.all([require(path.resolve(process.argv[2],'local.cjs')).read(),read()])
 fs.mkdirSync(folder,{recursive:true})
 const sheet=createCanvas(1144,1070),g=sheet.getContext('2d')
 g.fillStyle='#fffbfa';g.fillRect(0,0,1144,1070)
 g.fillStyle='#392436';g.font='bold 25px StudioText';g.fillText('画面左侧  ·  手腕与袖口',28,46)
 g.fillStyle='#806879';g.font='16px StudioText';g.fillText('每组左边为 V0.4.0，右边为 V0.4.1',825,44)
 for(const [i,t] of timecodes.entries()){
   const x=28+(i%2)*552,y=72+Math.floor(i/2)*325
   for(const [n,session] of sessions.entries()){
     panel(g,session,n,t,x+n*271,y+40,266,262,4.95)
     g.fillStyle=n?'#942950':'#716173';g.font='bold 17px Arial'
     g.fillText((n?'V0.4.1':'V0.4.0')+'     '+t.toFixed(2)+' s',x+n*271+8,y+24)
   }
 }
 fs.writeFileSync(path.join(folder,'手腕六姿势对照.png'),sheet.toBuffer('image/png'))
 if(process.argv.includes('--sheet'))return
 const c=createCanvas(1200,672),p=c.getContext('2d')
 const output=path.join(folder,'挥手侧手腕对照.mp4')
 const ff=spawn(process.env.FFMPEG||'ffmpeg',['-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgba','-s','1200x672','-r','30','-i','-','-an','-vcodec','libx264','-pix_fmt','yuv420p','-crf','15','-preset','veryfast','-movflags','+faststart',output],{windowsHide:true,stdio:['pipe','ignore','inherit']})
 const done=once(ff,'close')
 for(let i=0;i<480;i++){
   const t=i/30
   p.fillStyle='#fffbfa';p.fillRect(0,0,1200,672)
   for(const [n,session] of sessions.entries()){
     panel(p,session,n,t,600*n+4,64,592,598,5.3)
     p.fillStyle=n?'#902b4e':'#665367';p.font='bold 24px Arial'
     p.fillText((n?'V0.4.1':'V0.4.0'),20+n*600,42)
     p.font='18px Consolas';p.fillText(t.toFixed(2)+' s',n*600+482,42)
   }
   p.fillStyle='#942950';p.fillRect(0,666,1200*(i+1)/480,6)
   if(!ff.stdin.write(c.data()))await once(ff.stdin,'drain')
 }
 ff.stdin.end()
 const [code]=await done
 if(code!==0)throw Error('Wrist video render failed')
 console.log(output)
}
main().catch(e=>{console.error(e);process.exitCode=1})