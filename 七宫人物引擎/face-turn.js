// Daily B, camera in the portrait's inclined eye-line coordinates.
// Geometry is stored once per material point, shared by every expression.
// Units below are 480-wide bind coordinates, not device or atlas pixels.
;(function(global){
'use strict'
const a=1/Math.hypot(.956,.294),c=.956*a,s=.294*a
const smooth=(lo,hi,x)=>{
 const u=Math.max(0,Math.min(1,(x-lo)/(hi-lo)))
 return u*u*(3-2*u)
}
function bind(x,y){
 const dx=x-240.7,dy=y-114.75
 const u=c*dx-s*dy,v=s*dx+c*dy
 const r=Math.abs(u)
 // The fringe belongs to the cranium. Tie the outer temples to the
 // pigtail roots and taper the underside of the jaw into the collar.
 const w=(1-smooth(32,69,r))*smooth(-75,-36,v)*(1-smooth(42,63,v))
 if(!w)return null
 const jaw=smooth(19,48,v),crown=smooth(15,58,-v)
 // Depth of the curved cheek, bridge and protruding nose. The broad
 // forehead rotates behind the fringe. Preserve the original asymmetry.
 const dome=31-8*jaw-9*crown
 const cheek=dome*Math.exp(-.5*(u/(36+6*crown-4*jaw))**2)
 const tip=4.25*Math.exp(-.5*(((u+4)/7.6)**2+((v-11)/6.1)**2))
 return [u,v,cheek+tip,w]
}
// The upper neck contains the same jaw line, in the body's atlas.
// Convert it back to head UV before binding, then release at the cowl.
function underJaw({world,face},x,y){
 const u=(x-world[4])/world[0],v=(y-world[5])/world[3]
 const point=bind(face[0]*u+face[2]*v+face[4],face[1]*u+face[3]*v+face[5])
 // The left lock meets the scarf at column 444 of B's master.
 // Keep its underlap planted while the chin moves over it.
 if(point)point[3]*=smooth(444,504,u)*(1-smooth(277,316,v))
 return point
}
function solve(p){
 // Drive yaw from the damped neck and reach solver, never raw pupil
 // displacement or head roll. An authored offset survives a manual look.
 const follow=(p.followYaw||0)+.68*(p.support?.twist||0)*(1-(p.look?.[2]||0))
 const contact=Math.max(p.Bear||0,p.Bchin||0)
 const target=(p.faceYaw||0)+follow*(1-.56*contact)
 if(Math.abs(target)<1e-7)return null
 const mag=Math.abs(target)
 const amount=mag<.8?mag:.8+.2*Math.tanh((mag-.8)/.2)
 const degrees=22*amount*Math.sign(target),theta=degrees*Math.PI/180
 return {degrees,sin:Math.sin(theta),cos:Math.cos(theta)}
}
// Differential pinhole projection. At rest every vertex lands exactly
// on the supplied portrait. The pivot is behind the bridge of the nose.
function shift([u,v,z,w],rotation){
 const depth=u*rotation.sin+z*(1-rotation.cos)
 const scale=240/(240+depth)
 const du=w*((u*rotation.cos+z*rotation.sin)*scale-u)
 const dv=w*v*(scale-1)
 return [c*du+s*dv,c*dv-s*du]
}
function local(rotation,at){
 if(!rotation)return at
 const node=bind(...at)
 if(!node)return at
 const [dx,dy]=shift(node,rotation)
 return [at[0]+dx,at[1]+dy]
}
const api={bind,underJaw,solve,shift,local}
if(typeof module==='object')module.exports=api
else global.QigongFaceTurn=api
})(globalThis)
