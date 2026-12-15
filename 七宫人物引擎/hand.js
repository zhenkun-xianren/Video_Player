// Three-dimensional hand in wrist coordinates. X points toward the thumb,
// Y extends through the middle finger, Z faces the viewer. All units are
// portrait pixels; angles are degrees. There is no hand sprite in the player.
;(function(global){
'use strict'
const rad=Math.PI/180,sin=Math.sin,cos=Math.cos
const clamp=(v,a,b)=>Math.max(a,Math.min(v,b))
const ease=t=>{t=clamp(t,0,1);return t*t*(3-2*t)}
const add=(p,v,s=1)=>[p[0]+s*v[0],p[1]+s*v[1],p[2]+s*v[2]]
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
const norm=a=>{const len=Math.hypot(...a)||1;return a.map(x=>x/len)}
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
function solve(def,p){
 const yaw=rad*p.palmTurn,pitch=rad*p.palmPitch,fan=p.fanR
 const cup=p.cup+.17*Math.max(0,-fan),s=sin(yaw),c=cos(yaw),a=cos(pitch),b=sin(pitch)
 function rotate([x,y,z]){
   const dz=y*b+z*a
   return [x*c+dz*s,y*a-z*b,dz*c-x*s]
 }
 function flex([x,y,z]){
   // The little-finger side folds towards the thumb across the metacarpal arch.
   const w=ease((y-9)/28),arch=clamp(-x/14,0,1)
   return [x*(1-.087*cup*w)+1.65*cup*w*arch,y,
        z+(arch*arch*4.6+.95*x*x/196)*cup*w]
 }
 const joints=def.fingers.map(f=>{
   const thumb=f.id==='thumb',v=p[f.id+'Bend']
   const bend=clamp(v+.11*Math.max(-fan,0),0,1)
   const spread=(f.rest+f.spread*fan*(1-.4*bend))*rad
   const o=flex(f.base)
   if(thumb){o[2]+=cup*1.8;o[0]-=cup*.85}
   const chain=[o],dirs=[]
   let angle=0
   for(let i=0;i<3;i++){
     const open=1-.43*Math.max(0,fan)
     angle+=rad*(f.flex[i]*open+bend*(thumb?[12,17,24]:[32,48,33])[i])
     const side=spread+rad*(thumb?[-1,1,-8][i]-11*bend:([0,1,2][i]*(-.18*f.base[0]-1.4)))
     const dir=[sin(side)*cos(angle),cos(side)*cos(angle),sin(angle)]
     dirs.push(dir)
     chain.push(add(chain[i],dir,f.lengths[i]))
   }
   return {name:f.id,chain,dirs,tip:chain[3],world:chain.map(rotate),radius:f.radius}
 })
 return {joints,flex,rotate,cup,yaw,pitch}
}
function build(def,p,pose=solve(def,p)){
 const {joints,flex,rotate,cup}=pose,points=[],triangles=[],colors=[],marks=[],parts=[]
 const sides=16
 function ring(first,section){
   const start=points.length
   for(let i=0;i<sides;i++){
     const theta=i*Math.PI*2/sides
     const [xyz,normal,accent,part]=section(cos(theta),sin(theta))
     const pt=rotate(xyz),n=rotate(normal)
     // Let the sleeve keep its width over the first few pixels of the wrist.
     if(xyz[1]<8&&part===0){
       const u=ease((xyz[1]+4)/12)
       for(let j=0;j<3;j++)pt[j]=xyz[j]*(1-u)+pt[j]*u
     }
     points.push(pt)
     parts.push(part)
     const dim=clamp(.16-.37*n[0]-.21*n[1]+.36*(1-n[2])+accent,-.09,1)
     colors.push(dim)
     if(!first){
       const a=start+i,b=start+(i+1)%sides
       triangles.push([a-sides,a,b],[b,b-sides,a-sides])
     }
   }
 }
 for(let j=0;j<def.palmSections.length;j++){
   const [height,x0,rx,rz,z0]=def.palmSections[j]
   ring(j===0,(c,s)=>{
     const x=x0+rx*c,upper=ease((height-30)/13)
     const y=height-upper*(4.2*Math.max(-c,0)**1.8+1.25*c*c)
     const palm=Math.max(0,s),pad=ease((y-10)/9)*(1-ease((y-25)/12))
     const z=z0+rz*s+palm*pad*(3.25*Math.max(c,0)+.72*c*c)-1.08*cup*palm*ease((y-15)/10)
     const rim=height>41?(height-41)*.22:0
     const normal=norm([c*.71,rim,s])
     const accent=.13*pad*Math.max(0,c)+.39*(1-ease(y/10))+.06*upper+.08*ease(-c)+.11*ease(c)*pad
     return [flex([x,y,z]),normal,accent,0]
   })
 }
 // A tube passes through all three links. Adjacent links share a section
 // at the joint, so bending never opens a seam at a knuckle.
 for(const [i,f] of joints.entries()){
   const thumb=f.name==='thumb',{chain,dirs,radius}=f
   const sections=[
     [0,-.16,.57],[0,.04,.99],[0,.30,1],[0,.78,.872],[0,1,.887],
     [1,.19,.83],[1,.74,.755],[1,1,.755],[2,.29,.708],[2,.64,.632],
     [2,.82,.49],[2,.94,.29],[2,1,.02]
   ]
   let lateral=norm([dirs[0][1],-dirs[0][0],0])
   for(const [idx,[link,t,scale]] of sections.entries()){
     const r=radius*scale*(thumb?(link===0?1.1:.93):1)
     const at=add(chain[link],dirs[link],def.fingers[i].lengths[link]*t)
     const tangent=t===1&&link<2?norm(add(dirs[link],dirs[link+1])):dirs[link]
     lateral=norm(add(lateral,tangent,-dot(lateral,tangent)))
     const normal=cross(lateral,tangent)
     ring(idx===0,(c,s)=>{
       const out=add(lateral.map(v=>v*c),normal,s)
       const pt=add(at,out,r)
       const n=link===2&&t>.65?norm(add(out,tangent,(t-.65)*3)):out
       const accent=(idx<2?.06:0)+(idx===4||idx===7?.17:0)+(thumb?.055:0)+(idx>=9?.045:0)
       return [pt,n,accent,i+1]
     })
   }
 }
 // Short contours on the palm follow the same rotated plane as the finger bases.
 for(const line of [
   [[-11,37.6,3.25],[-6,35.4,5],[-5,35.1,5],[-1.8,34.7,5]],
   [[-6,29.8,5.15],[-1,31.8,5.9],[2.8,34.0,5.9],[8.1,33.4,5]],
   [[8,33,5.7],[2.3,28,6.3],[3.2,22,6.5],[4.2,19,5.6]],
   [[-5,9.6,4.2],[-3.5,10.2,4.55],[-2,10.1,4.55],[.3,9.6,4.2]]
 ])marks.push(line.map(v=>rotate(flex(v))))
 return {points,triangles,colors,parts,marks,pose}
}
// Right hand local coordinates to the unposed portrait frame.
function local(def,wrist,v){
 const t=rad*def.baseAngle
 return [wrist[0]+v[0]*cos(t)+v[1]*sin(t),wrist[1]+v[0]*sin(t)-v[1]*cos(t)]
}
function world(model,m,v){
 const [x,y]=local(model.rightHand,model.joints.wristR,v)
 return [m[0]*x+m[2]*y+m[4],m[1]*x+m[3]*y+m[5]]
}
// Local depth buffer. Draw the nearest surface once, including occlusion between fingers.
function canvas(w,h){
 if(typeof document==='object'){
   const c=document.createElement('canvas');c.width=w;c.height=h;return c
 }
 return require('@napi-rs/canvas').createCanvas(w,h)
}
const buffers=new Map()
const bx=52,by=89
function target(scale){
 if(!buffers.has(scale)){
   const w=104*scale,h=104*scale,c=canvas(w,h),g=c.getContext('2d'),out=g.createImageData(w,h)
   buffers.set(scale,{w,h,c,g,out,pixel:new Uint32Array(out.data.buffer),depth:new Float32Array(w*h),
    tone:new Float32Array(w*h),group:new Uint8Array(w*h)})
 }
 return buffers.get(scale)
}
function raster(data,scale){
 const {w,h,c,g,out,pixel,depth,tone,group}=target(scale)
 const pt=data.points.map(([x,y,z],idx)=>[(x+bx)*scale,(by-y)*scale,z,data.colors[idx]])
 const {triangles,parts}=data
 pixel.fill(0);depth.fill(-1000)
 for(const [ia,ib,ic] of triangles){
   const a=pt[ia],b=pt[ib],f=pt[ic]
   const x=a[0],y=a[1],ux=b[0]-x,uy=b[1]-y,vx=f[0]-x,vy=f[1]-y
   const area=ux*vy-uy*vx
   if(Math.abs(area)<1e-7)continue
   const left=Math.max(0,Math.floor(Math.min(x,b[0],f[0]))),right=Math.min(w,Math.ceil(Math.max(x,b[0],f[0])))
   const top=Math.max(0,Math.floor(Math.min(y,b[1],f[1]))),bottom=Math.min(h,Math.ceil(Math.max(y,b[1],f[1])))
   const du=vy/area,dv=-uy/area
   for(let j=top;j<bottom;j++){
     const y0=j+.5-y,x0=left+.5-x
     let u=du*x0-y0*vx/area,v=dv*x0+y0*ux/area
     for(let i=left;i<right;i++,u+=du,v+=dv){
       if(u<-.000001||v<-.000001||u+v>1.000001)continue
       const idx=j*w+i,z=a[2]+(b[2]-a[2])*u+(f[2]-a[2])*v
       if(z<depth[idx])continue
       depth[idx]=z;group[idx]=parts[ia]
       tone[idx]=a[3]+(b[3]-a[3])*u+(f[3]-a[3])*v
     }
   }
 }
 const edge=Math.max(1,Math.round(.59*scale)),edgeY=w*edge
 for(let i=edgeY;i<w*h-edgeY;i++){
   const z=depth[i]
   if(z< -990)continue
   let shade=tone[i]
   const height=by-Math.floor(i/w)/scale
   const fade=ease((height+5)/8)
   const near=Math.min(depth[i-edge],depth[i+edge],depth[i-edgeY],depth[i+edgeY])
   const silhouette=near< -990
   if(silhouette)shade+=.90
   else{
     const far=Math.max(depth[i-edge],depth[i+edge],depth[i-edgeY],depth[i+edgeY])
     if(z-near>2.3||far-z>2.3)shade+=.28
     if(group[i]&&Math.min(group[i-edge]||9,group[i+edge]||9)<group[i])shade+=.14
   }
   shade=clamp(shade,-.07,1.4)
   const ink=Math.max(0,shade-.69)
   const r=clamp(254-60*shade-66*ink,85,255)
   const g0=clamp(224-91*shade-31*ink,59,244)
   const b0=clamp(201-76*shade-4*ink,60,236)
   pixel[i]=(r|0)|((g0|0)<<8)|((b0|0)<<16)|((255*fade)<<24)
 }
 g.putImageData(out,0,0)
 g.save();g.translate(bx*scale,by*scale);g.scale(scale,-scale)
 g.strokeStyle='rgba(161,76,83,.41)';g.lineCap='round';g.lineWidth=.48
 for(const line of data.marks){
    g.beginPath()
    for(let i=0;i<=16;i++){
      const t=i/16,s=1-t
      const v=line[0].map((_,d)=>line[0][d]*s*s*s+3*line[1][d]*s*s*t+3*line[2][d]*s*t*t+line[3][d]*t*t*t)
      const ix=Math.floor((bx+v[0])*scale),iy=Math.floor((by-v[1])*scale)
      if(depth[iy*w+ix]<-990||group[iy*w+ix]!==0)g.moveTo(v[0],v[1])
      else g.lineTo(v[0],v[1])
    }
    g.stroke()
 }
 g.restore()
 return c
}
function draw(g,model,p,q,quality){
 const def=model.rightHand
 const a=g.getTransform()
 const scale=quality||(Math.hypot(a.a,a.b)>2.1?6:3)
 const image=raster(build(def,p,q.rightHand),scale)
 g.save()
 g.transform(...q.hand)
 g.translate(...model.joints.wristR)
 g.rotate(def.baseAngle*rad)
 g.imageSmoothingEnabled=true;g.imageSmoothingQuality='high'
 g.drawImage(image,-bx,-by,104,104)
 g.restore()
}
const api={solve,build,draw,world,local,raster}
if(typeof module==='object')module.exports=api
else global.QigongHand=api
})(globalThis)
