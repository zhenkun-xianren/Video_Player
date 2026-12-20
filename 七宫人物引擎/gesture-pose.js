// Mirrored arm poses. Angles live in the shoulder frame of the current
// torso, never in screen space. Signed folds describe the PROJECTION
// of the forearm. Its actual hinge stays positive on both sides.
;(function(global){
'use strict'
const rad=Math.PI/180
const clamp=(v,l=0,h=1)=>Math.max(l,Math.min(h,v))
const mix=(a,b,t)=>a+(b-a)*t
const size=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
const rest={R:[32,164,21,44,72],L:[17,23,8,70,59]}
const limits={raiseArm:[-35,118],foldArm:[-150,249],bendHand:[-40,40],upperSpan:[38,81],lowerSpan:[37,73]}
function register(model,lib){
 function add(k,range,v=0){
   lib.channels.push(k);model.limits[k]=range
   if(v)lib.neutral[k]=v
 }
 for(const side of ['R','L']){
   add('poseArm'+side,[0,1]);add('inward'+side,[0,1])
   Object.entries(limits).forEach(([key,range],i)=>add(key+side,range,rest[side][i]))
 }
 add('halo',[0,1]);add('orbit',[0,1])
}
function apply(side,p,o,e,w,joint,torso,plan){
 const key=k=>p[k+side]
 const t=clamp(key('poseArm')||0)*(1-(plan?.amount||0))
 if(!t)return false
 const s=side==='R'?1:-1
 const cross=key('inward')
 const u=mix(joint.shoulder,key('raiseArm'),t)
 // A folded hand can come to rest on the near hip or across the chest.
 // Reserve the inside branch for such poses. Projecting around the elbow
 // pole shortens the sleeve without scaling the fingers or moving its seam.
 const projected=clamp(key('foldArm'),-150*cross,168+81*cross)
 const b=mix(joint.elbow,projected,t),v=mix(joint.wrist,key('bendHand'),t)
 const la=mix(size(o,e),key('upperSpan'),t),lb=mix(size(e,w),key('lowerSpan'),t)
 const a=(90+torso+s*u)*rad,f=a+s*b*rad
 e[0]=o[0]+la*Math.cos(a);e[1]=o[1]+la*Math.sin(a)
 w[0]=e[0]+lb*Math.cos(f);w[1]=e[1]+lb*Math.sin(f)
 joint.shoulder=u
 joint.elbow=mix(joint.elbow,Math.acos(clamp(Math.cos(projected*rad)*Math.min(1,lb/68),-1,1))/rad,t)
 joint.projected=cross>0||lb<65
 joint.wrist=v;joint.angle=f/rad+90+s*v
 return true
}
// Effects use the solved palms after joint protection, depth and avoidance.
// Both renderer paths draw once, on the same clock, without persistent particles.
function paint(g,q){
 const a=q.pose.halo
 if(!(a>.001))return
 const [x,y]=q.points[5],[u,v]=q.left[3],span=Math.hypot(u-x,v-y)
 const r=clamp(span*.34,19,56)*(.42+.58*a),phase=6.2831853*q.pose.orbit
 const chin=250*q.head[1]+146*q.head[3]+q.head[5]
 const X=(x+u)*.5,Y=Math.max((y+v)*.5-4,chin+1.3*r+10)
 const polar=(t,k)=>[k*Math.cos(t),k*Math.sin(t)]
 g.save()
 // Keep the outer radiance clear of the face even at full reach.
 const top=chin+3
 g.beginPath();g.rect(0,top,480,720-top);g.clip()
 g.translate(X,Y);g.scale(r,r)
 g.globalAlpha*=a
 const fill=g.createRadialGradient(0,0,.04,0,0,1.5)
 for(const [k,c] of [[0,'#fffceb'],[.14,'#ffe4a8d9'],[.46,'#ffbd6266'],[.73,'#e83d8555'],[1,'#fb93c088'],[1.5,'#ff80c000']])fill.addColorStop(k/1.5,c)
 g.fillStyle=fill;g.fillRect(-1.5,-1.5,3,3)
 const line=(color,w)=>{g.lineWidth=w;g.strokeStyle=color;g.stroke()}
 function star(x,y,k,c){
   g.beginPath()
   for(let i=0;i<8;i++){
     const [dx,dy]=polar(i*Math.PI/4,i%2?k*.22:k)
     g.lineTo(x+dx,y+1.3*dy)
   }
   g.closePath();g.fillStyle=c;g.fill()
 }
 const tau=Math.PI*2
 g.lineJoin='round'
 for(let i=0;i<3;i++){
   g.beginPath();g.arc(0,0,[1,.92,.61][i],0,tau)
   line('#c54873aa',.055);line(i===1?'#ffd57b':'#fffbd7',i===1?.015:.024)
 }
 g.save();g.rotate(-phase*.68)
 for(let i=0;i<2;i++){
   g.beginPath()
   for(let j=0;j<3;j++)g.lineTo(...polar((2*j+i)*Math.PI/3,.83))
   g.closePath();line('#cf455a88',.056);line('#fff8b5',.023)
 }
 for(let i=0;i<6;i++)star(...polar(i*Math.PI/3,.84),.1,'#fffff2')
 g.restore()
 for(let i=0;i<36;i++){
   const t=i*tau/36+phase
   if(i%6===0){star(...polar(t,1.02),.13,'#fffadb');continue}
   g.beginPath();g.moveTo(...polar(t,.94));g.lineTo(...polar(t,i%2?.98:1.03));line('#ffeeb2',.02)
 }
 for(let i=0;i<22;i++){
   const t=2.4*i+phase*.31,s=.5+.5*Math.sin(4*phase+5.1*i)
   const [x,y]=polar(t,1.18+.64*s)
   star(x,y,clamp((Y+y*r-chin-4)/16)*(.018+.055*s)*(i%3?1:1.6),i%2?'#ffdc80':'#fff7ed')
 }
 star(0,0,.34+.06*Math.sin(phase*5),'#fffdf0')
 g.restore()
}
// A reel captures a pose and its incoming velocity at every cue, just as
// a click does. Lazy construction makes playback and arbitrary seeks agree.
function reel(engine,lib,snapshot=null){
 const cuts=[['akimbo',3.22],['bashful',3.44],['shrug',3.18],['bounce',3.35],['conjure',lib.actions.conjure.duration]]
 let duration=0
 const segments=cuts.map(([id,length])=>{
   const start=duration;duration+=length
   return {id,length,start}
 })
 function player(i){
   const s=segments[i]
   if(!s.player){
     const p=engine.player(s.id)
     if(i||snapshot){
       const prior=i?player(i-1):null
       if(prior)prior.advance(segments[i-1].length)
       p.play(s.id,false,true,prior?prior.snapshot():snapshot)
     }
     s.player=p
   }
   return s.player
 }
 function sample(t){
   t=clamp(t,0,duration)
   const i=segments.findLastIndex(s=>s.start<=t)
   const {id,start}=segments[i],age=t-start
   const raw=player(i).sample(age)
   return {raw,age,base:id,elapsed:(snapshot?.elapsed||0)+t,voice:[0,0,0],gain:0}
 }
 return {duration,sample,cuts}
}
const api={register,apply,paint,reel}
if(typeof module==='object')module.exports=api
else global.QigongGesturePose=api
})(globalThis)
