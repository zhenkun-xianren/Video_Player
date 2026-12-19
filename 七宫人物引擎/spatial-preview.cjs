// Render the production rig and a second view of the same solved joints.
// The visible markers are editor aids. No marker enters an exported pose.
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict')
const {spawn}=require('node:child_process'),{once}=require('node:events')
const {createCanvas,GlobalFonts}=require('@napi-rs/canvas')
const {read,root}=require('./b-local.cjs'),kit=require('./action-kit.js')
const example=require('./spatial-examples.json'),version=require('./package.json').version
const dir=path.join(root,'Previews',version)
async function main(){
 const {rig,imgs,lib,meta}=await read()
 const {model,engine}=kit.install(rig,meta,lib,example)
 const scene=require('./scene.js')(rig,model,imgs),fps=30
 fs.mkdirSync(dir,{recursive:true})
 const font='C:/Windows/Fonts/msyh.ttc'
 if(fs.existsSync(font))GlobalFonts.registerFromPath(font,'StudioText')
 const frame=createCanvas(1280,900),g=frame.getContext('2d')
 const surface=createCanvas(960,1440),actor=surface.getContext('2d')
 actor.scale(2,2)
 const output=path.join(dir,'空间目标_全身与手臂联动.mp4')
 const child=spawn(process.env.FFMPEG||'ffmpeg',['-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgba','-s','1280x900','-r',String(fps),'-i','-','-an','-c:v','libx264','-crf','15','-pix_fmt','yuv420p','-preset','veryfast','-movflags','+faststart',output],{windowsHide:true,stdio:['pipe','ignore','inherit']})
 const done=once(child,'close')
 const title=(s,x,y,size,color='#422338',bold=false,align='left')=>{
   g.textAlign=align;g.fillStyle=color;g.font=(bold?'bold ':'')+size+'px StudioText';g.fillText(s,x,y)
 }
 const colors={L:'#056d66',R:'#a42856'}
 let count=0
 for(const [i,a]of example.actions.entries()){
   const keys=a.contacts[0].keys
   for(let n=0;n<Math.round(a.duration*fps);n++,count++){
     const t=n/fps,now=count/fps
     const p=engine.decorate(engine.pose(a.id,t),now,{wind:1,breeze:.35,air:now,articulation:[0,0,0]})
     const q=scene(actor,p,{backdrop:'dawn'})
     g.fillStyle='#fffbf9';g.fillRect(0,0,1280,900)
     g.drawImage(surface,24,24,568,852)
     title('七宫动作工坊    /    空间目标',628,59,22,'#8c3256',true)
     title(String(i+1).padStart(2,'0')+'    /    '+String(example.actions.length).padStart(2,'0'),1240,59,19,'#896476',true,'right')
     title(a.title,627,123,39,'#422338',true)
     title(t<keys[1][0]?'伸手':t<keys[2][0]?'停留':'收手',1240,119,23,'#9c2e55',true,'right')
     g.save();g.translate(628,152);g.scale(1.4,1.4);g.translate(-21,-44)
     g.beginPath();g.rect(21,44,438,338);g.clip();g.drawImage(surface,0,0,480,720)
     for(const c of a.contacts){
       const R=c.hand==='R',coords=R?q.points.slice(2):q.left,at=kit.anchor(model,q,c.target)
       const tip=kit.probe(model,R?q.hand:q.handL,R?q.rightHand:q.leftHand,c.hand,c.point)
       g.beginPath();g.moveTo(...coords[0]);for(const point of [...coords.slice(1,3),tip])g.lineTo(...point)
       g.lineWidth=3;g.lineJoin='round';g.strokeStyle='#fffa';g.stroke()
       g.lineWidth=1.4;g.strokeStyle=colors[c.hand];g.stroke()
       for(const pt of coords.slice(0,3)){
         g.beginPath();g.arc(...pt,3,0,2*Math.PI);g.fillStyle='white';g.fill();g.stroke()
       }
       g.beginPath();g.arc(...at,7,0,Math.PI*2);g.lineWidth=4.5;g.strokeStyle='white';g.stroke()
       g.lineWidth=2;g.strokeStyle=colors[c.hand];g.stroke()
     }
     g.restore()
     for(const [j,c]of a.contacts.entries()){
       const name=(c.hand==='R'?'右手':'左手')+' · '+(c.point==='index'?'食指':'掌心')
       const at=kit.anchor(model,q,c.target)
       const where=example.anchors[c.target]?'画面定点':'跟随额侧'
       title(name,632,679+j*45,21,colors[c.hand],true)
       title(where+'    ( '+at.map(Math.round).join(', ')+' )',1240,679+j*45,20,'#694456',false,'right')
     }
     const x=629,y=784,w=611
     g.fillStyle='#eadde2';g.fillRect(x,y,w,8)
     g.fillStyle='#a3315c';g.fillRect(x,y,w*t/a.duration,8)
     for(const [time]of keys.slice(1,-1)){
       g.fillStyle='#764563';g.fillRect(x+time/a.duration*w,y-4,2,16)
     }
     title('肩  →  肘  →  腕  →  触点',630,843,20,'#745166')
     title(t.toFixed(2)+'   /   '+a.duration.toFixed(2)+' s',1240,843,20,'#8c3256',true,'right')
     if(n===45)fs.writeFileSync(path.join(dir,'空间目标_'+a.id+'.png'),frame.toBuffer('image/png'))
     if(!child.stdin.write(frame.data()))await once(child.stdin,'drain')
   }
 }
 child.stdin.end();assert.equal((await done)[0],0)
 console.log(output,count)
}
main().catch(e=>{console.error(e);process.exitCode=1})
