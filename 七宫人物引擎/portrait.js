// Local-space secondary motion for the original Daily portrait.
// The pose clock (120 Hz), manual fades and air clock are independent.
;(function(global){
'use strict'
const bunches=typeof module==='object'?require('./bunches.js'):global.QigongBunches
const clamp=(x,a=0,b=1)=>Math.min(b,Math.max(a,x))
const ease=(x,a=0,b=1)=>{const t=clamp((x-a)/(b-a));return t*t*(3-2*t)}
const mix=(a,b,t)=>a.map((x,i)=>x+(b[i]-x)*t)
const neutral=[0,0,0,0,0,0,0,0]
// Smile, lid squeeze, brow rise, asymmetry, gaze X/Y, brow worry, closed smile.
const moods={
 soft:[.66,.29,.28,.04,0,.06,0,0],
 joy:[1,.26,.45,.08,0,-.1,0,1],
 curious:[.1,-.18,.82,.64,.48,-.37,.16,0],
 intent:[-.65,.13,-.64,-.16,-.22,.14,-.58,0],
 sleepy:[.14,.64,-.21,.06,.12,.38,.46,0],
 bright:[.91,.15,.52,.03,0,-.04,0,0],
 gentle:[.3,.37,.08,-.15,-.56,.4,.62,0],
 glance:[.3,-.08,.37,-.4,.91,-.12,.1,0],
 invite:[.55,.09,.3,.26,-.83,.23,0,0]
}
// Cues attach to body curves so the same timing survives clip composition.
const cues={
 waveBody:[[.38,'curious'],[.88,'bright'],[1.31,'bright'],[1.55,'joy'],[1.78,'joy'],[2.07,'bright'],[2.58,'soft'],[3.03,'soft']],
 presentBody:[[.54,'invite'],[.93,'bright'],[1.47,'soft'],[1.95,'glance'],[2.32,'bright'],[2.85,'soft']],
 guideBody:[[.49,'glance'],[.84,'curious'],[1.19,'curious'],[1.54,'intent'],[1.9,'intent'],[2.36,'bright']],
 showBody:[[.51,'glance'],[1.02,'curious'],[1.38,'bright'],[1.91,'soft'],[2.3,'invite']],
 raiseBody:[[.63,'bright'],[1.22,'soft'],[1.65,'bright'],[2.16,'soft']],
 listen:[[.39,'curious'],[.85,'curious'],[1.18,'gentle'],[1.65,'soft'],[1.92,'soft']],
 tilt:[[.43,'glance'],[.82,'curious'],[1.24,'curious'],[1.56,'soft']],
 talk:[[.26,'invite'],[.62,'bright'],[1.19,'soft'],[1.52,'gentle'],[1.84,'intent'],[2.23,'curious'],[2.57,'bright'],[2.89,'soft']],
 nod:[[.23,'soft'],[.53,'joy'],[.73,'joy'],[.97,'soft']],
 dualNod:[[.51,'bright'],[.88,'soft'],[1.36,'gentle'],[1.68,'joy'],[1.82,'joy'],[2.12,'bright'],[2.56,'soft']],
 answer:[[.58,'bright'],[1.17,'soft'],[1.66,'joy'],[2.05,'bright'],[2.37,'soft']]
}
function expression(action,t,lib){
 for(const [start,key]of action.parts){
   const track=cues[key],u=t-start
   if(!track||u<=0)continue
   const d=lib.curves[key].keys.at(-1)[0]
   if(u>=d)continue
   let a=0,value=neutral
   for(const [b,name]of track){
     if(u<b)return mix(value,moods[name],ease(u,a,b))
     a=b;value=moods[name]
   }
   return mix(value,neutral,ease(u,a,d))
 }
 return neutral
}
function blink(t,start,end){
 // The upstroke of the lids takes longer than the downstroke.
 return ease(t,start-.091,start+.008)*(1-ease(t,end-.012,end+.133))
}
function override(){
 let selected='auto',from=neutral,age=1
 function apply(p){
   const target=moods[selected]||p.feeling
   return {...p,feeling:age>=1?target:mix(from,target,ease(age))}
 }
 return {get id(){return selected},get moving(){return age<1},apply,
   set(id,p,instant=false){
     if(id!=='auto'&&!Object.hasOwn(moods,id))throw Error('未知表情 '+id)
     from=apply(p).feeling;selected=id;age=instant?1:0
   },
   advance(dt){age=clamp(age+dt/.32)}
 }
}
// Each tied bunch has a separate moving attachment. Integrate the deflection
// of the three sections relative to the skull. The curl has a lighter spring.
const stride=8
function simulator(joints,hz){
 const simulateBunches=bunches.simulator(hz)
 const chains=[joints.strandR,joints.strandL].map(([x,y],i)=>({
   x:x-joints.neck[0],y:y-joints.neck[1],sign:i?1:-1,
   last:[0,0],speed:[0,0],r:new Float64Array(stride),v:new Float64Array(stride)
 }))
 return p=>{
   const angle=p.tilt*Math.PI/180,c=Math.cos(angle)-1,s=Math.sin(angle),result=[],roots=[]
   for(const b of chains){
     const {x,y,r,v,sign}=b
     const root=[p.weight+p.lean+x*c-y*s,p.drop+p.bow+x*s+y*c]
     const [ax,ay]=root.map((value,j)=>{
       const velocity=(value-b.last[j])*hz
       const acc=(velocity-b.speed[j])*hz
       b.last[j]=value;b.speed[j]=velocity
       return 880*Math.tanh(acc/880)
     })
     roots.push([ax,ay])
     const load=(k,frequency,damping,target,a)=>{
       const w=frequency*(1+.047*sign)
       v[k]+=((target-r[k])*w*w-2*damping*w*v[k]-a)/hz
       r[k]+=v[k]/hz
     }
     // In the tilted head frame gravity pulls the ends back toward vertical.
     const gravity=p.tilt*.95+p.turn*.38
     load(0,21,.63,gravity*.36,ax*.95)
     load(1,24,.59,0,ay*.91)
     load(2,15,.51,gravity*.45+1.02*r[0],ax*1.05)
     load(3,18,.54,r[1]-.19*sign*r[2],ay*.92)
     load(4,11,.48,gravity*.36+1.04*r[2],ax*.89)
     load(5,14,.51,r[3]-.17*sign*r[4],ay*.78)
     load(6,12.8,.43,.69*r[0]+.32*r[4],ax*.94)
     load(7,16,.49,sign*.27*r[2]+r[1],ay*.56)
     result.push(...r)
   }
   return result.concat(simulateBunches(p,roots))
 }
}
function decorate(p,t,settings){
 const auto=t%5.6
 const blinkAmount=settings.blink===false?0:Math.max(blink(auto,1.39,1.51),blink(auto,4.45,4.57))
 const f=p.feeling.slice()
 const drift=Math.sin(t*1.57)*.09
 f[4]+=drift;f[5]+=.055*Math.sin(t*2.7)
 if(settings.speaking&&p.mouth){f[2]+=.08;f[0]+=.09}
 p.feeling=f
 p.lid=clamp(Math.max(p.lid,blinkAmount,f[7]))
 p.eyes=p.lid>.62
 p.air=t
 p.wind=settings.wind??1
}
function transition(p,origin,u){
 const t=ease(u)
 p.locks=mix(origin.locks,p.locks,t)
 p.feeling=mix(origin.feeling,p.feeling,t)
 p.lid=origin.lid+(p.lid-origin.lid)*ease(u,0,.5)
 p.eyes=p.lid>.62
}
// Guides are expressed in original artwork coordinates. Separate weights for
// the outer arc, inner curl, and end of each lock preserve the open loops.
function hairWeights(x,y){
 const left=x<240,side=left?'R':'L',sign=left?-1:1
 const dx=sign*(x-(left?190:303)),dy=y-(left?72:62)
 const away=ease(dx,0,37+24*ease(dy,80,153))
 const free=ease(Math.hypot(dx,dy),17,58)*away
 const edge=ease(dx,45,104)
 const length=dy+Math.max(0,dx)*.22
 const mid=ease(length,42,114),tip=ease(length,left?106:120,left?164:184)
 const row=[1-mid,mid*(1-tip),mid*tip]
 const w={head:1-free}
 for(let i=0;i<3;i++){
   w['inner'+side+i]=free*row[i]*(1-edge)
   w['outer'+side+i]=free*row[i]*edge
 }
 return w
}
function weights(k,x,y){
 if(bunches.has(k))return bunches.weights(k,x,y,hairWeights(x,y))
 if(k==='head'){
   if(x<190||x>303)return hairWeights(x,y)
   if(y<65){
     const curl=(1-ease(y,34,60))*ease(x,208,229)*(1-ease(x,248,268))
     return {head:1-curl,crown:curl}
   }
 }
 const w={}
 // Face coordinates follow the inclination of the original eye line.
 // Use complementary upper/lower lid weights to keep the iris centered.
 const sign=x<240?-1:1,side=sign<0?'R':'L'
 const dx=x-(sign<0?221.7:259.6),dy=y-(sign<0?120.5:109)
 const u=.956*dx-.294*dy,v=.294*dx+.956*dy
 const gate=(1-ease(Math.abs(u),8.4,14.5))*(1-ease(Math.abs(v),6.4,13))
 if(k==='head'){
   const iris=(1-ease(Math.hypot(u*.89,v),2.2,9.8))
   w['iris'+side]=iris*.19
   w['upperLid'+side]=clamp(-v/6)*gate*.26
   w['lowerLid'+side]=clamp(v/6)*gate*.26
   const brow=(1-ease(Math.abs(v+12.8),1,7))*(1-ease(Math.abs(u),5,13))
   w['browIn'+side]=brow*ease(-sign*u,-7,7)*.28
   w['browOut'+side]=brow*(1-ease(-sign*u,-7,7))*.28
   w['cheek'+side]=.12*(1-ease(Math.hypot((u-4*sign)*.82,v-12),1,10))
   const fringe=ease(y,64,96)*(1-ease(y,104,119))
   w.fringe=.24*fringe*(1-ease(Math.abs(x-236),3,13))
   w.part=.24*ease(y,68,88)*(1-ease(y,90,105))*(1-ease(Math.abs(x-259),6,21))
 }
 if(k==='blink'){
   // The same original closed lashes curve upwards in a smile.
   w['lash'+side]=.72*(1-ease(Math.abs(u),1,11))
   w['corner'+side]=.25*ease(Math.abs(u),2,10)
 }
 const mx=x-246,my=y-137,mu=mx*.956-my*.294,mv=my*.956+mx*.294
 const lip=(1-ease(Math.abs(mv),3.2,8.8))*(1-ease(Math.abs(mu),7.4,12.6))
 if(k!=='blink'){
   w[mu<0?'lipR':'lipL']=lip*ease(Math.abs(mu),1,7)*.24
   w.lipCenter=lip*(1-ease(Math.abs(mu),1,6))*.18
 }
 w.head=1-Object.values(w).reduce((a,b)=>a+b,0)
 return w
}
function solve(q,p,translate,mul,about){
 const put=(name,x,y)=>{q[name]=mul(q.head,translate(x,y))}
 const axis=(name,x,y)=>put(name,x*.956+y*.294,y*.956-x*.294)
 const [smile,squeeze,rise,asym,horizontal,vertical,worry,joy]=p.feeling||neutral
 const blink=p.lid??Number(p.eyes),closed=clamp(blink)
 const narrow=squeeze+(.76-squeeze)*closed
 const wind=p.wind??0,t=p.air||0
 const flow=wind===0?0:Math.sin(t*2.15)*.58+Math.sin(t*3.86)*.29+Math.sin(t*1.14)*.28
 for(const [index,side] of ['R','L'].entries()){
   const sign=index?1:-1
   const tension=rise+sign*asym
   axis('iris'+side,1.78*clamp(horizontal,-1,1)*(1-closed)/.19,1.18*vertical*(1-closed)/.19)
   axis('upperLid'+side,0,(5.54*narrow+.27*sign*asym)/.26)
   axis('lowerLid'+side,0,(-4.15*narrow-.46*smile*(1-closed))/.26)
   axis('browIn'+side,0,(-1.88*tension-1.88*worry)/.28)
   axis('browOut'+side,0,(-1.4*tension+1.14*worry)/.28)
   axis('cheek'+side,-.14*sign*smile,-.85*smile/.12)
   axis('lash'+side,0,(-3.3*joy-.54*smile)/.72)
   axis('corner'+side,0,1.34*joy/.25)
   axis('lip'+side,sign*1.65*smile/.24,(-1.94*smile-.48*sign*asym)/.24)
   // Air deflects the lighter outside locks first. Phase delay, curl
   // compression and radial spread all vary along a lock and between sides.
   const r=(p.locks||[]).slice(index*stride,index*stride+stride)
   const air=(i,phase=0)=>{
     const a=t*(1.91+.13*sign)-.66*i+phase
     return wind*(.62*Math.sin(a)+.25*Math.sin(1.84*a+.35*sign)+.23*Math.sin(.79*t+sign))
   }
   const soft=(v,m)=>m*Math.tanh(v/m)
   const spring=(j)=>Math.min(1,wind)*(r[j]||0)
   for(let i=0;i<3;i++){
     const x=spring(i*2),y=spring(i*2+1)
     const a=air(i),b=air(i,.95+sign*.27)
     const width=(.28*sign*x+.32*spring(7)+2.9*b)
     const dx=soft(1.16*x+a*[2.6,6.6,10.6][i],[7,16,22][i])
     const dy=soft(y-.24*sign*dx-.82*Math.abs(a)*i,[4.8,9,13][i])
     const curl=soft((spring(6)-x)*.61+b*(1.65+1.5*i),6)
     put('inner'+side+i,dx-sign*soft(width,4)*.51,dy+curl*.45)
     put('outer'+side+i,dx+sign*soft(width,5)+.48*curl,dy-curl*.69)
     // Open and compress the loop as the tip catches up to the midsection.
     const angle=soft((spring(4)-spring(2))*1.28+5*b,11)
     const pivot=side==='R'?[136,171]:[340,183]
     if(i===2){
       q['outer'+side+i]=about(q['outer'+side+i],pivot,angle)
       q['inner'+side+i]=about(q['inner'+side+i],pivot,-angle*.52)
     }
   }
 }
 bunches.solve(q,p,about)
 axis('lipCenter',0,(smile*.44+.34*worry)/.18)
 const lead=Math.min(wind,1)*((p.locks?.[0]||0)*.52+(p.locks?.[8]||0)*.48)
 q.crown=about(q.head,[222,57],clamp(lead*1.6+flow*wind*5.7,-12,12))
 put('fringe',clamp(lead*.47+flow*wind*.78,-2,2)/.24,(-Math.abs(lead)*.18)/.24)
 put('part',clamp(lead*.27+flow*wind*.48,-1.45,1.45)/.24,0)
}
const api={bunches,weights,solve,simulator,expression,decorate,transition,blink,override,moods}
if(typeof module==='object')module.exports=api
else global.QigongPortrait=api
})(globalThis)
