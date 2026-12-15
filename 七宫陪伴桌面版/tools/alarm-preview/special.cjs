// Desktop-only animation. All lengths are in the portrait display's 480 x 800 space.
const {createCanvas,GlobalFonts,Path2D,loadImage}=require('@napi-rs/canvas');
const fs=require('node:fs'),path=require('node:path');
const base=path.resolve(__dirname,'../../..');
const root=process.env.QG || (fs.existsSync(path.join(base,'outputs'))?base:path.dirname(base));
// These are unmodified full-body frames. No hand, cuff, limb, or garment overlays.
const crypto=require('node:crypto');
const assert=require('node:assert/strict');
const D=5.60;
const intro=650;
const clips=[
  ['action-speak',90,30,'beadf81b94dcf8a2d370950b302397c285081fcec09efd54851be0558acf3466'],
  ['transition-greet',300,6,'df03a8c5ca2db55cd3750ca900d50584b832ce40c530a7b241bcdaf91ddcc68a'],
  ['action-greet',0,30,'08f3a11980f5cf07885943c03a9ca6ff8d2bc3428e45a0d03ce90771877a8b3c']
];
const strip=[];
const clamp=x=>Math.max(0,Math.min(1,x)),mix=(a,b,x)=>a+(b-a)*x;
const ease=x=>{x=clamp(x);return x*x*(3-2*x)};
const tween=(t,a,b)=>ease((t-a)/(b-a));
const rad=Math.PI/180;
const ink='#5b3040';

let g,bg;
const group=(x,y,r,draw)=>{g.save();g.translate(x,y);g.rotate(r);draw();g.restore()};
function grad(x,y,u,v,...cols){let b=g.createLinearGradient(x,y,u,v);cols.forEach((col,i)=>b.addColorStop(i/(cols.length-1),col));return b}
function paint(p,fill,line,w=1){
 if(fill){g.fillStyle=fill;g.fill(p)}
 if(line){g.lineWidth=w;g.strokeStyle=line;g.stroke(p)}
}
function pathD(d,f,s,w){paint(new Path2D(d),f,s,w)}
function line(x,y,u,v,c,w){g.beginPath();g.moveTo(x,y);g.lineTo(u,v);g.strokeStyle=c;g.lineWidth=w;g.stroke()}
function disc(x,y,r,c,s,w=1){g.beginPath();g.arc(x,y,r,0,Math.PI*2);if(c){g.fillStyle=c;g.fill()}if(s){g.lineWidth=w;g.strokeStyle=s;g.stroke()}}
function box(x,y,w,h,r,c,outline,sw=1){let p=new Path2D();p.roundRect(x,y,w,h,r);paint(p,c,outline,sw)}
function text(s,x,y,n,c,bold=500,font='QG'){g.font=bold+' '+n+'px '+font;g.fillStyle=c;g.textAlign='center';g.textBaseline='middle';g.fillText(s,x,y)}
function star(x,y,r,c,tilt=0){group(x,y,tilt,()=>{g.scale(r,r);pathD('M0 -1Q.09 -.09 .76 0Q.08 .09 0 1Q-.09 .09 -.76 0Q-.08 -.09 0 -1',c)})}
function glint(x,y,r){if(r<.1)return;g.save();g.shadowBlur=12;g.shadowColor='#ffc551';star(x,y,r,'#ffcf6e');star(x,y,r*.75,'#fffadd');g.restore()}
function arrow(angle,length,width,c){group(0,0,(angle-90)*rad,()=>{
 line(-5,0,length-2,0,c,width);
 pathD(`M${length} 0l-6 -2.9l-5 2.9l5 2.9z`,c)
})}
function clock(h,m,push,spin,done){
 const gold=grad(-35,-45,35,48,'#9b4e38','#ffda7e','#fff2ad','#d49044','#fff6b6','#a65428');
 const body=grad(-22,-60,16,54,'#ff9b86','#cb4459','#9e304e','#632441');
 const metal=grad(0,-8,0,8,'#94522f','#ffffc9','#dda452','#915034')
 for(let side of [-1,1]){
 group(0,0,0,()=>{g.scale(side,1)
 pathD('M16 45L20 57Q24 62 29 57L28 41Z',gold,ink,2)
 line(25,-40,34,-55,ink,7);line(25,-40,34,-55,'#e8ac58',4);
 group(36,-51,.69,()=>{
   disc(0,-15,4.3,gold,ink,1.4)
   pathD('M-19 2Q-17 -15 0 -15Q17 -15 19 2Z',grad(-16,0,16,0,'#9f294a','#ff9b8b','#e95761','#901d48'),ink,1.8)
   pathD('M-13 -5Q-9 -11 -3 -11',null,'#ffe8ba',2)
   box(-21,0,42,5,2.5,gold,ink,1.3)
 })
 })}
 pathD('M-19 -47Q-20 -71 -5 -69L5 -69Q20 -71 19 -47',null,ink,5)
 pathD('M-19 -47Q-20 -71 -5 -69L5 -69Q20 -71 19 -47',null,'#ffca6d',2.6)
 group(0,-73+push*6,0,()=>{
   box(-4,0,8,19,2,gold,ink,1)
   box(-12,-5,24,9,3,done>.01?'#85edc3':'#f6665c',ink,1.6)
   line(-9,-3,5,-3,'#ffebbc',1.55)
 })
 box(46,-7,13,14,4,metal,ink,1.5)
 group(60,0,0,()=>{
   box(-5,-12,12,24,3,metal,ink,1.5)
   for(let i=-12;i<11;i+=4){
      let y=i+(spin*16)%4
      if(y>-10 && y<10)line(-3,y,5,y,'#8f5335',1.1)
   }
 })
 disc(0,2,53,body,ink,2.1);disc(0,-1,50,gold,ink,1.4)
 disc(0,-1,46,grad(-20,-50,20,50,'#852944','#ec7277','#872043'),ink,.9)
 disc(0,-1,43.2,'#fff3d4','#753137',1.5)
 disc(0,-1,41.6,grad(0,-43,0,34,'#e0a76e','#fff1c9','#fff9e7','#ffe4ad'))
 for(let j=0;j<60;j++){
   group(0,-1,j*Math.PI/30,()=>line(0,-40,0,j%5? -38.4:-36.4,j%5?'#ba8b67':'#612940',j%5?.7:1.8))
 }
 for(let j=1;j<=12;j++){
   let a=j*Math.PI/6
   text(''+j,Math.sin(a)*31.5,-1-Math.cos(a)*31.5, j%3==0?11:9.5,'#442033',800,'Georgia')
 }
 disc(0,-1,23.5,null,'#d39a53',.65)
 star(-14,-10,3,'#e9bc69');star(14,-10,3,'#e9bc69')
 group(0,-1,0,()=>{arrow((h+m/60)*30,22,3.2,'#44253b');arrow(m*6,30,2.2,'#b92343');disc(0,0,4,'#ffbf53',ink,1.2);disc(0,0,1.6,ink)})
 pathD('M-40 -25Q-26 -49 0 -48',null,'#fff7cc',1.6)
 pathD('M-47 2Q-46 19 -37 26',null,'#fcdfb1',1.2)
 if(done>.01)group(-33,36,0,()=>{
  g.scale(done,done)
  disc(0,0,14,'#ffdc87','#692e39',1.7);disc(0,0,11.3,'#15725e')
  pathD('M-6 0L-1 5L7 -5',null,'#fffce7',3.3)
 })
}

// All effects are placed on the background, before the only actor draw call.
function dial(t){
 const emerge=tween(t,1.06,1.50);
 const dismiss=tween(t,4.45,4.95);
 const confirm=tween(t,3.97,4.14);
 const press=tween(t,3.88,3.99)*(1-tween(t,4,4.12));
 const turns=tween(t,1.48,2.11)+tween(t,2.49,3.16)+tween(t,3.45,3.88);
 const total=360+30*turns;
 const w=emerge*(1-dismiss);
 const lift=tween(t,2.59,3.22);
 const x=49-6*lift+31*(1-emerge)+13*dismiss;
 const y=161+59*(1-emerge)-40*lift+26*dismiss+3*Math.sin((t-1.4)*3.4)+3*press;
 const r=(.703-.083*lift)*w*(1+.032*Math.sin(Math.PI*tween(t,1.32,1.67)));
 return {x,y,r,turns,total,confirm,press};
}

function pulse(t,x,y,start,duration,n,from,to){
 const u=(t-start)/duration;
 if(u<0||u>=1)return;
 for(let i=0;i<n;i++){
   const a=i*Math.PI*2/n+u*.6;
   const q=mix(from,to,ease(u));
   glint(x+q*Math.cos(a),y+q*Math.sin(a),Math.sin(u*Math.PI)*(3+i%3*2.1));
 }
}

function effects(t){
 g.save();
 g.beginPath();g.rect(0,57,480,651);g.clip();
 drawEffects(t);
 g.restore();
}
function drawEffects(t){
 const p=dial(t);
 if(t<.98||t>5.06)return;
 if(p.r>.005){
   group(p.x,p.y,0,()=>{
     g.scale(p.r,p.r);
     g.save();g.shadowColor='#ffcd7b';g.shadowBlur=21;
     disc(0,0,53,'#fac36e');g.restore();
     clock(Math.floor(p.total/60),p.total%60,p.press,p.turns,p.confirm);
   });
 }
 // A little light rises from the palm and returns to the setting knob.
 if(t>.99 && t<1.73){
   let v=tween(t,1.02,1.39)*(1-tween(t,1.43,1.72));
   group(87,222,0,()=>{
     g.scale(v,.17*v)
     disc(0,0,32,null,'#ffdb89',2.4);
     disc(0,0,24,null,'#fffbc7',1.8);
   });
   glint(86,219-10*v,7*v);
 }
 pulse(t,p.x,p.y,1.06,.64,13,8,65);
 pulse(t,p.x,p.y,3.96,.55,12,37,70);
 pulse(t,p.x,p.y,4.53,.47,13,44,4);
 if(t>=3.36 && t<4.4){
   let k=tween(t,3.36,3.58)*(1-tween(t,4.19,4.4));
   glint(85,119+4*Math.sin(t*11),8*k);
 }
 for(const s of [2.11,3.16,3.92]){
   const u=(t-s)/.25;
   if(u>=0&&u<1)glint(p.x+16,p.y-48-6*u,8*Math.sin(u*Math.PI));
 }
}

function ui(t){
 const value=dial(t);
 const mins=Math.round(value.total);
 const time='0'+Math.floor(mins/60)+':'+String(mins%60).padStart(2,'0');
 const active=t>=.98 && t<4.94;
 box(10,10,116,46,8,'#2c1038');
 text('返回菜单',68,32,20,'white');
 box(346,10,124,46,8,'#35164b');
 text(active?'轻触打断':'正在听',408,32,20,'white');
 box(10,708,460,87,10,'rgba(34,17,46,.88)','#ae88a59e',1);
 if(t>=1.46)text((t>=4?'闹钟 ':'调时 ')+time,98,722,19,t>=4?'#ffdbc0':'#ffe7ab');
 text(t<.98?'你':'七宫',240,722,20,'#ffd7ee');
 let words=t<.98?'明早七点半叫我起床。':t<4?'我来把闹钟调到明早七点半。':'闹钟已设好，明天07:30提醒你。';
 text(words,240,754,20,'#fff');
}
async function init(){
 GlobalFonts.registerFromPath('C:/Windows/Fonts/msyh.ttc','QG');
 GlobalFonts.registerFromPath('C:/Windows/Fonts/georgiab.ttf','Georgia');
 const index=fs.readFileSync(path.join(root,'outputs/程序5_七宫对话_20261213/SD/QIGONG/INDEX.BIN'));
 assert.equal(crypto.createHash('sha256').update(index).digest('hex'),'19bb885304d24077b566e581061cf79cb04f640be122705e463d837e118aa660');
 strip.length=0;
 let end=intro;
 for(const [key,start,count,hash] of clips){
   const png=fs.readFileSync(path.join(root,'七宫陪伴桌面版/motion',key+'.png'));
   assert.equal(crypto.createHash('sha256').update(png).digest('hex'),hash,key);
   const atlas=await loadImage(png);
   assert.equal(atlas.width,1920);
   for(let j=0;j<count;j++){
     let id=start+j, ms=index.readUInt16LE(1664+id*16+12);
     assert(ms>0);
     end+=ms;
     strip.push({id,key,j,atlas,ms,end});
   }
 }
 assert.equal(strip.length,66);
 const data=fs.readFileSync(path.join(root,'outputs/程序5_语音切换背景V20_20261214/SD/QIGONG/BG20.PAK'))
 const bank=172032*7;
 const pal=Buffer.from(index.subarray(64,64+1024));
 data.copy(pal,64,bank,bank+128)
 bg=createCanvas(480,800)
 let b=bg.getContext('2d'),p=b.createImageData(480,800);
 for(let y=0;y<800;y++)for(let x=0;x<480;x++){
  let i=data[bank+512+320*Math.floor((y*2+1)/3)+Math.floor((x*2+1)/3)]-16;
  let col=pal.readUInt32LE((i+16)*4)
  p.data.set([col>>16&255,col>>8&255,col&255,255],(480*y+x)*4)
 }
 b.putImageData(p,0,0)
}

function at(t){return strip.find(row=>row.end>t*1000)||strip[strip.length-1]}
function render(c,t,mode='all'){
 g=c.getContext('2d');
 g.save();
 g.scale(c.width/480,c.width/480);
 g.lineJoin='round';g.lineCap='round';
 g.imageSmoothingEnabled=true;g.imageSmoothingQuality='medium';
 g.clearRect(0,0,480,800);
 if(mode==='all'||mode==='plate')g.drawImage(bg,0,0);
 if(mode!=='actor')effects(t);
 if(mode==='all'||mode==='plate')ui(t);
 const row=at(t);
 if(mode!=='plate'&&mode!=='prop'){
   const {atlas,j}=row;
   g.drawImage(atlas,(j%6)*320,Math.floor(j/6)*480,320,480,0,0,480,720);
 }
 g.restore();
 return row.id;
}
module.exports={render,init,D,createCanvas,strip,at,dial};
