// Desktop-only animation. All lengths are in the portrait display's 480 x 800 space.
const {createCanvas,GlobalFonts,Path2D,loadImage}=require('@napi-rs/canvas');
const fs=require('node:fs'),path=require('node:path');
const base=path.resolve(__dirname,'../../..');
const root=process.env.QG || (fs.existsSync(path.join(base,'outputs'))?base:path.dirname(base));
const crypto=require('node:crypto');
const assert=require('node:assert/strict');
const D=11, FPS=30;
// Each cue has its own resting and anticipatory beats. Timestamps are in
// milliseconds. Snap them once to the render clock; keep every native pose.
const clips=[
 ['action-speak-point',210,'9ce586739036762243b9dc97b705662c7b5b9391863297f202af5df7192bc011',
  [[0,0],[1,433],[2,666],[5,800],[8,933],[9,1166],[11,1300],[14,1633],[16,1766],[17,2000],[22,2200],[26,2333],[27,2566],[29,2633]]],
 ['action-speak-chest',270,'de58096b4219078f7323faa0075dc01c18cbe572928d1af440c1923a872ce4f4',
  [[1,2700],[4,2833],[5,3066],[7,3133],[8,3300],[11,3466],[14,3666],[15,3766],[16,4000],[17,4100],[18,4166],[20,4266],[21,4433],[23,4500],[24,4733],[29,4900]]],
 ['action-speak-both',240,'e28a8f30848c830d13c0141712bf2df0aadd71ad4d8e2339138c05a5aad9e1aa',
  [[1,4933],[2,5066],[4,5133],[5,5300],[7,5366],[8,5800],[10,5866],[13,6033],[16,6300],[18,6433],[20,6566],[22,6666],[26,7400],[27,8467],[28,9000],[29,9233]]],
];
const strip=[];
const {bind}=require('./joints.cjs')
let rig,portrait
const {solve}=require('./motion.cjs')
const {createPortrait}=require("./portrait.cjs")
const bridges=new Map([
 [211,'prepare'],[218,'point'],[226,'lower'],[236,'prepare'],[274,'across'],[277,'chest'],
 [290,'chest'],[293,'across'],[241,'enter'],[244,'gather'],[247,'spread'],[262,'settle'],[267,'enter']
])
function stage(){
 const originals=strip.splice(0).filter(r=>r.id<263||r.id>265)
 // Reuse the starting cell exactly on the last beat, including its edge pixels.
 originals[originals.length-1]={...originals[0],id:'idle',begin:originals.at(-1).begin}
 rig=bind(originals)
 portrait=createPortrait(rig.sprite)
 for(const [i,row] of originals.entries()){
   const frame=Math.round(row.begin*FPS/1000)
   row.begin=frame*1000/FPS
   row.frame=frame
   strip.push(row)
   const method=bridges.get(row.id)
   if(!method)continue
   const next=originals[i+1],last=Math.round(next.begin*FPS/1000)
   assert.equal(next.id,row.id+(row.id===262?4:1))
   assert(last>frame+1)
   const back=[236,290,293,267].includes(row.id)
   for(let f=frame+1;f<last;f++){
     const ratio=(f-frame)/(last-frame)
     // A slightly different deceleration on the return sweep.
     const u=back ? 1-ratio-.055*Math.sin(Math.PI*ratio) : ratio
     strip.push({id:row.id+'+'+(f-frame),from:row.id,key:row.key,j:row.j,
                 method,u,begin:f*1000/FPS,frame:f})
   }
 }
}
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

const tau=2*Math.PI;
const gold='#ffde94',ice='#99edff',pearl='#fff9dc',pink='#ff91cb';
const rnd=i=>{const z=Math.sin(i*171.61+14)*3821;return z-Math.floor(z)};
const gate=(t,a,b,c,d)=>tween(t,a,b)*(1-tween(t,c,d));
const bell=(t,a,w)=>Math.exp(-(((t-a)/w)**2));
function fade(v,draw){
 if(v<.001)return;
 g.save();g.globalAlpha*=clamp(v);draw();g.restore()
}
function arc(x,y,r,a,b,c,w){
 if(r<=0||b<=a)return;
 g.beginPath();g.arc(x,y,r,a,b);g.strokeStyle=c;g.lineWidth=w;g.stroke()
}
function glow(x,y,r,color,a=1){
 if(a<.005||r<=0)return;
 let grd=g.createRadialGradient(x,y,0,x,y,r);
 grd.addColorStop(0,color+'e6');grd.addColorStop(.31,color+'72');grd.addColorStop(1,color+'00')
 fade(a,()=>{g.fillStyle=grd;g.fillRect(x-r,y-r,2*r,2*r)})
}
function spark(x,y,r,c=gold,turn=0){
 if(r<.4)return;
 glow(x,y,r*2.1,c,.52);star(x,y,r,c,turn);star(x,y,r*.66,'#fffde7',turn);disc(x,y,r*.108,'white')
}
function strokeMoon(x,y,r,angle,color){
 group(x,y,angle,()=>{
   g.scale(r,r);
   pathD('M.3 -.95 A1 1 0 1 0 .98 .21 C.56 .6 -.53 -.35 .3 -.95 Z',color);
   star(.43,-.37,.35,pearl)
 })
}
function diamond(x,y,r,angle,color){
 group(x,y,angle,()=>{g.scale(r,r);pathD('M0 -1L.59 0 0 1 -.59 0Z',color,'#ffedbc',.085)})
}
function xy(a,r){return [Math.sin(a)*r,-Math.cos(a)*r]}
function poly(n,step,rad,turn,c,w){
 g.beginPath()
 for(let j=0;j<=n;j++){let p=xy(turn+j*step*tau/n,rad);j?g.lineTo(...p):g.moveTo(...p)}
 g.strokeStyle=c;g.lineWidth=w;g.stroke()
}
// Trace a comet's luminous tail along a cubic path using the same time
// coordinate for stars, trails and their moving light sources.
function bez(p,k){
 let u=1-k;return [0,1].map(i=>u*u*u*p[i]+3*k*u*u*p[i+2]+3*k*k*u*p[i+4]+k*k*k*p[i+6])
}
function comet(p,k,length,c,big=1){
 if(k<=0||k>=1+length)return;
 let n=22;
 for(let j=0;j<n;j++){
  let a=k-length+j*length/n,b=a+length/n;
  if(b<0||a>1)continue;
  let x=bez(p,clamp(a)),y=bez(p,clamp(b)),f=(j+1)/n;
  fade(f*f,()=>{
   line(...x,...y,c,3.4*big*f);
   line(...x,...y,pearl,1.25*big*f);
   if(j%4==0)disc(x[0]+5*Math.sin(a*36),x[1]+6*Math.cos(a*36),1.1*big,pearl)
  })
 }
 if(k<1){let [x,y]=bez(p,k);spark(x,y,10*big*(.56+.44*Math.sin(Math.PI*k)),c,k*1.8)}
}
function burst(t,start,span,x,y,r,c,count=18){
 const u=(t-start)/span;
 if(u<=0||u>1)return;
 const v=1-(1-u)**3;
 fade(.68*(1-u)**2,()=>{disc(x,y,r*v*.73,null,c,1.5);disc(x,y,r*v*.82,null,pearl,.45)})
 for(let j=0;j<count;j++){
    let a=tau*j/count+u*.19+start,rr=(.45+.57*rnd(j))*r;
    let [dx,dy]=xy(a,rr*v);
    spark(x+dx,y+dy+15*u*u,(3+rnd(4*j)*6)*Math.sin(Math.PI*u)**1.5,j%3?c:ice,a)
 }
}
// The outer time wheel runs independently of the astronomical rings and hour marks.
function wheel(t){
 const open=tween(t,1.63,3.88),shine=tween(t,4.38,5.82),fadeout=tween(t,8.13,9.95);
 const alpha=(.78*open+.22*shine)*(1-fadeout);
 if(alpha<.005)return;
 const radius=.91+.09*open+.036*bell(t,5.67,.24)-.06*fadeout;
 const sweep=tween(t,1.64,3.78), flash=bell(t,5.73,.24)+.9*bell(t,7.82,.32);
 fade(alpha,()=>group(240,292,0,()=>{
  g.scale(radius,radius);
  glow(0,0,300,'#955ceb',.67)
  for(let side of [0,1]){
    const a=-Math.PI/2+side*Math.PI;
    fade(.18+.26*flash,()=>{
      arc(0,0,215,a,a+sweep*Math.PI,'#ff9b50',8)
      arc(0,0,187,a,a+sweep*Math.PI,'#69adff',5)
    })
    for(let [r,c,w] of [[219,'#bf82dd',.8],[215,'#ffdf86',1.85],[211,'#fddb95',.6],[189,'#9aeeff',1.35],[185,'#ebcdff',.75]]){
      arc(0,0,r,a,a+sweep*Math.PI,c,w);
    }
    if(sweep<1){let angle=a+sweep*Math.PI;spark(215*Math.cos(angle),215*Math.sin(angle),10,ice,angle)}
  }
  fade(tween(t,2.68,3.85),()=>{
    group(0,0,.065*t,()=>{
      for(let j=0;j<120;j++){
        let a=tau*j/120;
        line(...xy(a,210),...xy(a,j%10==0?202:j%5==0?204:207),j%5?gold:pearl,j%5?.6:1.2)
      }
    })
    group(0,0,t*.097-.35,()=>{
      for(let i=0;i<12;i++){
        let a=tau*i/12;
        group(0,0,a,()=>{
         diamond(0,-215,7,0,i%2?pink:ice);
         pathD('M-46 -207 Q-12 -207 0 -226Q12 -207 46 -207 Q11 -211 0 -203Q-11 -211 -46 -207','#fff5c533',gold,.8);
         disc(0,-216,1.8,pearl)
        })
      }
    })
    const digits=['XII','I','II','III','IV','V','VI','VII','VIII','IX','X','XI'];
    for(let j=0;j<12;j++){
      group(0,0,j*tau/12,()=>{
       text(digits[j],0,-198,13,pearl,600,'Georgia');
       disc(50,-192,1.8,gold)
      })
    }
    fade(.72+.22*flash,()=>group(0,0,-t*.077,()=>{
      poly(8,3,181,0,'#b3dfff',.9);
      poly(8,3,175,0,'#d5dbff',.52);
      for(let j=0;j<8;j++)group(0,0,j*tau/8,()=>{
        pathD('M0 -181C-3 -151 -50 -135 0 -90C50 -135 3 -151 0 -181Z','#8b9afb12','#eac3f4',.91)
        star(0,-166,6.7,pearl)
      })
      disc(0,0,151,null,ice,.9)
    }))
    for(let j=0;j<8;j++){
       const a=j*tau/8+t*.21;let [x,y]=xy(a,218);
       spark(x,y,4+1.5*Math.sin(t*3+j),j%2?ice:gold,a)
    }
  })
  fade(tween(t,4.31,5.6),()=>{
   group(0,0,.13*t,()=>{poly(7,2,158,.11,gold,1.15);poly(7,2,152,.11,pearl,.6)})
   for(let j=0;j<6;j++)group(0,0,j*tau/6-t*.118,()=>{
     strokeMoon(0,-176,8,0,pearl);
     star(13,-176,4,gold,0)
   })
  })
  glow(0,0,285,'#fdce95',.44*flash)
 }))
}
function floorMagic(t){
 const p=gate(t,1.2,3.7,8.5,10.2);
 if(p<.005)return;
 fade(p,()=>group(240,645,0,()=>{
  const scale=.66+.34*p+.05*bell(t,5.67,.22);
  g.scale(scale,scale*.258)
  glow(0,0,258,'#f1a4fc',.57)
  for(let [r,c,w] of [[210,ice,2.7],[205,pearl,1.2],[180,gold,2],[136,'#eba4fa',2.4]]){
   disc(0,0,r,null,c,w)
  }
  poly(8,3,199,t*.2,ice,1.6)
  poly(8,3,192,t*.2,pearl,1.8)
  for(let j=0;j<32;j++){
   let a=j*tau/32+t*.2
   line(...xy(a,205),...xy(a,195),gold,2)
   if(j%4==0)diamond(...xy(a,208),11,a,pearl)
  }
 }))
}
function sky(t){
 const p=gate(t,.79,3.35,8.82,10.80);
 g.drawImage(bg,0,0)
 if(!p)return;
 fade(p,()=>{
   let shade=grad(0,0,0,800,'#100e38f5','#281051f2','#422571e8','#1f2651cf');
   g.fillStyle=shade;g.fillRect(0,0,480,800);
   glow(73,317,236,'#695efb',.36);glow(412,227,310,'#cf589c',.40);
   glow(367,576,233,'#3154cd',.65)
   for(let j=0;j<165;j++){
     let x=rnd(j+810)*480,y=10+((rnd(j+721)*780-t*(8+12*rnd(j))+780)%780);
     let s=.5+.5*Math.sin(2.6*t+j)
     if(j%13===0)spark(x,y,2.5+4*s,j%2?gold:ice,.16)
     else fade(.24+.67*s,()=>disc(x,y,.3+1.15*rnd(j+53),j%3?pearl:ice))
   }
 })
 floorMagic(t);wheel(t);
 for(let j=0;j<54;j++){
   let u=(rnd(j+632)+t*(.158+.092*rnd(j+92)))%1;
   let x=240+Math.cos(t*.80+j*2.39)*(135+70*rnd(3*j)+35*u)
   let y=665-u*(380+220*rnd(j+2))
   let size=Math.sin(u*Math.PI)*p
   if(size<.03)continue;
   if(j%4)fade(.7*size,()=>line(x,y,x+Math.cos(t*.8+j*2.39)*1.3,y+8*size,j%2?pink:ice,.75))
   else spark(x,y,5*size,j%2?gold:ice,j+t)
 }
}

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
 if(done>.01)group(40,36,0,()=>{
  g.scale(done,done)
  disc(0,0,14,'#ffdc87','#692e39',1.7);disc(0,0,11.3,'#15725e')
  pathD('M-6 0L-1 5L7 -5',null,'#fffce7',3.3)
 })
}

function wing(time,side,progress){
 if(progress<.001)return
 group(side*44,-4,0,()=>{
  g.scale(side*progress,progress)
  g.rotate(.16*Math.sin(time*5.4)-.35*(1-progress))
  // Three articulated feathers with engraved gold shafts.
  for(let i=2;i>=0;i--){
   group(2,7*i,.22*i,()=>{
    let l=1-i*.185;
    g.scale(l,l)
    let enamel=grad(0,-40,8,14,'#fff9df','#fff4ed','#badff9','#a299f0');
    pathD('M-8 10Q-6 -10 16 -13C43 -15 53 -25 77 -47C77 -28 69 -8 46 2Q28 11 -8 10',enamel,'#784572',2.7)
    pathD('M-7 9Q-4 -9 17 -12C46 -15 58 -27 75 -44C70 -18 58 -10 39 -3Q22 2 -7 9','#fffceacc','#f6c471',1.45)
    pathD('M6 4C16 -7 41 1 69 -33M35 -9L41 -16M50 -15L59 -18',null,'#b28363',1.13)
    pathD('M14 -7Q51 -14 65 -33',null,'#ffffff',1.8)
   })
  }
  disc(8,3,10,'#ffe8a2','#894544',1.4);disc(8,3,7,'#7c3c78')
  star(8,3,6,pearl)
 })
}
function timepiece(t,x,y,r,turns,done,spread){
 if(r<.001)return;
 const minute=360+turns*30
 group(x,y,0,()=>{
  g.scale(r,r)
  glow(0,0,130,'#f98ede',.66);
  glow(0,0,95,'#ffda76',.58);
  group(0,0,t*.51,()=>{
   for(let j=0;j<8;j++){
    let a=j*tau/8;
    arc(0,0,82,a+.045,a+.71,j%2?gold:ice,1)
    diamond(...xy(a,82),3.7,a,pearl)
   }
  })
  for(const side of [-1,1])wing(t,side,spread)
  let hit=bell(t,7.68,.11)
  clock(Math.floor(minute/60),minute%60,hit,turns,done)
  group(0,65,0,()=>{
    const b=grad(-40,0,40,0,'#e3a55d','#fff7c0','#d99d5b');
    pathD('M-39 0L-28 -12H28L39 0L28 12H-28Z','#29163e',b,1.7)
    for(let k of [-1,1])star(k*29,0,3.5,gold)
    const q=Math.round(minute);
    text(String(Math.floor(q/60)).padStart(2,'0')+':'+String(q%60).padStart(2,'0'),0,0,14.3,pearl,700,'Georgia')
  })
  if(done>.002)glint(37,-55,7+bell(t,7.84,.2)*12)
 })
}
function dial(t){
 const turns=tween(t,5.98,6.5)+tween(t,6.54,7.01)+tween(t,7.05,7.62)
 const confirm=tween(t,7.68,7.93)
 const formed=tween(t,5.48,6.05);
 const folded=tween(t,8.52,9.17)
 const toBadge=tween(t,8.94,9.88);
 const whole=formed*(1-folded)
 const x=242+4*Math.sin(t*2.7)
 const y=424-57*gate(t,5.52,6.06,6.38,6.96)+4*Math.sin(3.3*t)+4*(1-formed)+29*folded
 const r=whole*(1.09+.052*bell(t,6.04,.14)+.049*bell(t,7.81,.17))
 return {turns,confirm,formed,folded,x,y,r,toBadge,total:Math.round(360+30*turns)}
}
function palmLight(t,side){
 const open=gate(t,5.37,6.16,6.28,6.96)
 const spread=side<0? 107+41*open:142+21*open
 const reach=gate(t,5.32,5.56,6.79,7.035)
 return [240+side*spread*reach, 296-(side<0?76:68)*reach+4*Math.sin(4*t+side)]
}
// Two helices turn around the same vertical axis. Split the near and far
// arcs at the silhouette so the fingers and sleeves remain legible.
function ribbons(t,front){
 const opacity=gate(t,2.75,3.67,5.88,6.7)+.8*gate(t,7.19,7.75,8.58,9.35);
 if(opacity<.001)return
 for(let k=0;k<2;k++){
   const color=k?ice:gold
   let last
   for(let j=0;j<=95;j++){
     let u=j/95, a=u*8.6-t*2.7+Math.PI*k;
     let r=156+47*Math.sin(3.14*u)+12*Math.sin(u*7.1+t)
     let x=240+r*Math.sin(a),y=683-557*u+28*Math.cos(a),z=Math.cos(a)
     const here=front ? z>0 : z<=0
     let f=Math.sin(Math.PI*u)*(front ? .82 : .51)*opacity
     if(front)f*=1-tween(648-y,202,274)
     if(last&&here&&f>.008)fade(f,()=>{
       let [u0,v0]=last
       fade(.27,()=>line(u0,v0,x,y,color,6))
       line(u0,v0,x,y,color,1.3)
       line(u0,v0+5,x,y+5,pearl,.57)
       if(j%16===0)spark(x,y,4+1.5*Math.sin(t*9+j),color)
     })
     last=[x,y]
   }
 }
}
function backgroundSpells(t){
 ribbons(t,false)
 const {x,y}=dial(t)
 // Arc from the lifted fingertip followed by two orbiting moons.
 comet([282,168,361,65,452,126,451,289],(t-1.25)/.84,.46,ice)
 comet([451,289,471,570,24,565,27,292],(t-2.09)/1.21,.28,gold)
 for(let h of [-1,1]){
   const side=h<0?ice:gold;
   const [px,py]=palmLight(t,h)
   fade(gate(t,5.32,5.66,6.64,7.0),()=>{
     glow(px,py,39,side,.7)
     spark(px,py,10+Math.cos(t*9+h)*2,side,t*.5)
   })
   comet([px,py,240+h*250,260,240+h*213,469,x,y],(t-5.51)/.92,.42,side)
   comet([240+h*110,610,240+h*290,469,240+h*170,110,240,58],(t-7.56)/.95,.34,side)
 }
}
// The centre is reserved for the face and hands. Foreground props stay below
// the lowest hand. Pinpoint lights can touch the empty space near fingertips.
function release(t){
 // A single light divides into two, in synchrony with the open/close drawings.
 // The paths stay continuous through the two quick changes of arm direction.
 const opening=gate(t,5.17,5.41,5.66,5.88),closing=gate(t,6.55,6.79,7.19,7.62)
 if(opening+closing<.001)return
 const v=opening>0?tween(t,5.36,5.62):1-tween(t,6.77,7.03)
 const f=Math.max(opening,closing)
 fade(f,()=>{
   glow(240,343,87,'#fda3d2',.36*(1-v))
   for(const sign of [-1,1]){
     const c=sign<0?ice:gold
     const px=sign<0?123:384, py=sign<0?236:247
     const p=[247,323,247+sign*36,288,px-sign*11,344,px,py]
     // The fast forward reach lights the path just before the arm opens.
     // On retraction the second stroke leads to the centre of the clasp.
     const [x,y]=bez(p,v)
     glow(x,y,65,c,.62)
     spark(x,y,6+6*Math.sin(v*Math.PI),c,v*.6)
     if(opening)comet(p,(t-5.32)/.28,.5,c,.96)
     else comet([p[6],p[7],p[4],p[5],p[2],p[3],p[0],p[1]],(t-6.75)/.30,.55,c,.96)
     const pulse=bell(t,opening?5.502:6.901,.098)
     // Light, never a second copy of a hand.
     fade(.76*pulse,()=>{
       for(let b=0;b<3;b++){
         const offset=sign*(b-1)*9
         const d='M247 323 Q'+(px+sign*offset)+' '+(344+offset)+' '+px+' '+py
         pathD(d,null,c,1.45-b*.29)
       }
     })
   }
 })
}
function foreground(t){
 const {x,y,r,turns,confirm,folded,toBadge}=dial(t)
 ribbons(t,true)
 release(t)
 const settle=gate(t,6.90,7.07,7.30,7.62)
 if(settle>.01) {
   spark(247,326,settle*10,pearl,t)
   comet([247,326,231,303,289,279,262,211],(t-7.16)/.51,.36,gold,.74)
 }
 const charge=gate(t,2.84,3.72,4.31,4.92)
 // Warm motes converge on the clasp while the eyes are closed.
 for(let side of [-1,1]){
   for(let k=0;k<3;k++){
    let xx=side<0?18:462;
    comet([xx,410+76*k,240+side*184,335,240+side*199,232+65*k,259,266],
          (t-2.58-.19*k)/1.08,.29,k%2?pink:gold,.64)
   }
 }
 if(charge>.001){
   glow(258,266,53,'#ffac61',charge*.68)
   spark(258,266,charge*(15+2*Math.sin(t*12)),gold,.12*t)
   fade(charge,()=>group(258,266,t*.8,()=>{
     let u=14+charge*8
     arc(0,0,u,-1,1.3,gold,1.1)
     arc(0,0,u,2,4.46,pearl,1.2)
     for(let i=0;i<4;i++)diamond(...xy(i*tau/4,u),3,i*tau/4,ice)
   }))
 }
 const cast=gate(t,1.12,1.28,1.79,1.94);
 if(cast>.001){
   glow(292,162,32,'#8eefff',.63*cast)
   spark(292,162,12*cast,ice,t*.64)
 }
 for(let side of [-1,1]){
  let [cx,cy]=palmLight(t,side)
  comet([259,266,255,348,240+side*203,373,cx,cy],(t-4.43)/1.17,.36,side<0?ice:gold,.92)
  fade(gate(t,5.49,5.80,6.73,6.94),()=>{
    let spread=1.11-.15*Math.cos(t*5.4)
    group(cx,cy,t*side*1.3,()=>{
     g.scale(spread,spread);disc(0,0,15,null,side<0?ice:gold,.96)
     poly(5,2,13,0,pearl,.91)
     star(0,0,9,pearl,-t*2)
     for(let i=0;i<4;i++)diamond(...xy(i*tau/4,18),3,i*tau/4,side<0?ice:pink)
    })
  })
 }
 // The two palm streams meet, form the alarm, then wind its hands.
 for(let h of [-1,1]){
   const p=[...palmLight(t,h),240+h*225,368,240+h*126,y+36,x,y]
   comet(p,(t-5.41)/.58,.44,h<0?ice:gold,.9)
   comet(p,(t-6.24)/.54,.46,h<0?gold:ice,.7)
 }
 burst(t,5.58,.87,242,385,173,ice,24)
 timepiece(t,x,y,r,turns,confirm,gate(t,5.71,6.25,8.37,8.87))
 burst(t,7.68,.96,x,y,185,gold,26)
 if(t>8.45&&t<9.97){
   const path=[243,455,331,586,46,574,95,714];
   let [xx,yy]=bez(path,toBadge)
   let amount=folded*(1-tween(t,9.78,9.97));
   glow(xx,yy,68,'#ffa4dc',amount)
   spark(xx,yy,21*amount,pearl,t)
   comet(path,(t-8.94)/.94,.34,gold,1.1)
 }
 burst(t,9.68,.75,94,703,55,gold,13)
}
function ui(t){
 const {total,confirm}=dial(t);
 const time='0'+Math.floor(total/60)+':'+String(total%60).padStart(2,'0');
 const active=t>.85 && t<10.37;
 box(10,10,116,46,8,'#2c1038')
 text('返回菜单',68,32,20,'white')
 box(346,10,124,46,8,'#35164b')
 text(active?'轻触打断':'正在听',408,32,20,'white')
 box(10,708,460,87,10,'rgba(34,17,46,.90)','#ae88a59e',1)
 if(t>=5.95)text((confirm>0?'闹钟 ':'调时 ')+time,98,722,19,confirm>0?'#ffdbc0':'#ffe7ab')
 text(t<1.15?'你':'七宫',240,722,20,'#ffd7ee')
 let words=t<1.15?'明早七点半叫我起床。':t<3.64?'交给我吧，魔王大人！':t<5.95?'星光汇聚，时间之轮，开启！':t<7.80?'明早七点半，定！':'契约成立！明早七点半，我叫你起床。'
 text(words,240,754,20,'#fff')
 fade(bell(t,9.87,.22)*.74,()=>{box(26,710,143,26,10,null,gold,1.3)})
}

async function init(){
 GlobalFonts.registerFromPath('C:/Windows/Fonts/msyh.ttc','QG');
 GlobalFonts.registerFromPath('C:/Windows/Fonts/georgiab.ttf','Georgia');
 const index=fs.readFileSync(path.join(root,'outputs/程序5_七宫对话_20261213/SD/QIGONG/INDEX.BIN'));
 assert.equal(crypto.createHash('sha256').update(index).digest('hex'),'19bb885304d24077b566e581061cf79cb04f640be122705e463d837e118aa660');
 strip.length=0;
 for(const [key,start,hash,cues] of clips){
   const png=fs.readFileSync(path.join(root,'七宫陪伴桌面版/motion',key+'.png'));
   assert.equal(crypto.createHash('sha256').update(png).digest('hex'),hash,key);
   const atlas=await loadImage(png);
   assert.equal(atlas.width,1920);
   for(let i=0;i<cues.length-1;i++){
     const [a,t]=cues[i], [b,u]=cues[i+1];
     for(let j=a;j<b;j++){
       strip.push({id:start+j,key,j,atlas,begin:Math.round(t+(u-t)*(j-a)/(b-a))});
     }
   }
   const [j,begin]=cues.at(-1);
   strip.push({id:start+j,key,j,atlas,begin});
 }
 stage()
 for(let i=0;i<strip.length;i++){
   let row=strip[i];
   row.end=strip[i+1]?.begin??D*1000;
   row.ms=row.end-row.begin;
   assert(row.ms>=1000/FPS-.001,'overlap at '+row.id);
 }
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

function at(t){return strip.find(row=>row.end>t*1000+1e-7)||strip[strip.length-1]}

function drawBody(g,row){
 if(row.method)rig[row.method](g,row.u,row.from)
 else rig.sprite(g,row.id)
}
function render(c,t,mode='all'){
 g=c.getContext('2d')
 g.save()
 g.scale(c.width/480,c.width/480)
 g.lineJoin='round';g.lineCap='round'
 g.imageSmoothingEnabled=true;g.imageSmoothingQuality='medium'
 g.clearRect(0,0,480,800)
 const row=at(t)
 if(mode==='all'||mode==='plate'){
   sky(t)
   backgroundSpells(t)
 }
 if(mode==='body')drawBody(g,row)
 if(mode==='all'||mode==='actor'||mode==='torso'){
   const p=solve(row,t*FPS)
   if(mode==='torso')portrait.torso(g,row,p,drawBody)
   else portrait.draw(g,row,t,p,drawBody)
 }
 if(mode==='identity')portrait.sample(g,t)
 if(mode==='pose'){portrait.position(g,solve(row,t*FPS));portrait.sample(g,t)}
 if(mode==='all'||mode==='front'){
   g.save()
   g.beginPath();g.rect(0,56,480,652);g.clip()
   foreground(t)
   g.restore()
   ui(t)
 }
 g.restore();return row.id
}
module.exports={render,init,D,FPS,createCanvas,strip,at,dial};
