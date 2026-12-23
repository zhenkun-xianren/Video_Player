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
// Cross sections of the outer envelope for the hairline, temples and jaw.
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
 return [(r-l)*.5/Math.sin(angle),(r+l)*.5/(1-Math.cos(angle)),u,w,v,0,nape?null:volume(u,v)]
}
function underJaw({world,face},x,y){
 const u=(x-world[4])/world[0],v=(y-world[5])/world[3]
 const point=bind(face[0]*u+face[2]*v+face[4],face[1]*u+face[3]*v+face[5],true)
 if(point){
   const upper=smooth(422,527,u)*(1-smooth(260,320,v))
   point[3]*=.52*upper*(1-.7*smooth(530,600,u))
   point[5]=smooth(430,500,u)*(1-smooth(253,346,v))
   // Hide the duplicate jaw stroke on the neck atlas on a right turn.
   point[7]=smooth(420,480,u)*(1-smooth(524,584,u))*(1-smooth(248,377,v))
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
 return {degrees,sin:Math.sin(theta),cos:Math.cos(theta),power:smooth(0,limit,Math.abs(degrees))}
}
// Head space is in painted pixels, +Z towards the viewer. Bind a curved
// cranium with a separate nasal ridge. Keep the calibrated outer silhouette
// at the sideburns and the painted throat insert under the jaw.
function volume(u,v){
 const d=Math.abs(u),radius=Math.min(23,d)
 const nose=Math.exp(-.5*((u+4.5)/15.6)**2)*smooth(2,12,v)*(1-smooth(13,22,v))
 const z=39-.0087*(2*d-radius)*radius+7*nose
   -3*smooth(12,38,v)-7*smooth(24,44,v)-11*smooth(20,67,-v)
 const jaw=smooth(14,41,v)*Math.exp(-.5*(u/23)**2)
 const weight=(1-smooth(28,78,d))*smooth(-79,-27,v)*(1-smooth(33,62,v))
 return {z,weight,nose,jaw,rim:Math.sign(u)*smooth(8,32,d),light:lighting(u,v)}
}
const focal=405
function shift([z,r,u,w,v,nape=0,node,occlusion=0],rotation){
 const {sin,cos}=rotation
 let du=w*(z*sin+r*(1-cos))
 let dv=-w*v*u*sin*(1-smooth(25,70,Math.abs(u)))/700
 if(node&&node.weight){
   const scale=focal/(focal+u*sin+node.z*(1-cos))
   // The reference is inclined and its nose and jaw are both left
   // of centre. Correct the contour for the right-facing silhouette.
   const bias=Math.max(0,sin)**2
   // Preserve the outer orbital rim as the far eye recedes.
   const x=(u*cos+node.z*sin)*scale+node.nose*(10*(1-cos)+4.5*bias)-10*node.jaw*bias
     +2.6*node.rim*sin*sin
   du+=(x-u-du)*node.weight
   dv+=(v*(scale-1)-dv)*node.weight
 }
 return [c*du+s*dv,c*dv-s*du-nape*(35*(1-cos)+4.8*sin)-occlusion*10.5*Math.max(sin,0)**2]
}
// Light is evaluated at bind-space positions shared by the portrait,
// eyelids and speech atlas. Positive Z faces the camera. A soft key above
// the camera, cheek bounce, and occlusion under the fringe and nose.
function lighting(u,v){
 const d=Math.abs(u)
 const mask=smooth(-32,-10,v)*(1-smooth(32,43,v))*(1-smooth(29,41,d))
 const spot=(x,y,w,h)=>Math.exp(-.5*(((u-x)/w)**2+((v-y)/h)**2))
 const bridge=spot(-4.8,9.3,2.5,3.7)
 const under=spot(-4,14.2,3,1.8)
 const socket=spot(0,-9,28,4)
 const side=4.1
 const castL=spot(-4-side,12.6,3.4,2.0),castR=spot(-4+side,12.6,3.4,2.0)
 const roll=spot(0,26,16,11)
 const cheek=spot(-19,9,8,4)+spot(17,9,8,4)
 const nx=.021*u,ny=.018*(v-6),inv=1/Math.hypot(nx,ny,1)
 return {mask,nx:nx*inv,ny:ny*inv,nz:inv,
   glow:.15*bridge-.144*under+.048*cheek-.13*socket+.059*roll,
   castL,castR,edge:smooth(27,40,d),low:smooth(22,43,v)}
}
function material(point,rotation,out,i){
 out[i]=0;out[i+1]=0
 if(!rotation||!point)return
 const [,,,w,v,,node]=point
 const {sin,cos,power}=rotation
 if(!node){
   out[i]=-power*.28*w*smooth(18,45,v)
   return
 }
 const {nx,ny,nz,mask,glow,castL,castR,edge,low}=node.light
 const key=(nz*cos-nx*sin)*.92-ny*.39
 const shade=.035-.29*(1-smooth(.27,.84,key))-.06*edge-.11*low
 const cast=sin>0?castL:castR
 const skin=shade+glow-.173*cast
 const hair=.035-.175*(1-smooth(.08,.74,key))-.09*low
 out[i]=power*w*(hair+(skin-hair)*mask)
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
const api={bind,underJaw,solve,shift,local,limit,sidePanels,material}
if(typeof module==='object')module.exports=api
else global.QigongFaceTurn=api
})(globalThis)