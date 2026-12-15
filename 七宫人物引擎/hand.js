// Painted articulated hand. The original brushwork is sampled in the supplied
// artwork's native coordinates. No synthetic skin shader or palm-line overlay.
;(function(global){
'use strict'
const rad=Math.PI/180,sin=Math.sin,cos=Math.cos
const clamp=(v,a,b)=>Math.max(a,Math.min(v,b))
const ease=x=>{const t=clamp(x,0,1);return t*t*(3-2*t)}
const mix=(a,b,t)=>a+(b-a)*t
const rest=(def,x,y)=>[(x-def.origin[0])*def.scale,(def.origin[1]-y)*def.scale,0]
const lerp3=(a,b,t)=>a.map((v,i)=>mix(v,b[i],t))
const plus=(a,b,t=1)=>a.map((v,i)=>v+t*b[i])
const unit=v=>{const n=Math.hypot(...v)||1;return v.map(d=>d/n)}
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
function uv(def,x,y){
 const [u,v,w,h]=def.patch,c=cos(-140*rad),s=sin(-140*rad)
 return [(244-u+(c*(x-390)-s*(y-794))*.25)/w,
         (703-v+(s*(x-390)+c*(y-794))*.25)/h]
}
function solve(def,p){
 const yaw=p.palmTurn*rad,pitch=p.palmPitch*rad,cup=p.cup
 const fan=p.fanR
 const cy=cos(yaw),sy=sin(yaw),cp=cos(pitch),sp=sin(pitch)
 function rotate([x,y,z]){
   const v=y*sp+z*cp
   return [x*cy+v*sy,y*cp-z*sp,v*cy-x*sy]
 }
 function flex([x,y,z]){
   const w=ease((y-6)/32),side=clamp((-x+1)/12,0,1)
   return [x+w*cup*side*1.5,y,z+w*(.4+cup*(3.7*side*side+.78*x*x/150))]
 }
 function root(v){
   const held=ease((v[1]+2)/17)
   return lerp3(v,rotate(flex(v)),held)
 }
 const joints=def.fingers.map((f,i)=>{
   const thumb=i===4,bind=f.axis.map(([x,y])=>rest(def,x,y))
   const bend=p[f.id+'Bend'],curl=clamp(bend+.08*Math.max(-fan,0),0,.82)
   const spread=f.spread*(fan<0?fan*.32:fan)*(1-.39*curl)
   const chain=[flex(bind[0])],dirs=[],restDirs=[]
   let angle=0
   for(let j=0;j<3;j++){
     const d=unit(plus(bind[j+1],bind[j],-1))
     restDirs.push(d)
     // Repose the illustrated resting fingers for a living hand. Joint
     // lengths stay equal to the distances measured in the artwork.
     const flex=f.flex[j]*(1-.66*Math.max(0,fan))
     const side=rad*(f.rest[j]+spread+curl*(thumb?-10:(i===0?6:i===3?-4:1))*j/2)
     angle+=rad*(flex+f.curl[j]*curl)
     const dir=[sin(side)*cos(angle),cos(side)*cos(angle),sin(angle)]
     dirs.push(dir)
     chain.push(plus(chain[j],dir,f.lengths[j]))
   }
   return {name:f.id,bind,restDirs,chain,dirs,world:chain.map(rotate),tip:chain[3]}
 })
 return {joints,root,rotate,yaw,pitch,cup}
}
function build(def,p,pose=solve(def,p)){
 const points=[],triangles=[],tex=[],parts=[]
 const steps=8
 function band(rows,id){
   const finger=id?pose.joints[id-1]:null
   for(let j=0;j<rows.length;j++){
     const [key,lx,ly,rx,ry]=id?rows[j]:[0,...rows[j]]
     for(let i=0;i<=steps;i++){
       const t=i/steps,x=mix(lx,rx,t),y=mix(ly,ry,t)
       const v=rest(def,x,y)
       let pos=pose.root(v)
       if(finger){
         const seg=clamp(Math.floor(key),0,2),a=key-seg
         const b0=lerp3(finger.bind[seg],finger.bind[seg+1],a)
         const b1=lerp3(finger.chain[seg],finger.chain[seg+1],a)
         const orient=(list,k)=>k===0?list[0]:k===3?list[2]:unit(plus(list[k-1],list[k]))
         const tangent=list=>unit(lerp3(orient(list,seg),orient(list,seg+1),clamp(a,0,1)))
         const before=tangent(finger.restDirs),after=tangent(finger.dirs)
         const lateral=d=>unit([d[1],-d[0],0])
         const offset=plus(v,b0,-1)
         const along=dot(offset,before),across=dot(offset,lateral(before))
         const ratio=id===2?1+ease(key/2)*.23:id===1?1.025:1
         const live=plus(plus(b1,after,along),lateral(after),across*ratio)
         const w=ease((key+.13)/.73)
         live[2]+=w*(.58*(1-(2*t-1)**2)+id*.055)
         pos=lerp3(pos,pose.rotate(live),w)
       }
       const k=points.length
       points.push(pos);tex.push(uv(def,x,y));parts.push(id)
       if(i&&j)triangles.push([k-steps-2,k-steps-1,k],[k-steps-2,k,k-1])
     }
   }
 }
 band(def.palm,0)
 def.fingers.forEach((f,i)=>band(f.rows,i+1))
 return {points,triangles,tex,parts,pose}
}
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
const buffers=new Map(),resolveTargets=new Map()
const bx=52,by=89
function target(scale){
 if(!buffers.has(scale)){
   const w=104*scale,h=104*scale,c=canvas(w,h),g=c.getContext('2d'),out=g.createImageData(w,h)
   buffers.set(scale,{w,h,c,g,out,pixel:new Uint32Array(out.data.buffer),depth:new Float32Array(w*h)})
 }
 return buffers.get(scale)
}
const painted=new WeakMap()
function original(image){
 if(!painted.has(image)){
   const w=image.width,h=image.height,g=canvas(w,h).getContext('2d')
   g.drawImage(image,0,0)
   painted.set(image,{w,h,pixels:new Uint32Array(g.getImageData(0,0,w,h).data.buffer)})
 }
 return painted.get(image)
}
function raster(data,scale,image){
 const {w,h,c,g,out,pixel,depth}=target(scale)
 const {w:sw,h:sh,pixels:src}=original(image)
 const pt=data.points.map(([x,y,z],idx)=>[(x+bx)*scale,(by-y)*scale,z,data.tex[idx][0]*sw-.5,data.tex[idx][1]*sh-.5])
 const {triangles}=data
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
       const rx=a[3]+(b[3]-a[3])*u+(f[3]-a[3])*v,ry=a[4]+(b[4]-a[4])*u+(f[4]-a[4])*v
       const x0=Math.floor(rx),y0=Math.floor(ry),fx=rx-x0,fy=ry-y0
       if(x0<0||x0>=sw-1||y0<0||y0>=sh-1)continue
       const o=y0*sw+x0,A=src[o],B=src[o+1],C=src[o+sw],D=src[o+sw+1]
       const s=(1-fx)*(1-fy)*(A>>>24),t=fx*(1-fy)*(B>>>24),l=(1-fx)*fy*(C>>>24),r=fx*fy*(D>>>24)
       const alpha=s+t+l+r
       if(alpha<1)continue
       const red=((A&255)*s+(B&255)*t+(C&255)*l+(D&255)*r)/alpha+.5
       const green=(((A>>8)&255)*s+((B>>8)&255)*t+((C>>8)&255)*l+((D>>8)&255)*r)/alpha+.5
       const blue=(((A>>16)&255)*s+((B>>16)&255)*t+((C>>16)&255)*l+((D>>16)&255)*r)/alpha+.5
       const fade=ease((by-(j+.5)/scale+5)/7)
       if(alpha<128&&depth[idx]>-990)continue
       depth[idx]=z
       pixel[idx]=(red|0)|((green|0)<<8)|((blue|0)<<16)|((alpha*fade+.5)<<24)
     }
   }
 }
 g.putImageData(out,0,0)
 return c
}
function draw(g,model,p,q,texture,quality){
 const def=model.rightHand
 const a=g.getTransform()
 const scale=quality||(Math.hypot(a.a,a.b)>2.1?6:3)
 const samples=raster(build(def,p,q.rightHand),scale,texture)
 // Match the sampling footprint of the adjacent illustrated sleeve. Do this
 // at playback resolution, never on the archived art or the UV texture.
 if(!resolveTargets.has(scale))resolveTargets.set(scale,canvas(samples.width,samples.height))
 const image=resolveTargets.get(scale),filter=image.getContext('2d')
 filter.clearRect(0,0,image.width,image.height)
 filter.filter='blur('+(scale*.43)+'px)'
 filter.drawImage(samples,0,0)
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
