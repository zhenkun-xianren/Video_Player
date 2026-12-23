// Daily B. Calibrated horizontal cross-sections of the two side drawings.
// u and v are distances along and across the original inclined eye line.
;(function(global){
'use strict'
const a=1/Math.hypot(.956,.294),c=.956*a,s=.294*a
const limit=38,angle=limit*Math.PI/180
const smooth=(lo,hi,x)=>{
 const u=Math.max(0,Math.min(1,(x-lo)/(hi-lo)))
 return u*u*(3-2*u)
}
// Eye corners, brow bridge, temples and cheek contour. The far eye
// keeps its inner volume. Take up the shortening in the temple instead.
const columns=[-84,-60,-50,-35,-28,-20,-11,-5,5,11,20,29,35,46,59,84]
const brow=   [-84,-57,-42,-19,-11, -2,  7, 12,20,24,31,38,41,47,58,84]
const jaw=    [-84,-58,-44,-21,-12, -3,  7, 13,22,27,33,38,41,47,58,84]
// Monotone cubic Hermite derivatives at the contour stations.
function contour(values){
 const slopes=values.slice(1).map((x,i)=>(x-values[i])/(columns[i+1]-columns[i]))
 const tangent=values.map((_,i)=>i&&i<slopes.length?
   2*slopes[i-1]*slopes[i]/(slopes[i-1]+slopes[i]):1)
 return u=>{
   const i=columns.findIndex(x=>x>=u)-1
   if(i<0)return u
   const h=columns[i+1]-columns[i],t=(u-columns[i])/h,k=1-t
   return values[i]+(values[i+1]-values[i])*t*t*(1+2*k)+h*t*k*(k*tangent[i]-t*tangent[i+1])
 }
}
const upper=contour(brow),lower=contour(jaw)
function bind(x,y,nape=false){
 const dx=x-240.7,dy=y-114.75
 const u=c*dx-s*dy,v=s*dx+c*dy
 if(Math.abs(u)>=84||v<=-90||v>=76)return null
 const w=smooth(-90,-30,v)*(1-smooth(42,76,v))
 const lowerMix=smooth(5,23,v)
 // The nose in the resting illustration already points slightly left.
 // The right-facing drawing travels farther across the bridge.
 const bridge=nape?0:Math.exp(-.5*((u+4.5)/15.5)**2)*smooth(5,12.8,v)*(1-smooth(13,21,v))
 const chin=2.25*smooth(24,42,v)*Math.exp(-.5*(u/18)**2)
 function endpoint(side){
   const t=u*side,b=upper(t)
   const x=b+(lower(t)-b)*lowerMix+(side>0?7.6:4.8)*bridge-chin
   return side*(x-t)
 }
 const r=endpoint(1),l=endpoint(-1)
 // Solve each point's rotation radius and depth from both extremes.
 // Matching tangents at zero means the same path on the way back.
 return [(r-l)*.5/Math.sin(angle),(r+l)*.5/(1-Math.cos(angle)),u,w,v]
}
function underJaw({world,face},x,y){
 const u=(x-world[4])/world[0],v=(y-world[5])/world[3]
 const point=bind(face[0]*u+face[2]*v+face[4],face[1]*u+face[3]*v+face[5],true)
 if(point){
   const upper=smooth(440,525,u)*(1-smooth(260,320,v))
   point[3]*=.52*upper*(1-.7*smooth(530,600,u))
   point[5]=smooth(430,500,u)*(1-smooth(245,332,v))
 }
 return point
}
function solve(p){
 const follow=(p.followYaw||0)+.68*(p.support?.twist||0)*(1-(p.look?.[2]||0))
 const contact=Math.max(p.Bear||0,p.Bchin||0)
 const target=(p.faceYaw||0)+follow*(1-.56*contact)
 if(Math.abs(target)<1e-7)return null
 const mag=Math.abs(target)
 const amount=mag<.8?mag:.8+.2*Math.tanh((mag-.8)/.2)
 const degrees=limit*amount*Math.sign(target),theta=degrees*Math.PI/180
 return {degrees,sin:Math.sin(theta),cos:Math.cos(theta)}
}
function shift([z,r,u,w,v,nape=0],rotation){
 const du=w*(z*rotation.sin+r*(1-rotation.cos))
 const dv=-w*v*u*rotation.sin*(1-smooth(25,70,Math.abs(u)))/700
 return [c*du+s*dv,c*dv-s*du-nape*(35*(1-rotation.cos)+4.8*rotation.sin)]
}
function local(rotation,at){
 if(!rotation)return at
 const node=bind(...at)
 if(!node)return at
 const [dx,dy]=shift(node,rotation)
 return [at[0]+dx,at[1]+dy]
}
// Project the visible rim of the near ear out from under the temple.
// Each side has its own painted cartilage and sideburn. The reveal is a
// change in visible extent, with zero coverage and velocity at the threshold.
function sidePanels(q){
 const m=q.head,yaw=q.faceTurn?.degrees||0
 for(const side of [-1,1]){
   const veil=side<0?'templeLeft':'templeRight'
   const cover=smooth(2,17,Math.abs(yaw))
   if(cover){
     // Carry a lock over the sliver of the original ear as it leaves
     // view. Attach the lock in its original head frame, under the rim.
     const x=side<0?-56:46.8,y=side<0?-15:16
     const pt=local(q.faceTurn,[240.7+c*x+s*y,114.75-s*x+c*y])
     const k=side<0?.68:.95
     q[veil]=[(m[0]*c-m[2]*s)*k,(m[1]*c-m[3]*s)*k,(m[0]*s+m[2]*c)*.91,(m[1]*s+m[3]*c)*.91,
       m[0]*pt[0]+m[2]*pt[1]+m[4],m[1]*pt[0]+m[3]*pt[1]+m[5]]
     q[veil].coverage=cover
   }
   const name=side<0?'sideLeft':'sideRight'
   const t=smooth(3,limit,-side*yaw)
   if(!t){q[name]=null;continue}
   const u=side<0?-37+9*t:46-9.5*t,v=side<0?8:16.6-1.6*t
   const width=side<0?.54+.32*t:.87+.18*t
   const x=240.7+c*u+s*v,y=114.75-s*u+c*v
   const a=m[0]*c-m[2]*s,b=m[1]*c-m[3]*s
   const d=m[0]*s+m[2]*c,e=m[1]*s+m[3]*c
   q[name]=[a*width,b*width,d,e,m[0]*x+m[2]*y+m[4],m[1]*x+m[3]*y+m[5]]
   q[name].coverage=smooth(9,26,-side*yaw)
 }
}
const api={bind,underJaw,solve,shift,local,limit,sidePanels}
if(typeof module==='object')module.exports=api
else global.QigongFaceTurn=api
})(globalThis)