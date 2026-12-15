// Atlas coordinates in the original 480 x 720 portrait space.
// Measure the upper scarf fold, not the moving eyes, mouth, hands or bow.
// Offsets are relative to the collar in the idle cell. They compensate for
// changes of registration when switching from one arm drawing to another.
const collar=new Map([['idle',[0,0]]])
function register(first,offsets){offsets.forEach((p,i)=>collar.set(first+i,p))}
register(210,[
  [0,0],[0,0],[-6,4],[-6,4],[-6,5],[-6,5],[-5,6],[-6,6],
  [-6,6],[-8,6],[-8,6],[-7,6],[-8,5],[-8,5],[-7,6],[-7,6],
  [-7,6],[-8,7],[-7,8],[-8,8],[-7,8],[-6,8],[-6,7],[-5,7],
  [-4,6],[-4,4],[-5,4],[-1,0],[-1,1],[0,0]
])
register(241,[
  [-2,-3],[-4,-6],[-6,-9],[-4,-7],[-3,-5],[-2,-3],[-1,-2],[-1,7],
  [-1,7],[-2,7],[-3,6],[-3,6],[-3,8],[-3,10],[-3,13],[-3,10],
  [-2,9],[-3,6],[-1,7],[-1,7],[-1,7],[0,7]
])
register(266,[
  [-6,-9],[-4,-6],[-2,-3]
])
register(271,[
  [0,4],[-1,8],[-2,12],[-3,11],[-4,11],[-6,10],[-6,11],[-1,15],
  [-1,15],[-1,18],[-1,20],[0,23],[-2,21],[-3,20],[-5,19],[-7,18],
  [-6,16],[-5,14],[-4,12],[-4,12],[-6,11],[-6,11],[-6,10],[-4,14],
  [-4,13],[-3,10],[-2,6],[-1,3],[0,0]
])

// Each cutout uses its backing plate's collar, never that of its moving hand.
function plate(row){
 const {method,u,from}=row
 switch(method){
   case 'spread':return u>.49?248:247
   case 'settle':return u<.36?(1-1.48*u>.49?248:247):245
   case 'gather':return 245
   case 'enter':return 242
   case 'across':return 275
   case 'chest':return 277
   case 'prepare':return u<.52?211:from===236?236:212
   case 'point':return 218
   case 'lower':return 227
   case undefined:return row.id
   default:throw Error('Unknown backing plate '+method)
 }
}

// One set of keys for the whole gesture. Frame, left/right lean, forward
// drop at the collar and neck roll, in pixels and degrees. No head timer.
const keys=[
 [0,0,0,0],[13,0,0,0],[21,-6,4,.8],[29,-6,6,1.6],[36,-8,6.5,2.7],
 [47,-7,5.4,1.6],[54,-7,6,2],[61,-7,7.7,2.5],[70,-5,6.8,1.7],
 [75,-4,3.5,.9],[79,0,1,.2],[85,-3.5,10,2.2],[94,-5,11,2.9],
 [100,-2,15,4.1],[107,0,21.2,5.7],[113,-4,19.9,5.1],[120,-6,18.5,4.6],
 [126,-4.2,12.3,3],[134,-6,10.5,2.5],[142,-4,11.7,2.4],
 [148,-1,-.9,.1],[152,-5,-7,-1.4],[161,-2,-2.8,-.6],
 [173,-1.5,6.9,2.2],[181,-3,6.7,2.4],[186,-3.1,11.5,3.4],
 [194,-1.8,6.7,2.5],[200,-1,7,2],[214,-3.4,-4.3,-.6],
 [222,-5.8,-9,-1.3],[231,-5.8,-9,-1.3],
 [243,-2.7,1.4,3.3],[245,-2.7,1.4,3.3],[254,-4,-6,-.7],
 [259,-4,-6,-.7],[270,-2,-3,-.2],[277,0,0,0],
 [289,1,1.4,.8],[304,-.3,-.5,-.3],[318,0,0,0],[330,0,0,0]
]
function motion(frame){
 const i=keys.findIndex(p=>p[0]>frame)
 if(i<=0)return [0,0,0]
 const a=keys[i-1],b=keys[i],u=(frame-a[0])/(b[0]-a[0])
 return [1,2,3].map(k=>{
   // Shape-preserving Hermite interpolation. Reach zero velocity on a
   // hold or reversal, while passing through intermediate poses smoothly.
   function slope(j){
     const p=keys[j-1],q=keys[j],r=keys[j+1]
     if(!p||!r)return 0
     const left=(q[k]-p[k])/(q[0]-p[0]),right=(r[k]-q[k])/(r[0]-q[0])
     return left*right<=0?0:2*left*right/(left+right)
   }
   return a[k]+(b[k]-a[k])*u*u*(3-2*u)
     +(b[0]-a[0])*u*(1-u)*((1-u)*slope(i-1)-u*slope(i))
 })
}
const NX=246,NY=155,ROOT=387,arm=ROOT-NY,rad=Math.PI/180
function solve(row,frame){
 const source=plate(row),anchor=collar.get(source)
 if(!anchor)throw Error('Missing scarf registration for cell '+source)
 const [sx,sy]=anchor,[x,y,tilt]=motion(frame)
 // Project the axis of the upper body onto the screen. A lean changes the
 // projected length along the spine, keeping the shoulder span constant.
 const native=Math.atan2(sx,arm-sy),lean=Math.atan2(x,arm-y)
 const projection=Math.hypot(x,arm-y)/Math.hypot(sx,arm-sy)
 const cn=Math.cos(native),sn=Math.sin(native),c=Math.cos(lean),s=Math.sin(lean)
 const a=c*cn+s*projection*sn,b=s*cn-c*projection*sn
 const d=c*projection*cn+s*sn,h=c*sn-s*projection*cn
 const matrix=[a,b,h,d,NX-a*NX-h*ROOT,ROOT-b*NX-d*ROOT]
 const project=(px,py)=>[a*px+h*py+matrix[4],b*px+d*py+matrix[5]]
 const joint=project(NX+sx,NY+sy)
 // The child's origin is the transformed collar, even during held drawings.
 return {source,matrix,project,joint,angle:tilt*rad,anchor,projection}
}
function attachHead(g,p){
 g.translate(...p.joint)
 g.rotate(p.angle)
 g.translate(-NX,-NY)
}
module.exports={plate,solve,attachHead,motion,NX,NY}
