// UV-space boundaries trace existing curls on Daily-v4.1. Order is back
// to front. Coordinates are in the same 480 x 720 space as the hand rig.
// A lock keeps its own pivot, bend, curl, mass response and rest direction.
;(function(global){
'use strict'
const parts=[
 {id:'loopL',label:'左 · 后侧环卷',box:[300,142,106,76],root:[310,158],bend:[348,184],end:[389,174],
  freq:11.6,damping:.55,phase:-1.46,arc:-1,
  path:'M304 165 L322 161 Q338 177 345 159 L374 154 L388 151 L403 167 L403 207 L377 216 L369 208 L379 196 L372 188 L351 188 L304 193Z'},
 {id:'coilR',label:'右 · 下卷',box:[96,124,80,98],root:[151,145],bend:[115,175],end:[125,202],
  freq:10.8,damping:.56,phase:1.24,arc:-1,
  path:'M118 164 Q134 149 156 152 Q178 156 153 169 L145 186 L165 191 L161 204 L143 214 L114 212 L104 194 Q100 177 118 164Z'},
 {id:'coilL',label:'左 · 下卷',box:[292,122,104,130],root:[324,135],bend:[320,178],end:[364,204],
  freq:9.2,damping:.53,phase:1.98,arc:1,
  path:'M325 132 Q352 130 339 144 C321 159 318 174 356 181 Q386 193 391 215 L391 248 L334 248 L334 209 Q343 194 320 197 L299 188 Q293 167 314 148Z'},
 {id:'arcR',label:'右 · 前侧长卷',box:[76,64,112,172],root:[178,76],bend:[139,129],end:[103,167],
  freq:12.9,damping:.57,phase:-.55,arc:1,
  path:'M173 73 Q182 80 176 93 C149 105 148 135 157 149 Q152 163 127 164 Q108 165 102 181 C92 203 112 206 117 202 L116 230 L79 231 L78 177 Q88 160 119 145 Q139 139 140 110 Q142 86 173 73Z'},
 {id:'arcL',label:'左 · 前侧长卷',box:[296,58,94,114],root:[305,70],bend:[342,105],end:[366,129],
  freq:14.1,damping:.56,phase:.04,arc:-1,
  path:'M304 72 C333 78 337 103 364 115 Q388 131 386 154 L376 158 Q363 163 342 164 L340 151 Q368 146 345 128 C320 119 319 96 304 80Z'},
 {id:'rollR',label:'右 · 内侧回卷',box:[134,70,58,122],root:[175,84],bend:[157,128],end:[176,158],
  freq:15.8,damping:.49,phase:2.67,arc:-1,
  path:'M178 82 L184 91 Q156 126 175 142 C207 171 169 197 146 184 L145 169 Q181 172 158 151 C131 134 156 99 178 82Z'},
 {id:'rollL',label:'左 · 内侧回卷',box:[282,60,70,104],root:[308,75],bend:[332,110],end:[321,136],
  freq:14.6,damping:.53,phase:3.18,arc:1,
  path:'M307 73 C332 77 355 126 330 141 Q321 150 303 146 Q295 148 289 152 L287 143 Q318 132 313 109 Q310 88 307 73Z'},
 {id:'cheekR',label:'右 · 鬓边卷',box:[164,80,48,92],root:[195,93],bend:[186,127],end:[193,147],
  freq:19.1,damping:.61,phase:.26,arc:1,
  path:'M191 88 Q205 88 199 116 C194 132 210 151 192 163 L186 157 C188 140 160 132 180 108Z'},
 {id:'cheekL',label:'左 · 鬓边卷',box:[272,70,58,90],root:[297,82],bend:[307,114],end:[294,141],
  freq:18.4,damping:.59,phase:-.43,arc:-1,
  path:'M299 76 Q330 105 311 127 Q301 136 288 143 L285 140 Q300 130 294 112 Q287 89 299 76Z'}
]
const byId=Object.fromEntries(parts.map(p=>[p.id,p]))
const smooth=(x,a,b)=>{const u=Math.min(1,Math.max(0,(x-a)/(b-a)));return u*u*(3-2*u)}
const sideOf=p=>p.id.endsWith('R')?0:1
// Damped angular followers, one chain per lock. Integrate on the fixed
// animation clock so that seeking, interrupted gestures and export agree.
function simulator(hz,seed,offset){
 const state=parts.map((_,i)=>{
   if(!seed)return {position:[0,0,0],velocity:[0,0,0]}
   const k=offset+i*3
   const position=seed.origin.locks.slice(k,k+3)
   const velocity=position.map((x,j)=>(x-seed.prev.locks[k+j])/seed.dt)
   return {position,velocity}
 })
 return (pose,roots)=>{
   const angles=[]
   parts.forEach((part,i)=>{
     const {position:x,velocity:v}=state[i]
     const [ax,ay]=roots[sideOf(part)]
     const sign=sideOf(part)?1:-1
     const gravity=-pose.tilt-.26*pose.turn
     for(let j=0;j<3;j++){
       const w=part.freq*(1.33-j*.22)
       const drive=j===0?gravity*.75:j===1?.6*(x[0]-gravity):.67*(x[1]-.22*x[0])
       // Moment of the inertial force in the local tangent of this curl.
       const a=j===2?part.bend:part.root,b=j===0?part.bend:part.end
       const dx=b[0]-a[0],dy=b[1]-a[1]
       const torque=(dy*ax-dx*ay)/Math.hypot(dx,dy)
       v[j]+=((drive-x[j])*w*w-2*part.damping*w*v[j]*(seed?1.13:1)+torque*(.9+.09*j))/hz
       x[j]+=v[j]/hz
       angles.push(x[j])
     }
   })
   return angles
 }
}
function solve(q,p,about){
 const wind=p.wind??0,t=p.air||0,breeze=p.breeze??wind
 parts.forEach((part,i)=>{
   const {id,phase,arc,root,bend,end}=part
   const cheek=id.startsWith('cheek'),lower=id.startsWith('coil')
   const strength=cheek?.86:lower?1.06:1.12
   const gust= (t*(1.49+part.freq*.038)+phase)
   const limit=(a,k)=>k*Math.tanh(a/k)
   const angle=(j,amplitude,max)=>{
     const a=gust-.72*j
     const air=.63*Math.sin(a)+.27*Math.sin(1.6*a+.39*arc)+.22*Math.sin(.89*t-j)
     const input=p.locks?.[16+3*i+j]||0
     return strength*limit(Math.min(1,wind)*input+amplitude*breeze*air,max)
   }
   const wave=angle(0,lower?8.2:8.4,12)
   const flex=angle(1,7.1,10.5)
   const roll=angle(2,12,17)
   q[id+'A']=about(q.head,root,wave)
   q[id+'B']=about(q[id+'A'],bend,flex)
   q[id+'C']=about(q[id+'B'],end,roll)
 })
}
// Map the two bends onto the flow of the painted lock. Each local frame
// is a rotation, so the interior can slide across the neighbouring layer.
const crossings={
  arcR:[[96,161,57]],
  coilR:[[130,157,37]],
  arcL:[[355,109,35]],
  loopL:[[380,203,63]],
  coilL:[[380,203,67]],
  rollL:[[318,142,27]]
}
function weights(id,x,y,base){
 const part=byId[id],{root,bend,end}=part
 const axial=(a,b)=>{
   const dx=b[0]-a[0],dy=b[1]-a[1]
   return ((x-b[0])*dx+(y-b[1])*dy)/Math.hypot(dx,dy)
 }
 const f=smooth(axial(root,bend),-23,21)
 const g=smooth(axial(bend,end),-16,19)
 const free=smooth(Math.hypot(x-root[0],y-root[1]),3,29)
 // Where two painted curls meet, they share the same support. Release
 // the front lock progressively on both sides of the crossing.
 let shared=1
 for(const [a,b,r]of crossings[id]||[]){
   const d=Math.hypot(x-a,y-b)
   shared*=.29+.71*smooth(d,2,r)
 }
 if(id==='arcL')shared*=1-.63*smooth(y,109,157)
 if(id==='arcR'||id==='coilR')shared*=1-.24*smooth(y,118,156)*(1-smooth(y,166,198))
 if(id==='arcL'||id==='loopL')shared*=.09+.91*smooth(Math.hypot(x-363,y-159),11,60)
 const amount=(id.startsWith('coil')?.50:.58)*free*shared
 const w={}
 for(const [name,value] of Object.entries(base))w[name]=value*(1-amount)
 w[id+'A']=amount*(1-f)
 w[id+'B']=amount*f*(1-g)
 w[id+'C']=amount*f*g
 return w
}
// Split the existing paint at UV boundaries once, before animation. Allow
// underlap only along opaque shared borders. A free edge must move exactly
// once, even when a curled end folds back close to its own root.
// The silhouette is painted in one plane. A cut across an existing
// overlap must not leave a second detached fragment of the same tip.
// Keep the connected paint and a sub-pixel antialiased fringe.
function connected(data,width,height){
 const marks=new Uint8Array(width*height),list=new Int32Array(marks.length)
 let largest=0,seed=0
 function flood(start,mode){
   let size=1;list[0]=start;marks[start]=mode
   for(let i=0;i<size;i++){
     const j=list[i]
     for(let a=j-width;a<=j+width;a+=width)for(let k=a-1;k<=a+1;k++){
       if(marks[k]!==mode-1||data[k*4+3]<94||Math.abs(k%width-j%width)>1)continue
       marks[k]=mode;list[size++]=k
     }
   }
   return size
 }
 for(let i=0;i<marks.length;i++){
   if(marks[i]||data[4*i+3]<94)continue
   const count=flood(i,1)
   if(count>largest){largest=count;seed=i}
 }
 if(!largest)throw Error('Empty curl mask')
 flood(seed,2)
 for(let i=0;i<marks.length;i++){
   if(marks[i]===2||!data[i*4+3])continue
   let keep=false
   for(let k=i-2*width;k<=i+2*width&&!keep;k+=width)for(let j=k-2;j<=k+2;j++)if(marks[j]===2){keep=true;break}
   if(!keep)data[i*4+3]=0
 }
}
function separate(model,images,canvas){
 const head=images.head,[ox,oy,w,h]=model.layers.head.box
 const sx=head.width/w,sy=head.height/h
 const target={...images},layers={...model.layers},order=model.layersOrder.slice()
 const at=order.findIndex(([name])=>name==='head')
 order.splice(at+1,0,...parts.map(p=>[p.id,'head',p.label]))
 const back=canvas(head.width,head.height),bg=back.getContext('2d')
 bg.drawImage(head,0,0)
 const base=bg.getImageData(0,0,head.width,head.height)
 const Path=typeof document==='object'?Path2D:require('@napi-rs/canvas').Path2D
 for(const part of [...parts].reverse()){
   const {id,box,path}=part,[x,y,width,height]=box
   const left=Math.round((x-ox)*sx),top=Math.round((y-oy)*sy)
   const W=Math.round(width*sx),H=Math.round(height*sy)
   const surface=canvas(W,H),g=surface.getContext('2d')
   g.setTransform(sx,0,0,sy,-x*sx,-y*sy)
   g.fill(new Path(path))
   const pixels=g.getImageData(0,0,W,H),rgba=pixels.data
   const idx=i=>4*((top+Math.floor(i/W))*head.width+left+i%W)
   const depth=new Float32Array(W*H)
   depth.fill(1e4)
   const ink=new Uint8Array(W*H)
   for(let i=0;i<ink.length;i++){
     if(base.data[idx(i)+3]>5){
       ink[i]=1
       if(rgba[4*i+3]<128)depth[i]=0
     }
   }
   // Distance is propagated through paint, never across an empty loop.
   for(let dir of [1,-1]){
     for(let i=dir===1?0:ink.length-1;i>=0&&i<ink.length;i+=dir){
       if(!ink[i])continue
       for(const d of [dir,dir*W,dir*W+1,dir*W-1]){
         if(!ink[i-d]||Math.abs(i%W-(i-d)%W)>1)continue
         depth[i]=Math.min(depth[i],depth[i-d]+(Math.abs(d)===1||Math.abs(d)===W?1:1.414))
       }
     }
   }
   for(let i=0;i<depth.length;i++){
     const j=idx(i),k=i*4,dist=depth[i]/sx
     const a=base.data[j+3]
     rgba[k]=base.data[j];rgba[k+1]=base.data[j+1];rgba[k+2]=base.data[j+2]
     rgba[k+3]=ink[i]?a*smooth(dist,0,2.2):0
     if(ink[i]){
       // Thick interior curls can overlap by almost a brush width.
       // Preserve extra underpaint there without copying the outer tips.
       const u=x+i%W/sx,v=y+Math.floor(i/W)/sy
       const dense=(1-smooth(v,146,170))*smooth(v,68,95)*
         Math.max(smooth(u,114,138)*(1-smooth(u,174,196)),smooth(u,285,307)*(1-smooth(u,333,360)))
       base.data[j+3]=a*(1-smooth(dist,4.5+6*dense,9+5*dense))
     }
   }
   connected(rgba,W,H)
   g.resetTransform();g.putImageData(pixels,0,0)
   layers[id]={box}
   target[id]=surface
 }
 connected(base.data,head.width,head.height)
 bg.putImageData(base,0,0);target.head=back
 return {model:{...model,layers,layersOrder:order},images:target}
}
const cache=new WeakMap()
function bundle(model,images,canvas){
 if(!cache.has(images))cache.set(images,separate(model,images,canvas))
 return cache.get(images)
}
const api={parts,has:key=>Object.hasOwn(byId,key),weights,simulator,solve,bundle}
if(typeof module==='object')module.exports=api
else global.QigongBunches=api
})(globalThis)
