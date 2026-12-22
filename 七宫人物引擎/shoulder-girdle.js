// Daily B, projected shoulder girdle. Solve from the actual arm path
// after reaching and avoidance, before the sleeve and hair constraints.
;(function(global){
'use strict'
const rad=Math.PI/180
const clamp=x=>Math.max(0,Math.min(1,x))
const ramp=(x,a,b)=>{const t=clamp((x-a)/(b-a));return t*t*(3-2*t)}
const point=([a,b,c,d,u,v],x,y)=>[a*x+c*y+u,b*x+d*y+v]
function demand(q,chain){
 const {origin:o,e,wrist:w,side}=chain,p=q.pose,s=side==='R'?-1:1
 const [a,b]=q.torso
 const lateral=t=>s*(a*(t[0]-o[0])+b*(t[1]-o[1]))
 const down=t=>a*(t[1]-o[1])-b*(t[0]-o[0])
 const x=lateral(e),y=down(e),u=lateral(w),v=down(w)
 // A bent wrist at the face is not sufficient to lift the shoulder.
 // The elbow carries the elevation signal. The hand contributes reach.
 const length=Math.hypot(x,y),span=Math.hypot(u,v)
 const lift=ramp(Math.atan2(Math.max(0,x),y)/rad,23,109)*ramp(length,15,51)
 const back=ramp(q.armDepth[side],.12,.91)
 const cross=ramp(-u,5,57)*(1-ramp(v,45,97))
 const inward=(p['poseArm'+side]||0)*(p['inward'+side]||0)
 const gather=inward*(1-ramp(v,4,58))*(1-ramp(x,18,76))
 const reach=ramp(span,72,125)*ramp(u,18,85)*(1-ramp(v,48,101))
 const forward=(1-back)*(1-(1-cross)*(1-gather)*(1-.42*reach))
 return {lift:lift*(1-back),forward,back,reach:reach*(1-back)}
}
// Rotate about the solved elbow. Preserve both segment lengths, wrist
// orientation, and the other arm's support point even on a projected fold.
function follow(chain,dx,dy,s){
 const {origin:o,e,result:j}=chain
 const x=o[0]-e[0],y=o[1]-e[1]
 const angle=-s*Math.atan2(x*dy-y*dx,x*x+y*y+x*dx+y*dy)/rad
 const room=angle>0?Math.min(144-j.shoulder,j.elbow):
                    Math.min(j.shoulder+60,j.maxElbow-j.elbow)
 const change=room>0?room*Math.tanh(angle/room):0
 const theta=-s*change*rad,c=Math.cos(theta),b=Math.sin(theta)
 o[0]=e[0]+c*x-b*y;o[1]=e[1]+b*x+c*y
 j.shoulder+=change;j.elbow-=change
}
function articulate(q,chain,d,other){
 const {origin,side,spec}=chain,m=q.torso,s=side==='R'?-1:1
 const manual=origin[1]-point(m,...spec.start)[1]
 const [x,y]=spec.start
 // The inner clavicle stays on the sternum. Its outer end climbs an
 // arc and shortens in projection as the scapula wraps around the ribs.
 const pivot=[240,192],lateral=x+s*7,top=y-21
 const radius=Math.hypot(lateral-pivot[0],top-pivot[1])
 const rest=Math.atan2(top-pivot[1],Math.abs(lateral-pivot[0]))
 const elevation=10*d.lift+2.3*d.reach+2.6*d.forward-.85*d.back
 const protraction=6.8*d.forward-2.6*d.back-1.2*d.lift
 const rotation=24*d.lift+4.5*d.reach+5*d.forward-4*d.back
 const outer=[pivot[0]+s*(radius*Math.cos(rest-elevation*rad)-protraction),
              pivot[1]+radius*Math.sin(rest-elevation*rad)]
 // A unilateral reach unloads the opposite shoulder. Symmetric lifts
 // cancel this component without changing the head or planted feet.
 const counter=1.45*other.lift*(1-d.lift)
 outer[1]+=counter
 const delta=[outer[0]-lateral,outer[1]-top]
 const ac=point(m,...outer);ac[1]+=manual
 const tip=point(m,...pivot)
 const cs=Math.cos(rotation*rad),sn=Math.sin(rotation*rad)
 const blade=(u,v)=>[ac[0]+s*(cs*u+sn*v)*m[0]+(cs*v-sn*u)*m[2],
                       ac[1]+s*(cs*u+sn*v)*m[1]+(cs*v-sn*u)*m[3]]
 const root=origin.slice()
 const seat=blade(-7,10)
 follow(chain,seat[0]-root[0]+11*m[2],seat[1]-root[1]+11*m[3],s)
 return {...d,side,root,rise:-manual,sternum:tip,acromion:ac,spine:blade(-26,8),
         inferior:blade(-17,43),socket:origin.slice(),rotation,elevation,protraction,
         dx:m[0]*delta[0]+m[2]*delta[1],dy:m[1]*delta[0]+m[3]*delta[1]}
}
function solve(q,right,left){
 const r=demand(q,right),l=demand(q,left)
 q.girdle={R:articulate(q,right,r,l),L:articulate(q,left,l,r)}
}
// Debug projection in the same 480 x 720 space as the visible garment.
function overlay(g,q){
 g.save()
 g.lineJoin=g.lineCap='round'
 for(const side of ['R','L']){
   const d=q.girdle[side]
   const {acromion:a,spine:b,inferior:c,sternum:root,socket:o}=d
   g.beginPath();g.moveTo(...a);g.lineTo(...b);g.lineTo(...c);g.closePath()
   g.fillStyle='#9ed8ff55';g.fill()
   g.strokeStyle='#3c2340';g.lineWidth=3.7;g.stroke()
   g.strokeStyle='#97e5ff';g.lineWidth=1.7;g.stroke()
   g.beginPath();g.moveTo(...root);g.lineTo(...a);g.lineTo(...o)
   g.strokeStyle='#3c2340';g.lineWidth=5;g.stroke()
   g.strokeStyle='#ffe68e';g.lineWidth=2.5;g.stroke()
   for(const pt of [a,root]){
     g.beginPath();g.arc(...pt,3.25,0,Math.PI*2)
     g.fillStyle='#ffe68e';g.fill()
     g.strokeStyle='#3c2340';g.lineWidth=1.3;g.stroke()
   }
 }
 g.restore()
}
const api={solve,overlay}
if(typeof module==='object')module.exports=api
else global.QigongGirdle=api
})(globalThis)
