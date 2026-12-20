// Two-arm pose projection for B, in the 480 x 720 drawing plane.
// The input is the final two-chain pose, including IK and angular stops.
// No history: a seek, a cut and a simulation sample take the same route.
;(function(global){
'use strict'
const rad=Math.PI/180
const clamp=(x,lo=0,hi=1)=>Math.min(hi,Math.max(lo,x))
const smooth=x=>(x=clamp(x),x*x*(3-2*x))
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
const mix=(a,b,t)=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]
const excess=(x,w)=>x<=0?0:x<w?x*x/(2*w):x-w/2
function rotate(v,o,c,s){
 const x=v[0]-o[0],y=v[1]-o[1]
 v[0]=o[0]+c*x-s*y
 v[1]=o[1]+s*x+c*y
}
// Keep the hand orientation in the forearm frame. Preserve the length of
// each link and the cuff angle, even when the arm was foreshortened by IK.
function swing(a,delta,atElbow){
 const k=atElbow?'elbow':'shoulder',from=a.result[k]
 const hi=atElbow?a.result.maxElbow:144
 const d=clamp(delta,Math.min(0,(atElbow?0:-60)-from),Math.max(0,hi-from))
 if(!d)return
 const pivot=atElbow?a.e:a.origin,c=Math.cos(d*rad),s=Math.sin(a.sign*d*rad)
 if(!atElbow)rotate(a.e,pivot,c,s)
 rotate(a.wrist,pivot,c,s)
 for(const pt of a.hand)rotate(pt,pivot,c,s)
 a.result[k]+=d
 a.result.angle+=a.sign*d
 a.moved=true
}
function axis(q,r,l){
 const center=mix(r.origin,l.origin,.5)
 // Follow the shoulder line at the chest and the pelvis at the hips.
 const [u,v]=q.torso,n=Math.hypot(u,v),x=u/n,y=v/n
 const lateral=p=>(p[0]-center[0])*x+(p[1]-center[1])*y
 const down=p=>(p[1]-center[1])*x-(p[0]-center[0])*y
 const [a,b,c,d,e,f]=q.pelvis
 const hip=[231*a+362*c+e,231*b+362*d+f],offset=lateral(hip)
 const mid=h=>offset*smooth(h/Math.max(80,down(hip)))
 const width=h=>36-5*smooth(h/60)+6*smooth((h-60)/65)
 return {lateral,down,mid,width}
}
// Minimum outward shoulder sweep to pass the tapered chest, waist and
// hip contour. Use the elbow, cuff and palm, not a single wrist test.
function body(a,frame){
 const {lateral,down,mid,width}=frame
 const x0=lateral(a.origin),y0=down(a.origin)
 let angle=0
 function protect(pt,r){
   const h=down(pt),x=-a.sign*(lateral(pt)-x0),y=h-y0
   if(y<=0||h>=177)return
   const required=width(h)+r+3+a.sign*(x0-mid(h))
   if(x>=required)return
   const goal=Math.asin(clamp(required/Math.hypot(x,y),-.92,.92))
   const amount=excess((goal-Math.atan2(x,y))/rad,7)
   angle=Math.max(angle,amount*smooth(y/20)*smooth((177-h)/38))
 }
 protect(a.e,17)
 protect(mix(a.e,a.wrist,.5),16)
 protect(a.wrist,13)
 protect(a.hand[0],10)
 for(let i=1;i<a.hand.length;i++)protect(a.hand[i],4)
 return Math.min(90,angle)
}
// Overlapping discs along the sleeve and across the hand. Sample the
// actual articulated fingertips so a pointing index has its own reach.
function envelope(a){
 const pts=[]
 function add(p,r,upper=false){pts.push({p,r,upper})}
 for(const t of [.32,.65,1])add(mix(a.origin,a.e,t),t===1?17:13,true)
 for(const t of [.2,.4,.6,.8,1])add(mix(a.e,a.wrist,t),t===1?13:16)
 const palm=a.hand[0]
 add(palm,11)
 for(let i=1;i<a.hand.length;i++){
   const tip=a.hand[i]
   add(mix(palm,tip,.5),6);add(tip,4)
 }
 return pts
}
function pressure(r,l,frame){
 // Skip the narrow phase for clearly separated silhouettes.
 const outer=(a,s)=>Math.max(...[a.origin,a.e,a.wrist,...a.hand].map(pt=>frame.lateral(pt)*s))
 if(outer(r,1)+outer(l,-1)< -52)return {amount:0,gap:Infinity}
 const left=envelope(l),right=envelope(r)
 const {lateral,down}=frame
 let amount=0,gap=Infinity
 const steer=(a,node,push)=>{
   const y=down(node.p)-down(a.e)
   // A raised forearm yields by opening the elbow. A lowered arm
   // swings away at the shoulder. Blend both near a horizontal arm.
   const unfold=node.upper?0:smooth((10-y)/44)
   const arm=distance(node.p,a.origin)
   a.lift=Math.max(a.lift,(1-unfold)*push/Math.max(30,arm)/rad)
   a.open=Math.max(a.open,unfold*push/Math.max(32,distance(node.p,a.e))/rad)
 }
 for(const a of right)for(const b of left){
   const width=a.r+b.r,dy=Math.abs(down(b.p)-down(a.p))
   const dx=lateral(b.p)-lateral(a.p)
   if(dx>width+17||dy>width+17)continue
   gap=Math.min(gap,Math.hypot(dx,dy)-width)
   // Signed separation also resolves coincident centres and crossed
   // paths without flipping the preferred side at the point of impact.
   const push=excess(width+10-dx,12)*smooth((width+17-dy)/25)
   if(!push)continue
   amount=Math.max(amount,push)
   steer(r,a,push);steer(l,b,push)
 }
 return {amount,gap}
}
function solve(q,p,r,l,targets){
 const frame=axis(q,r,l)
 const info={body:0,pair:0,blocked:false}
 const linked=q.actionContacts.reduce((v,c)=>targets[c.target].joint==='elbowL'?Math.max(c.amount,v):v,0)
 const supported=(1-smooth(((p.Bbrace||0)+(p.Bchin||0))/.48))*(1-smooth(linked))
 for(const a of [r,l]){
   const right=a===r
   a.sign=right?1:-1
   const contacts=q.actionContacts.filter(c=>c.hand===a.side)
   a.lock=clamp(contacts.reduce((w,c)=>w+c.amount,0))
   const behind=q.armDepth?.[a.side]||0
   a.free=supported*(1-smooth(a.lock))*(right?1:1-smooth(p.Bear||0))*(1-smooth(behind/.45))
   a.travel=0
   const reach=contacts.some(c=>c.spatial)?a.lock:0
   const freedom=a.free*(right?smooth((p.Bwave+p.Boffer)*1.6+reach*2):1)
   const across=clamp(4*(p['inward'+a.side]||0)*(p['poseArm'+a.side]||0))
   const angle=freedom?body(a,frame)*freedom*(1-smooth(across)):0
   const initial=a.result.shoulder
   swing(a,angle,false)
   const shift=a.result.shoulder-initial
   // Let the elbow unfold as it leaves the ribs. Keep the hand closer
   // to its authored path without forcing it back through the waist.
   if(shift>0)swing(a,-Math.min(.53*shift,.8*a.result.elbow),true)
   info.body=Math.max(info.body,shift)
 }
 // An explicit hand target takes priority over the resting scarf grip.
 // The supporting hand and its planted elbow are solved as one contact.
 const total=Math.max(1,r.free+l.free)
 for(let i=0;i<4;i++){
   r.lift=l.lift=r.open=l.open=0
   // Arms on opposite sides of the torso may overlap in projection.
   const separation=Math.abs((q.armDepth?.R||0)-(q.armDepth?.L||0))
   const coupling=1-smooth((separation-.25)/.3)
   if(!coupling||!r.free&&!l.free&&!(r.lock&&l.lock))break
   const {amount,gap}=pressure(r,l,frame)
   if(!i)info.gapBefore=gap
   info.gap=gap
   if(!amount||!supported||i===3)break
   for(const a of [r,l]){
     const weight=coupling*a.free/total
     const before=a.result.shoulder,fold=a.result.elbow
     swing(a,Math.min(28,a.lift)*weight,false)
     swing(a,-Math.min(28,a.open)*weight,true)
     a.travel+=a.result.shoulder-before+fold-a.result.elbow
     info.pair=Math.max(info.pair,a.travel)
   }
 }
 info.blocked=!linked&&r.lock>=.9999&&l.lock>=.9999&&info.gap< -3
 q.avoidance=info
}
const api={solve}
if(typeof module==='object')module.exports=api
else global.QigongAvoidance=api
})(globalThis)
