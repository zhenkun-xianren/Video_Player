// Desktop-only animation. All lengths are in the portrait display's 480 x 800 space.
const {createCanvas,GlobalFonts,Path2D,loadImage}=require('@napi-rs/canvas');
const fs=require('node:fs'),path=require('node:path');
const base=path.resolve(__dirname,'../../..');
const root=process.env.QG || (fs.existsSync(path.join(base,'outputs'))?base:path.dirname(base));
// V24 nod cells. Each entry is [belt dx,dy, left seam dx,dy, right seam dx,dy, bow dx,dy].
const anchor=[[0,0,0,0,0,0,0,0],
 [0,0,0,0,0,0,0,0],
 [0,0,0,0,0,0,0,-1],
 [0,-1,0,-1,0,-1,0,-3],
 [0,-1,0,-2,0,-1,0,-4],
 [0,2,-1,3,0,3,-1,3],
 [0,7,-1,10,1,8,-1,12],
 [0,11,-3,16,2,13,-2,20],
 [0,14,-3,19,3,16,-2,23],
 [0,11,-3,16,1,15,-2,20],
 [0,7,-2,10,1,8,-2,12],
 [0,3,-1,3,0,3,-1,4],
 [0,0,-1,-2,0,-1,0,-2],
 [-1,1,-1,1,0,2,-1,2],
 [-1,4,-2,6,0,5,-1,7],
 [-1,8,-3,10,0,10,-2,13],
 [-1,11,-3,15,0,13,-2,17],
 [-1,13,-4,16,0,15,-3,21],
 [-1,9,-3,13,0,12,-2,16],
 [0,4,-2,4,0,6,-1,8],
 [0,-1,-1,-2,0,1,0,0],
 [0,-5,0,-5,1,-4,0,-6],
 [0,-5,0,-5,0,-3,0,-6],
 [0,-4,0,-3,0,-3,0,-4],
 [0,-4,-1,-2,0,-2,0,-2],
 [0,-3,-1,-2,0,-2,-1,-1],
 [0,-3,0,-1,0,-1,0,-2],
 [0,-3,0,0,0,-1,0,-2],
 [0,-2,0,0,0,-1,0,-1],
 [0,0,0,0,0,0,0,0]];
const D=6.40;
const clamp=x=>Math.max(0,Math.min(1,x)),mix=(a,b,x)=>a+(b-a)*x;
const ease=x=>{x=clamp(x);return x*x*(3-2*x)};
const tween=(t,a,b)=>ease((t-a)/(b-a));
const rad=Math.PI/180;
const ink='#5b3040';
const pos=(x,y)=>({x,y}),lerp=(a,b,h)=>pos(mix(a.x,b.x,h),mix(a.y,b.y,h));
let g,atlas,bg;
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
function clock(t,h,m,push,spin,done){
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
 if(done>.01)group(39,34,0,()=>{
  g.scale(done,done)
  disc(0,0,14,'#ffdc87','#692e39',1.7);disc(0,0,11.3,'#15725e')
  pathD('M-6 0L-1 5L7 -5',null,'#fffce7',3.3)
 })
}
// Cloth and hands are jointed to the elbow and wrist locations, in front of the original cape.
function velvet(dx,dy,lift){
 group(dx,dy,0,()=>{
   if (lift>.02) {
    // As the arms rise, reveal the side pleats underneath the sleeves.
    let edge=302+11*lift;
    pathD(`M270 275Q300 259 ${edge} 270Q${edge-7} 300 ${edge+9} 335L290 359L265 331Z`,grad(275,304,319,304,'#442139','#753c45','#432439','#673748','#492636'))
    pathD(`M286 280 Q300 305 ${edge} 350 L289 330Z`,'#30172975')
    pathD('M271 285 L315 324L316 331 L267 292Z','#7c453a','#432035',1.2)
    pathD('M277 284 Q294 311 318 326',null,'#b57952',1)
    pathD('M292 309l7 -6l8 6l-7 7z',null,'#d58a49',1.5)
   }
   const v=grad(203,320,315,313,'#432032','#794251','#3f2139','#74394a','#392232','#75444b','#492236')
   pathD('M211 289L235 291L256 309L272 290L308 292L312 365Q281 398 218 375Z',v)
   pathD('M235 294L222 375Q242 382 259 382L257 306Z',grad(220,344,264,347,'#512935','#80515d','#472034'),'#482138',1.3)
   pathD('M259 307L261 381Q286 381 300 372L278 292Z',grad(255,352,299,342,'#472139','#75414b','#43263d'),'#422436',1.3)
   pathD('M212 366Q248 385 307 369L306 379Q292 389 275 390Q243 390 213 380Z',grad(0,365,0,390,'#c98b8c','#f9ddd0','#b97981'),'#825158',1.1)
   for(let i=-5;i<=5;i++)group(260+i*8.8,382-i*i*.36,-i*.064,()=>{
     pathD('M-5 -2L-6 4Q-1 10 6 5L4 -3',grad(-4,3,4,1,'#a06973','#f7e9df','#c89ca0'),null)
   })
   pathD('M213 347L209 367Q228 382 259 382Q292 383 310 369L304 350Q272 370 213 347Z',v,'#552438',1.6)
   pathD('M212 364Q248 387 306 367',null,'#dca665',1.9)
   pathD('M218 362Q246 378 302 363',null,'#9f6547',1)
   pathD('M237 365L255 308L250 370M268 369L266 308L283 366', '#301a2c66')
   pathD('M236 276Q251 277 258 283L283 275L279 287L257 311Z',grad(253,275,261,313,'#6c2934','#af4951','#83333c'),'#622235',1.5)
   pathD('M236 287L257 311L277 288',null,'#f4bf6c',1.9)
   star(258,293,5,'#e7a754')
   star(258,367,6.5,'#ddab60')
   for(let j of [-2,-1,1,2])disc(258+12*j,366-1.6*j*j,1.35,'#edb876')
 })
}
function sleeve(a,e,w){
 let len=Math.hypot(w.x-e.x,w.y-e.y),angle=Math.atan2(w.y-e.y,w.x-e.x)
 let v=grad(a.x-5,a.y,a.x+6,a.y+51,'#724151','#bb8d94','#e5bfc0','#c49096')
 pathD(`M${a.x-16} ${a.y-4} Q${a.x-18} ${a.y+10} ${e.x-16} ${e.y-9} C${e.x-21} ${e.y+6} ${e.x-9} ${e.y+17} ${e.x} ${e.y+15} Q${e.x+20} ${e.y+12} ${e.x+16} ${e.y-5} Q${a.x+17} ${a.y+20} ${a.x+15} ${a.y-3}Z`,v,'#77404e',1.35)
 group(a.x,a.y,0,()=>{
    const left=a.x<255;
    g.rotate(left?.32:-.35)
    pathD('M-17 4Q-9 8 1 8Q12 9 17 7Q9 12 1 17L7 11Q-8 13 -17 4','#86465766')
    pathD('M-21 -12 Q0 -7 20 -12 L20 1Q13 0 11 7Q5 5 0 10Q-5 5 -12 8Q-14 3 -21 5Z',grad(-21,0,20,0,'#662736','#b34256','#7d243d','#cc495d','#82263b'),'#693245',1.35)
    pathD('M-16 -6Q-16 -1 -12 4M-4 -2Q-5 3 -1 7M9 -3L10 4',null,'#e9797466',2.3)
    pathD('M-22 -13Q-4 -10 21 -14L21 -7Q-3 -4 -21 -6Z','#5b323d')
    pathD('M-22 -7Q-1 -4 21 -8',null,'#db9658',1.4)
 })
 group(e.x,e.y,angle,()=>{
 let x=len;
 let cloth=grad(0,-18,0,18,'#bb8188','#ecc9c3','#e5bfc0','#d298a4','#915d75')
 pathD(`M-9 -10 C-4 -18 ${x*.51} -22 ${x-8} -11 Q${x+1} -8 ${x-7} 10 C${x*.66} 19 7 23 -10 12 Q-20 0 -9 -10`,cloth)
 pathD(`M-1 -16 Q${x*.50} -21 ${x-8} -11 M${x-7} 10 Q${x*.56} 22 0 16`,null,'#926274',1.2)
 pathD(`M-12 10 Q4 17 ${x-8} 5 Q${x*.65} 13 6 14 M-6 -11 Q3 -7 ${x-9} -6 Q8 -13 -6 -11`,'#a56c7a87')
 pathD(`M-13 1 Q-7 -4 5 -2 M${x-9} -5q-6 3 -12 3 M${x-7} 3q-8 0 -14 5`,null,'#a5727d',1)
 pathD(`M-8 -11 Q1 -16 ${x*.56} -13`,null,'#fae0ce',1.8)
 group(x-7,0,0,()=>{
   box(-3,-11,7,22,2,'#8b455c','#603846',1.3);line(0,-10,0,10,'#dba569',1)
   pathD('M1 -10L11 -15Q15 -11 11 -6Q14 -2 11 2Q16 7 12 10L10 14L1 10Z',grad(6,-10,8,11,'#c49295','#fce3d1','#ebc9bd','#bb878a'),'#905867',1.3)
   disc(1.6,0,2.35,'#ffde86','#8e5745',.6)
   for(let i of [-7,-1,6])pathD(`M2 ${i*.84}L11 ${i*1.15}`,null,'#b47d80',.95)
 })
 })
}
const sk='#9b5558',lit='#ffe5c6'
function palm(w,angle){
 group(w.x,w.y,angle,()=>{
  pathD('M0 -7Q10 -7 16 -12Q22 -17 32 -17Q34 -15 26 -10L23 -5L47 -8Q54 -9 53 -5Q61 -6 58 -1Q56 3 47 6Q38 11 26 12Q16 12 2 7Z',grad(8,-10,8,11,'#d9907d','#ffdab6','#ffe6cb','#eaa78d'),sk,1.35)
  pathD('M28 1Q43 -1 53 -5M33 5Q45 4 55 0M36 8L48 5',null,'#c67d6a',1)
  pathD('M7 -5L19 -9M15 6Q19 9 28 8',null,'#fff1d6',1.3)
 })
}
function rightHand(w,rot,pinch,point,turn){
 group(w.x,w.y,rot,()=>{
  // The wrist remains behind the hand. Index and thumb close on opposite sides of the crown.
  let skin=grad(0,-13,-4,12,'#fff1d9','#ffdcbb','#f8c8ab','#d88378')
  let reach=clamp(pinch+point)
  let thumb=2*turn
  pathD(`M-2 6Q-14 14 -19 13L${-28-10*pinch} ${15+thumb}Q${-32-10*pinch} ${14+thumb} ${-28-10*pinch} ${10+thumb}L-21 1`,skin,sk,1.15)
  const ex=-49+pinch*11,ey=-5+pinch*(-6+turn*3)+point*7;
  pathD(`M1 -7 Q-10 -10 -17 -13 Q-24 -15 -30 -12 L${ex} ${ey-4} Q${ex-5} ${ey-1} ${ex} ${ey+1} L-29 -4 L-19 9Q-9 10 0 7Z`,skin,sk,1.35)
  for(let i=2;i>=0;i--){
   let x=-47+i*3.8+reach*(17-i),y=-2+5*i;
   let curl=reach*(6-i);
   pathD(`M-18 ${y-4} Q-24 ${y-5} ${x} ${y-2} Q${x-5} ${y-2} ${x-3} ${y+2} Q${x} ${y+5+curl} ${x+6} ${y+3+curl} L-16 ${y+2}`,skin,sk,1.08)
  }
  pathD('M-1 -6 Q-10 -10 -17 -10 L-23 -3Q-19 3 -17 9L-2 6',skin)
  pathD('M-17 -9Q-24 -12 -29 -9',null,'#fff6e6',1.5)
 })
}
function drawActor(t,onlyClock=false){
 const lift=tween(t,.36,1.21)*(1-tween(t,5.28,6.07));
 const show=tween(t,.60,1.13)*(1-tween(t,5.34,5.87));
 const take=tween(t,1.08,1.42)*(1-tween(t,3.26,3.48));
 const move=tween(t,3.30,3.88)*(1-tween(t,4.38,4.98));
 const point=tween(t,3.29,3.61)*(1-tween(t,4.43,4.85));
 const hit=tween(t,3.95,4.07)*(1-tween(t,4.08,4.27));
 for (const mark of [2,2.6,3.2]){
   let pct=(t-mark)/.29
   if(pct>=0&&pct<1&&!onlyClock)glint(336+pct*12,245-10*pct,Math.sin(pct*Math.PI)*8)
 }
 let done=tween(t,4.075,4.28)
 let a=tween(t,1.52,1.99),b=tween(t,2.16,2.58),d=tween(t,2.76,3.17)
 let total=360+30*(a+b+d);
 // Roll the wrist around the fixed crown. Relax the grip between detents.
 const crank=(a-tween(t,1.99,2.16)+b-tween(t,2.58,2.76)+d-tween(t,3.17,3.39));
 const angle=(.4*tween(t,1.13,1.5)-.76*crank)*take;
 let turn=Math.sin(a*Math.PI*2-.6)*.58+Math.sin(b*Math.PI*2-.6)*.57+Math.sin(d*Math.PI*2-.6)*.55+.55;
 const f=pose(t),[dx,dy,dl,ely,dr,ery]=anchor[f]
 let bob=dy*.36+Math.sin(t*3)*1.6+turn*.8+1.7*crank;
 let cx=mix(259,227+2*Math.sin((t-1)*3),lift),cy=mix(352,282,lift)+bob+3*hit;
 let scale=show*(1+.034*Math.sin(Math.PI*tween(t,1.04,1.34)))
 let lw=lerp(pos(237+dx,340+dy),pos(cx-30,cy+62),lift)
 let rim=pos(cx+60+39*Math.cos(angle),cy+39*Math.sin(angle))
 let rw=lerp(pos(280+dx,340+dy),rim,lift)
 rw=lerp(rw,pos(cx+50,cy-80+hit*6),move)
 rw.x+=Math.sin(move*Math.PI)*12;rw.y-=Math.sin(move*Math.PI)*20;
 let le=lerp(pos(224+dl,309+ely),pos(180,305+bob),lift)
 let re=lerp(pos(292+dr,309+ery),lerp(pos(330-5*crank,321+bob+9*angle),pos(337,263+bob),move),lift)
 const art=true
 if(!onlyClock){
  g.drawImage(atlas,f%6*320,Math.floor(f/6)*480,320,480,0,0,480,720)
  if(!art)return;
  velvet(dx,dy,lift)
  sleeve(pos(216+dl,259+ely),le,lw)
  sleeve(pos(296+dr,260+ery),re,rw)
  palm(lw,mix(1.22,-.045,lift))
 }
 if(scale>.01)group(cx,cy+21*(1-show),0,()=>{
   g.scale(scale,scale)
   if(!onlyClock){
    g.save();g.shadowColor='#340c2759';g.shadowBlur=12;g.shadowOffsetY=6;disc(0,1,52,'#512630');g.restore();
   }
   clock(t,Math.floor(total/60),total%60,hit,a+b+d,done)
 })
 if(!onlyClock)rightHand(rw,mix(-1.28,0,lift)+angle,clamp(take+.54*(lift-take)*(1-move)),point,turn)
 if(show>.01){
   for(let i=0;i<13;i++){
    const u=(t-(t<2.4?.68:t<5.25?4.06:5.28)-i%4*.061)/.65;
    if(u<0||u>1)continue;
    let r=52+30*u,theta=i*2.4
    glint(cx+r*Math.sin(theta),cy+r*Math.cos(theta)-13*u,(6+i%3*3)*Math.sin(u*Math.PI))
   }
 }
}
function pose(t){
 // Speak on the first turn of the crown, nod once when the button clicks.
 // Keep intact facial drawings and never dissolve between two frames.
 if(t<1.08)return 0
 const talk=[1,2,3,4,21,22,23,24,25,26,27,28,29]
 if(t<2.12)return talk[Math.min(12,Math.floor((t-1.08)/.080))]
 if(t<4.37)return 12
 const yes=[13,14,15,16,17,18,15,14,13,12,0]
 return yes[Math.min(10,Math.floor((t-4.37)/.081))]
}
function ui(t){
 let set=t>=4.08
 let adjust=t>1.14&&!set;
 let at=360+Math.round(30*(tween(t,1.52,1.99)+tween(t,2.16,2.58)+tween(t,2.76,3.17)))
 let reading='0'+Math.floor(at/60)+':'+String(at%60).padStart(2,'0')
 box(10,10,116,46,8,'#2c1038')
 text('返回菜单',68,32,20,'white')
 box(346,10,124,46,8,'#35164b')
 text(t<1.20?'正在听':t>5.97?'正在听':'轻触打断',408,32,20,'white')
 box(10,708,460,87,10,'rgba(34,17,46,.88)','#ae88a59e',1)
 if(set||adjust)text((set?'闹钟 ':'调时 ')+reading,98,722,19,set?'#ffdbc0':'#ffe7ab')
 text(t<1.20?'你':'七宫',240,722,20,'#ffd7ee')
 if(t<1.20)text('明早七点半叫我起床。',240,754,20,'#fff')
 else if(t>=4.08)text('闹钟已设好，明天07:30提醒你。',240,754,20,'#fff')
 else text('我来把闹钟调到明早七点半。',240,754,20,'#fff')
}
async function init(){
 GlobalFonts.registerFromPath('C:/Windows/Fonts/msyh.ttc','QG')
 GlobalFonts.registerFromPath('C:/Windows/Fonts/georgiab.ttf','Georgia')
 atlas=await loadImage(path.join(root,'七宫陪伴桌面版/motion/action-nod.png'));
 const data=fs.readFileSync(path.join(root,'outputs/程序5_语音切换背景V20_20261214/SD/QIGONG/BG20.PAK'))
 const bank=172032*7;
 const pal=Buffer.from(fs.readFileSync(path.join(root,'outputs/程序5_七宫对话_20261213/SD/QIGONG/INDEX.BIN')).subarray(64,64+1024));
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
function render(c,t,mode='all'){
 g=c.getContext('2d');g.save();g.scale(c.width/480,c.width/480);g.lineJoin='round';g.lineCap='round';g.imageSmoothingEnabled=true;g.imageSmoothingQuality='medium'
 g.clearRect(0,0,480,800)
 if(mode==='all')g.drawImage(bg,0,0)
 drawActor(t,mode==='prop')
 if(mode==='all')ui(t)
 g.restore()
}
module.exports={render,init,D,createCanvas}
