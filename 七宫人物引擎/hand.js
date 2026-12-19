// A shared three-dimensional hand in wrist coordinates. The opposite hand
// uses the same joint lengths and rolls before reflection, including the thumb.
;(function(global){
'use strict'
const rad=Math.PI/180,sin=Math.sin,cos=Math.cos
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v))
const ease=x=>{const t=clamp(x,0,1);return t*t*(3-2*t)}
const mix=(a,b,t)=>a+(b-a)*t
const lerp3=(a,b,t)=>a.map((v,i)=>mix(v,b[i],t))
const plus=(a,b,t=1)=>a.map((v,i)=>v+t*b[i])
const unit=v=>{const n=Math.hypot(...v)||1;return v.map(d=>d/n)}
const cross=([x,y,z],[a,b,c])=>[y*c-z*b,z*a-x*c,x*b-y*a]
// B has one hand resting on the scarf. The neutral, the supporting index
// and any explicit hand override retain their calibrated contact points.
// Apply secondary finger motion after the arm solve, in hand coordinates.
function articulate(p,side){
 const right=side==='R',suffix=right?'':'L',free=1-(p.bManual||0)
 const wave=right?p.Bwave:0,listen=right?0:p.Bear,chin=right?0:p.Bchin
 const amount=clamp(right?wave+p.Boffer+p.Bbrace:listen+chin+p.Bshow,0,1)
 const yaw=p['palmTurn'+suffix]*rad
 const edge=ease((Math.abs(sin(yaw))-.57)/.41)*ease(amount/.195)
 const reach=right?wave:listen
 const spread=ease((p['fan'+side]+.04)/.83)*reach
 const turn=right?clamp(wave+p.Boffer,0,1):chin
 const profile={edge:edge*free,spread:spread*free,reach:reach*free,
    curl:amount*free}
 // Hold a relaxed arc through pronation. A limit based only on the
 // projected gap would curl the fingers again as soon as they overlap.
 // The three release phases are ordered from middle to little finger.
 for(const [i,name]of ['little','ring','middle'].entries()){
   const key=name+'Bend'+suffix,original=p[key]
   const start=[.028,.012,0][i],end=[.285,.239,.19][i]
   const prepare=ease((turn-start)/(end-start))
   const release=1-ease((turn-[.56,.48,.4][i])/.40)
   const spreadCurl=spread*[.036,-.025,-.014][i]
   const goal=[.355,.321,.262][i]
   const arc=right?prepare*release:edge
   const bend=original+spreadCurl
   const limit=arc*ease((bend-goal+.10)/.20)
   p[key]=mix(original,clamp(mix(bend,goal,limit),0,1),free)
 }
 const thumb='thumbBend'+suffix
 const roll=right?ease(turn/.26)*(1-ease((turn-.4)/.59)):edge
 p[thumb]=mix(p[thumb],clamp(p[thumb]+.11*roll-.046*spread-.068*wave*(1-spread)*(1-edge),0,1),free)
 return profile
}
function solve(def,p,side='R',detail=null){
 const get=k=>p[k+(side==='R'?'':'L')]
 // Foreshortening belongs to the forearm's viewing direction. Apply
 // it to the joint chain and skin together, outside wrist articulation.
 const yaw=get('palmTurn')*rad,pitch=(get('palmPitch')+(detail?.depthPitch||0))*rad,cup=get('cup'),fan=p['fan'+side]
 const cy=cos(yaw),sy=sin(yaw),cp=cos(pitch),sp=sin(pitch)
 function rotate([x,y,z]){
   const v=y*sp+z*cp
   return [x*cy+v*sy,y*cp-z*sp,v*cy-x*sy]
 }
 // A cupped palm wraps the little-finger edge farther than the index.
 function arch(x,y){
   const u=ease((y-3)/21),edge=x/10
   return [x*(1-u*cup*.094),y,u*((.8+cup*3.7)*edge*edge-edge*cup)]
 }
 const joints=def.fingers.map((f,i)=>{
   const thumb=i===4
   const bend=clamp(get(f.id+'Bend')+.045*Math.max(-fan,0),0,1)
   let spread=f.spread*fan*(1-.65*bend)
   if(detail){
     spread+=detail.spread*[-3.4,-1.6,1.2,0,6][i]
     if(thumb)spread+=detail.reach*(21-15*detail.spread)+detail.edge*5
   }
   const [x,y]=f.base,base=arch(x,y)
   if(thumb){
     base[0]-=bend*1.65;base[2]+=1+3*bend
     if(detail){
       base[0]+=.25*detail.reach-.75*detail.edge
       base[1]-=2.1*detail.edge
       base[2]-=1.3*detail.reach
     }
   }
   const chain=[base],dirs=[],laterals=[]
   let angle=0
   for(let j=0;j<3;j++){
     const side=rad*(f.rest[j]+spread+(thumb?-70*bend:i===0?4*bend:i===3?-4*bend:0))
     // The proximal joint leads a relaxed fold. Leave a soft bend at
     // the distal joint when the other fingers gather under the chin.
     const gather=detail&&i<3?detail.curl*ease((bend-.12)/.57):0
     const offset=j===0?8:j===1?-5:-15
     angle+=rad*(f.flex[j]*(.76-.48*Math.max(0,fan))+(f.curl[j]+offset*gather)*bend)
     const dir=[sin(side)*cos(angle),cos(side)*cos(angle),sin(angle)]
     dirs.push(dir)
     // Transport the lateral axis with the finger, even past a 90° curl.
     laterals.push([cos(side),-sin(side),0])
     chain.push(plus(chain[j],dir,f.lengths[j]))
   }
   return {name:f.id,chain,dirs,laterals,world:chain.map(rotate),tip:chain[3]}
 })
 return {joints,rotate,arch,yaw,pitch,cup,side,detail}
}
// Palm and dorsal surfaces come from the two hands of art/original.png.
// The same UVs stay attached to each phalanx through pronation and flexion.
function build(def,p,pose=solve(def,p)){
 const extended=pose.side==='R',wrist=def.wristR
 const points=[],triangles=[],tex=[],parts=[],shade=[],occlusion=[]
 const [ox,oy,w,h]=def.patch,[bx,by,bw]=def.backPatch
 const ca=cos(-140*rad),sa=sin(-140*rad)
 function front(x,y){
   return [(244-ox+(ca*(x-390)-sa*(y-794))*.25)/(w+bw),
           (703-oy+(sa*(x-390)+ca*(y-794))*.25)/h]
 }
 function back(y,t){
   // Stay inside the illustrated skin, clear of the bow shadow at the cuff.
   const k=extended?clamp((y+15)/43,.30,1):clamp((y+5)/33,0,1)
   const edge=(2*t-1)*mix(5,7.6,k)
   return [(w-bx+mix(697,656,k)+edge)/(w+bw),
           (mix(418,369,k)-edge-by)/h]
 }
 function ring(id,rows,steps){
   // Two half-ellipses meet on the same contour. Split UVs at the seam.
   for(const face of [1,-1]){
     for(const [j,row] of rows.entries()){
       const {origin,across,normal,width,depth,paint}=row
       const [l,u,r,v]=paint
       for(let i=0;i<=steps;i++){
         const x=-cos(Math.PI*i/steps),z=sin(Math.PI*i/steps)*face,t=(x+1)*.5
         const local=plus(plus(origin,across,x*width),normal,z*depth)
         let pt=pose.rotate(local)
         if(!id&&extended&&origin[1]<10){
           // A circular section sits just inside the frill. Keep its center
           // in forearm space. Resolve bend and twist toward the palm over
           // several shared rings, without a second image at the joint.
           const y=origin[1],flex=ease((10-y)/18)
           const pitch=pose.pitch*(1-flex)
           const [a,b,c]=local,h=b*sin(pitch)+c*cos(pitch)
           const u=a*cos(pose.yaw)+h*sin(pose.yaw)
           const v=b*cos(pitch)-c*sin(pitch)+1.4*(u/7.45)**2*ease((-y-9)/5)
           const delta=(pose.cuff??(def.baseAngle.R+p.palm-wrist.axis))*rad*flex
           pt=[u*cos(delta)-v*sin(delta),u*sin(delta)+v*cos(delta),h*cos(pose.yaw)-a*sin(pose.yaw)]
         }else if(!id&&origin[1]<10){
           // The heel sits inside the cuff. Limit rotation at that end and
           // carry the twist through the base instead of leaving a hard cut.
           const flex=ease((10-origin[1])/16)
           const yaw=rad*(pose.cuff??-(def.baseAngle.L+p.palmL+1))*flex
           const [px,py]=pt
           pt[0]=px*cos(yaw)-py*sin(yaw)
           pt[1]=px*sin(yaw)+py*cos(yaw)
         }
         const k=points.length
         points.push(pt)
         // Keep the outer edge of the ring finger inside its painted
         // contour. The dark outline is shared with the adjacent finger.
         const f=id===2?(.57+x*.154):id?(.5+x*.278):(.5+x*.366)
         tex.push(face<0&&!id?back(origin[1],t):front(mix(l,r,f),mix(u,v,f)))
         parts.push(id)
         const nz=pose.rotate(across.map((a,n)=>a*x+normal[n]*z))[2]
         // Sleeve light falls off over the final rows of the wrist. Keep the
         // penumbra attached to the cloth even when the hand rolls.
         const end=!id&&extended ? ease((-origin[1]-5)/9) : 0
         const rim=!id&&extended ? ease((-origin[1]-12.5)/2.2) : 0
         occlusion.push(.64*end+.36*rim)
         shade.push(1-.27*(1-Math.abs(nz))**2-(id ? .015 : .03)*(face<0?1:0))
         if(i&&j){
           const a=k-steps-2,b=a+1,c=k-1
           if(face>0)triangles.push([a,b,k],[a,k,c])
           else triangles.push([a,k,b],[a,c,k])
         }
       }
     }
   }
 }
 const rows=extended?[...wrist.rings,...def.palm.slice(1)]:def.palm
 ring(0,rows.map(([y,x,width,depth,...paint])=>({
   origin:pose.arch(x,y),width,depth,paint,across:[1,0,0],normal:[0,0,1]
 })),8)
 def.fingers.forEach((f,i)=>{
   const {dirs,laterals,chain}=pose.joints[i]
   const at=(list,j)=>j===0?list[0]:j===3?list[2]:unit(plus(list[j-1],list[j]))
   const rows=f.rows.map(([key,...original])=>{
     // Keep UVs inside the painted taper. The original cutout includes
     // transparent texels at the tips that must not punch through a curl.
     const last=[5,6,7,6,6][i]
     const paint=key>f.rows[last][0]?f.rows[last].slice(1):original
     const seg=clamp(Math.floor(key),0,2),u=key-seg
     const tangent=list=>unit(lerp3(at(list,seg),at(list,seg+1),clamp(u,0,1)))
     const dir=tangent(dirs),normal=unit(cross(tangent(laterals),dir))
     const across=cross(dir,normal)
     const taper=1-.19*ease(key/2.5)
     const radius=f.radius*taper*Math.sqrt(Math.max(.002,1-clamp((key-2.52)/.48,0,1)**2))
     let origin=lerp3(chain[seg],chain[seg+1],u)
     if(pose.detail&&u>0&&u<1){
       // A Hermite section rounds the skin over each knuckle. The
       // underlying joint positions and phalanx lengths stay exact.
       const a=at(dirs,seg),b=at(dirs,seg+1)
       const h=f.lengths[seg]*u*(1-u)*.78
       origin=origin.map((v,k)=>v+h*((1-u)*(a[k]-dirs[seg][k])-u*(b[k]-dirs[seg][k])))
     }
     if(pose.detail&&i===4&&key<0)origin=pose.arch(6,10)
     return {origin,across,normal,width:radius,depth:radius*.87,paint}
   })
   if(pose.detail&&i===4){
     // Bind the thumb pad inside the thenar eminence. Blend across
     // two rings to avoid an exposed end cap during a turn.
     const start=rows[0],base=rows[1]
     start.origin[2]+=1
     start.width=2.7;start.depth=2.55
     start.across=[1,0,0];start.normal=[0,0,1]
     rows.unshift({...start,origin:pose.arch(3.8,6.5),width:1.9,depth:1.45})
     rows.splice(2,0,{...base,origin:lerp3(start.origin,base.origin,.58),width:3.36,depth:2.95})
   }
   ring(i+1,rows,pose.detail?7:5)
 })
 return {points,triangles,tex,parts,pose,shade,occlusion}
}
function local(def,wrist,[x,y],side='R'){
 const t=rad*def.baseAngle[side]
 if(side==='L')x=-x
 return [wrist[0]+x*cos(t)+y*sin(t),wrist[1]+x*sin(t)-y*cos(t)]
}
function world(model,m,v,side='R'){
 const [x,y]=local(model.hand,model.joints['wrist'+side],v,side)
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
const bx=48,by=59,bottom=24
function target(scale){
 if(!buffers.has(scale)){
   const w=2*bx*scale,h=(by+bottom)*scale,c=canvas(w,h),g=c.getContext('2d'),out=g.createImageData(w,h)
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
 const pt=data.points.map(([x,y,z],idx)=>[(x+bx)*scale,(by-y)*scale,z,data.tex[idx][0]*sw-.5,data.tex[idx][1]*sh-.5,data.shade[idx],data.occlusion[idx]])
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
       const localY=by-(j+.5)/scale
       let fade=data.pose.side==='R'?1:ease((localY+7)/6),rimShade=0
       if(data.pose.rim&&localY<2){
         const [a,b,c,d,e,f]=data.pose.rim
         const localX=(i+.5)/scale-bx
         const tx=a+c*localX+e*localY,ty=b+d*localX+f*localY
         let inside
         if(data.pose.side==='R'){
           const across=tx-105
           inside=41.7+.3375*across+2.05*cos(.34*(across+3))-
             2.2*ease((-across-8)/5)-2.8*ease((across-8)/6)-ty
         }else{
           const along=.648*(tx-149.76)+.762*(ty-198.72)
           const across=.762*(tx-149.76)-.648*(ty-198.72)
           inside=along+5.6-1.65*cos(.33*across)-.013*across*across
         }
         if(inside<-.5)continue
         fade=ease(inside+.5)
         rimShade=.68*ease(1-inside/4.5)
       }
       const lit=a[5]+(b[5]-a[5])*u+(f[5]-a[5])*v
       if(alpha<128&&depth[idx]>-990)continue
       depth[idx]=z
       const shadow=Math.min(1,rimShade+a[6]+(b[6]-a[6])*u+(f[6]-a[6])*v)
       const rr=red*lit*(1-.16*shadow),gg=green*lit*(1-.292*shadow),bb=blue*lit*(1-.24*shadow)
       pixel[idx]=(rr|0)|((gg|0)<<8)|((bb|0)<<16)|((alpha*fade+.5)<<24)
     }
   }
 }
 g.putImageData(out,0,0)
 return c
}
function draw(g,model,p,q,texture,quality,only){
 const def=model.hand
 const a=g.getTransform()
 const scale=quality||(Math.hypot(a.a,a.b)>2.1?5:3)
 for(const [side,transform,pose] of [['R',q.hand,q.rightHand],['L',q.handL,q.leftHand]]){
   if(only&&side!==only)continue
   const samples=raster(build(def,q.pose,pose),scale,texture)
   if(!resolveTargets.has(scale))resolveTargets.set(scale,canvas(samples.width,samples.height))
   const image=resolveTargets.get(scale),filter=image.getContext('2d')
   filter.clearRect(0,0,image.width,image.height)
   filter.filter='blur('+(scale*(model.scarfB?.13:.39))+'px)'
   filter.drawImage(samples,0,0)
   g.save()
   g.transform(...transform)
   g.translate(...model.joints['wrist'+side])
   g.rotate(def.baseAngle[side]*rad)
   if(side==='L')g.scale(-1,1)
   g.imageSmoothingEnabled=true;g.imageSmoothingQuality='high'
   g.drawImage(image,-bx,-by,2*bx,by+bottom)
   g.restore()
 }
}
const api={solve,articulate,build,draw,world,local,raster,bounds:{bx,by,bottom}}
if(typeof module==='object')module.exports=api
else global.QigongHand=api
})(globalThis)
