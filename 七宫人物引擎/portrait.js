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
 attentive:[.13,-.06,.31,.09,0,-.04,.12,0],
 soft:[.66,.29,.28,.04,0,.06,0,0],
 joy:[1,.26,.45,.08,0,-.1,0,1],
 curious:[.1,-.18,.82,.64,.48,-.37,.16,0],
 intent:[-.65,.13,-.64,-.16,-.22,.14,-.58,0],
 sleepy:[.14,.64,-.21,.06,.12,.38,.46,0],
 bright:[.84,-.114,.46,.03,0,-.04,0,0],
 ponder:[-.31,-.08,.17,.42,0,0,.22,0],
 gentle:[.3,.37,.08,-.15,-.56,.4,.62,0],
 glance:[.3,-.08,.37,-.4,.91,-.12,.1,0],
 invite:[.55,.09,.3,.26,-.83,.23,0,0]
}
// One expression per body gesture. The hand, lips and scripted eyelids
// keep their own timing. Composite clips reuse the same gesture binding.
const profiles={
 presentBody:['invite','亲切',.44,.56],
 waveBody:['bright','微笑',.48,.58],
 helloNod:['bright','微笑',.2,.36],
 ponder:['ponder','思考',.35,.52],
 showBody:['glance','侧望',.52,.49],
 guideBody:['glance','侧望',.46,.54],
 raiseBody:['soft','浅笑',.39,.53],
 tilt:['curious','好奇',.38,.46],
 listen:['attentive','专注',.34,.45],
 talk:['neutral','自然',.38,.45],
 nod:['soft','浅笑',.21,.32],
 dualNod:['soft','浅笑',.45,.47],
 answer:['soft','浅笑',.38,.43]
}
function expression(action,t,lib){
 for(const [start,key]of action.parts){
   const profile=profiles[key],u=t-start
   if(!profile||u<=0)continue
   const d=lib.curves[key].keys.at(-1)[0]
   if(t>=start+d)continue
   const [name,,attack,release]=profile
   const amount=ease(u,0,attack)*ease(d-u,0,release)
   return mix(neutral,moods[name]||neutral,amount)
 }
 return neutral
}
function expressionLabel(action,t){
 // Retain the gesture label through its release; avoid flashing another
 // expression in the short rest before the next section starts.
 let first,active
 for(const [start,key]of action.parts){
   if(!profiles[key])continue
   first??=profiles[key]
   if(t>=start)active=profiles[key]
 }
 return (active||first)?.[1]||'自然'
}
function blink(t,start,end){
 // Limit the closed hold on a long nod. The opening is slower than
 // the downstroke, and the lid rests at the bottom only briefly.
 const inset=Math.max(0,(end-start-.15)*.5)
 return ease(t,start+inset-.093,start+inset+.004)*(1-ease(t,end-inset-.006,end-inset+.139))
}
function override(){
 let selected='auto',from=neutral,age=1
 function apply(p){
   const target=moods[selected]||p.feeling
   return {...p,focus:selected==='auto'&&age>=1?p.focus:null,feeling:age>=1?target:mix(from,target,ease(age))}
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
function simulator(joints,hz,seed){
 const simulateBunches=bunches.simulator(hz,seed,2*stride)
 const chains=[joints.strandR,joints.strandL].map(([x,y],i)=>({
   x:x-joints.neck[0],y:y-joints.neck[1],sign:i?1:-1,
   last:[0,0],speed:[0,0],acc:[0,0],r:new Float64Array(stride),v:new Float64Array(stride)
 }))
 function anchor(p,{x,y}){
   const angle=p.tilt*Math.PI/180,c=Math.cos(angle)-1,s=Math.sin(angle)
   return [p.weight+p.lean+x*c-y*s,p.drop+p.bow+x*s+y*c]
 }
 if(seed){
   const {origin,prev,dt}=seed
   for(const [i,b]of chains.entries()){
     b.last=anchor(origin,b)
     const before=anchor(prev,b)
     b.speed=b.last.map((v,k)=>(v-before[k])/dt)
     for(let j=0;j<stride;j++){
       const k=i*stride+j
       b.r[j]=origin.locks[k]
       b.v[j]=(origin.locks[k]-prev.locks[k])/dt
     }
   }
 }
 return p=>{
   const result=[],roots=[]
   for(const b of chains){
     const {r,v,sign}=b
     const root=anchor(p,b)
     const [ax,ay]=root.map((value,j)=>{
       const velocity=(value-b.last[j])*hz
       const acc=(velocity-b.speed[j])*hz
       b.last[j]=value;b.speed[j]=velocity
       const force=880*Math.tanh(acc/880)
       if(!seed)return force
       // During a handover, distribute the acceleration of a new root
       // across several solver steps to avoid whipping the curl tips.
       b.acc[j]+=0.28*(force-b.acc[j])
       return b.acc[j]*0.65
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
// Vary spontaneous blink spacing. The last listening release has an
// uninterrupted open gaze. Suppress this clock during deliberate closures.
const blinkTimes=[1.42,4.15,7.06,10.07,12.51,14.73]
function decorate(p,t,settings){
 const auto=t%16
 function automatic(start,end){
   const amount=blink(auto,start,end)
   if(!amount)return 0
   const offset=(start+end)*.5-auto
   return p.blinkGaps?.some(([gap,radius])=>Math.abs(gap-offset)<radius)?0:amount
 }
 let blinkAmount=0
 if(settings.blink!==false&&!p.openGreeting){
   for(const time of blinkTimes){
     if(Math.abs(auto-time)<.21){blinkAmount=automatic(time-.024,time+.024);break}
   }
 }
 const f=p.feeling.slice()
 const emphasis=(p.speechMix||0)*(p.voice?.[2]||0)
 f[2]+=.08*emphasis;f[0]+=.09*emphasis
 p.feeling=f
 p.lid=clamp(Math.max(p.lid,blinkAmount,f[7]))
 p.eyes=p.lid>.62
 p.air=t
 p.wind=settings.wind??1
 p.breeze=settings.breeze??p.wind
}
function transition(p,origin,u){
 const t=ease(u)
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
 if(k==='blink')return {head:1}
 const mx=x-246,my=y-137,mu=mx*.956-my*.294,mv=my*.956+mx*.294
 const lip=(1-ease(Math.abs(mv),3.2,8.8))*(1-ease(Math.abs(mu),7.4,12.6))
 if(k!=='blink'){
   w[mu<0?'lipR':'lipL']=lip*ease(Math.abs(mu),1,7)*.24
   w.lipCenter=lip*(1-ease(Math.abs(mu),1,6))*.18
   // The hinge fades toward the temples and ends before the scarf.
   w.jaw=.42*ease(mv,-1,10)*(1-ease(mv,20,29))*(1-ease(Math.abs(mu),8,25))
 }
 w.head=1-Object.values(w).reduce((a,b)=>a+b,0)
 return w
}
function solve(q,p,translate,mul,about){
 const put=(name,x,y)=>{q[name]=mul(q.head,translate(x,y))}
 const axis=(name,x,y)=>put(name,x*.956+y*.294,y*.956-x*.294)
 const [smile,squeeze,rise,asym,,,worry]=p.feeling||neutral
 const [opening,rounded,jaw]=p.voice||[0,0,0]
 // Let the corners relax as the jaw opens. A full smile on an already
 // open aperture would stretch the upper edge into two pointed tips.
 const [attend,ponder,welcome,lift,press]=p.face||neutral
 const animated=clamp(attend+ponder+welcome)
 // The lip surface already draws the expression. Mesh motion only adds
 // a small lateral pull and jaw follow, never a second smile.
 const smilePull=smile*(1-.72*ease(opening,.14,.95))*(1-.79*animated)
 axis('jaw',0,2.65*jaw)
 const [horizontal,vertical]=q.gaze||(p.feeling||neutral).slice(4,6)
 const blink=p.lid??Number(p.eyes),closed=clamp(blink)
 const detail=1-ease(closed,0,.6)
 const narrow=squeeze*(1-closed)+.14*closed+
   detail*(-attend*(.135+.13*lift)+ponder*(.11+.13*press)-.058*welcome)
 const wind=p.wind??0,t=p.air||0
 const breeze=p.breeze??wind
 const flow=breeze===0?0:Math.sin(t*2.15)*.58+Math.sin(t*3.86)*.29+Math.sin(t*1.14)*.28
 for(const [index,side] of ['R','L'].entries()){
   const sign=index?1:-1
   const tension=rise+sign*asym+detail*(.42*lift+sign*.27*ponder*press)
   // Keep the iris on target as the eyelid passes over it. Let the
   // upper lash follow vertical gaze a little without stretching the brow.
   const visible=1-ease(closed,.65,1)
   const follow=vertical*(1-closed)
   axis('iris'+side,2.38*clamp(horizontal,-1,1)*visible/.19,1.45*vertical*visible/.19)
   axis('upperLid'+side,0,(5.54*narrow+.27*sign*asym+.34*follow)/.26)
   axis('lowerLid'+side,0,(-4.15*narrow-1.88*closed*closed-.46*smile*(1-closed)+.14*follow)/.26)
   axis('browIn'+side,0,(-1.88*tension-1.88*worry)/.28)
   axis('browOut'+side,0,(-1.4*tension+1.14*worry)/.28)
   axis('cheek'+side,-.14*sign*smile,-.85*smile/.12)
   axis('lip'+side,sign*(1.65*smilePull*(1-.68*rounded)-.18*rounded)/.24,(-1.94*smilePull*(1-.58*rounded)-.48*sign*asym)/.24)
   // Air deflects the lighter outside locks first. Phase delay, curl
   // compression and radial spread all vary along a lock and between sides.
   const r=(p.locks||[]).slice(index*stride,index*stride+stride)
   const air=(i,phase=0)=>{
     const a=t*(1.91+.13*sign)-.66*i+phase
     return breeze*(.62*Math.sin(a)+.25*Math.sin(1.84*a+.35*sign)+.23*Math.sin(.79*t+sign))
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
 axis('lipCenter',0,(smilePull*.44+.34*worry*(1-animated))/.18)
 const lead=Math.min(wind,1)*((p.locks?.[0]||0)*.52+(p.locks?.[8]||0)*.48)
 q.crown=about(q.head,[222,57],clamp(lead*1.6+flow*breeze*5.7,-12,12))
 put('fringe',clamp(lead*.47+flow*breeze*.78,-2,2)/.24,(-Math.abs(lead)*.18)/.24)
 put('part',clamp(lead*.27+flow*breeze*.48,-1.45,1.45)/.24,0)
}
const api={bunches,weights,solve,simulator,expression,expressionLabel,decorate,transition,blink,override,moods}
if(typeof module==='object')module.exports=api
else global.QigongPortrait=api
})(globalThis)
