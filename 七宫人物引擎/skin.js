// Bind the portrait-space artwork to a weighted triangle mesh. Faces, shoes,
// cuffs and individual finger links have rigid zones. The same bind data is
// exported for Blender's Armature modifier. No cross-fading between poses.
;(function(global){
'use strict'
const faceRig=typeof module==='object'?require('./facial.js'):global.QigongFacial
const smooth=(x,a,b)=>{
 const u=Math.max(0,Math.min(1,(x-a)/(b-a)))
 return u*u*(3-2*u)
}
const speech=typeof module==='object'?require('./speech.js'):global.QigongSpeech
const portrait=typeof module==='object'?require('./portrait.js'):global.QigongPortrait
const faceTurn=typeof module==='object'?require('./face-turn.js'):global.QigongFaceTurn
const facial=k=>portrait.bunches.has(k)||k==='head'||k==='blink'||k.startsWith('mouth')
const lit=k=>facial(k)||k==='neckB'
const blouse=k=>k==='underR'||k==='underL'||k==='sleeveR'||k==='sleeveL'
const has=k=>k==='capeLining'||k==='neckB'||blouse(k)||facial(k)||['tailB','legR','legL','coat','bodice','upperR','foreR','foreL','upperL','capeL'].includes(k)
function weights(k,x,y,joints,splitTails=false){
 if(k==='upperL'){
   const into=smooth(y,224,265)
   const fold=smooth(y,226,251)*(1-smooth(y,253,273))
   return {shoulderCapL:(1-into)*(1-fold),sleeveEdgeL:into*(1-fold),sleeveBendL:fold}
 }
 if(k==='capeL'){
   const free=smooth(y,192,251)*smooth(x,289,332)
   return {collarL:1-free,capeLiftL:free}
 }
 if(k==='upperR'){
   // Project the sleeve onto its own arm axis. At a flexed elbow the
   // outside fabric stretches around the cap and the inner fabric gathers.
   const [sx,sy]=joints.shoulderR,[ex,ey]=joints.elbowR
   const len=Math.hypot(ex-sx,ey-sy),a=(ex-sx)/len,b=(ey-sy)/len
   const along=(x-sx)*a+(y-sy)*b,across=-(x-ex)*b+(y-ey)*a
   const end=smooth(along,6,len-3)
   const outer=end*smooth(-across,-1,25),inner=end*smooth(across,1,24)
   const tip=(1-outer-inner)*smooth(along,len+1,len+24)
   const cap=1-smooth(along,-1,10)
   return {upper:1-outer-inner-tip-cap,elbowOuterR:outer,elbowInnerR:inner,elbowTipR:tip,shoulderCapR:cap}
 }
 if(k==='foreR'||k==='foreL'){
   const side=k.at(-1),suffix=side==='R'?'':'L'
   const [a,b]=joints['elbow'+side],[u,v]=joints['wrist'+side]
   const t=((x-a)*(u-a)+(y-b)*(v-b))/((u-a)**2+(v-b)**2)
   // Leave the frill and elbow round, absorb the extension in the sleeve.
   const w=smooth(t,-.12,.72)
   return {['fore'+suffix]:1-w,[side==='R'?'rimR':'cuffL']:w}
 }
 if(k==='legR'||k==='legL'){
   const side=k.at(-1)
   const hip=1-smooth(y,385,466),shin=smooth(y,451,492),shoe=smooth(y,578,628)
   return {pelvis:hip,['knee'+side]:(1-hip)*(1-shin),['shin'+side]:(1-hip)*shin-shoe,['shoe'+side]:shoe}
 }
 if(facial(k))return portrait.weights(k,x,y)
 // Below the hem the long tail curves back towards the knees. Follow its
 // painted contour so the curl stays attached to the rest of the scarf.
 const curve=smooth(y,370,451)
 // Beyond the stockings the curl is the only painted surface. Give the
 // inward swing room to contract across the unpainted space too.
 const tail=smooth(y,427,527)
 // Only A has ribbon tips painted into the coat. B has its own tailB
 // mesh, so neither the cape nor the bodice should inherit those tips.
 const back=splitTails?0:smooth(x,338-61*curve-116*tail,382-70*curve-9*tail)*smooth(y,294,366)
 const front=splitTails?0:(1-smooth(x,85,158))*(1-smooth(y,299,329))*smooth(y,180,238)
 const cloth=(1-back-front)
 const lower=smooth(y,261,361)
 const skirt=smooth(y,321,397)*(1-smooth(y,397,436))*smooth(Math.abs(x-246),28,112)
 // Fade collar leverage beyond B's outer cape edges. Applying the
 // shoulder rotation across empty atlas padding can fold it into the hem.
 const edge=splitTails?1-smooth(Math.abs(x-240),125,193):1
 const shoulder=smooth(y,162,225)*(1-smooth(y,245,296))*edge
 const r=(1-smooth(x,157,230))*shoulder*.86,l=smooth(x,280,351)*shoulder*.86
 const shortFold=front*(1-smooth(x,108,154)),shortTip=shortFold*smooth(y,228,282)
 const longFold=back*smooth(y,305,360),longTip=longFold*smooth(y,373,446)
 const hem=cloth*lower*skirt,pleat=hem*smooth(Math.abs(x-246),36,83)
 // Local compliance along the sloping edge of the skirt. The two duplicate
 // transforms equal their parent when the sleeve isn't touching the edge.
 const tuck=(1-smooth(x,175,222))*smooth(x,120,156)*smooth(y,284,318)*(1-smooth(y,347,394))
 const chest=cloth*(1-lower)*(1-r-l),hip=cloth*lower*(1-skirt)
 const waist=chest*(1-tuck)*smooth(y,225,289)
 return {torso:chest*(1-tuck)-waist,waist,tuckTorso:chest*tuck,collarR:cloth*(1-lower)*r,
   collarL:cloth*(1-lower)*l,pelvis:hip*(1-tuck),tuckPelvis:hip*tuck,skirt:hem-pleat,
   pleatR:x<246?pleat:0,pleatL:x<246?0:pleat,
   frontRibbon:front-shortFold,shortFold:shortFold-shortTip,shortTip,
   backRibbon:back-longFold,longFold:longFold-longTip,longTip}
}
// Rig B uses a continuous hair mesh with overlapping lock influences.
// The atlas has different curls, so the legacy cutout masks are not reused.
function scarfWeights(k,x,y,joints){
 if(k==='neckB'){
   // Taper from the skull to the scarf. The far end of the jaw sweeps
   // a longer arc and needs more room to bend without folding over.
   const drop=Math.max(0,248-x)
   const base=smooth(y,150-.5*drop,168-.18*drop)
   return {neckB:1-base,torso:base}
 }
 if(blouse(k))return {[k]:1}
 if(k==='head'){
   const result=portrait.weights(k,x,y)
   if(x>183&&x<302)return result
   const side=x<240?'R':'L'
   // Combine neighbouring bends across the parting instead of cutting
   // separate strips out of the new drawing at the old UV seams.
   const s=smooth(Math.abs(x-240),63,146)
   const u=smooth(y,95,177),v=smooth(y,137,236)
   const add=(name,f)=>{
     const w=portrait.bunches.weights(name,x,y,result)
     for(const key of new Set([...Object.keys(result),...Object.keys(w)])){
       result[key]=(1-f)*(result[key]||0)+f*(w[key]||0)
     }
   }
   add('roll'+side,(1-s)*s*.7)
   add('arc'+side,s*(1-.65*v)*.66)
   add('coil'+side,u*s*.62)
   if(side==='L')add('loopL',v*s*.53)
   return result
 }
 if(k==='tailB'){
   const other=x<226
   const intensity=other?smooth(y,196,270):smooth(y,219,352)
   const tip=other?smooth(y,240,335):smooth(y,306,498)
   return {torso:1-intensity,[other?'shortFold':'longFold']:intensity*(1-tip),[other?'shortTip':'longTip']:intensity*tip}
 }
 if(k==='legR'||k==='legL'){
   const side=k.at(-1)
   const knee=joints['knee'+side][1],ankle=joints['ankle'+side][1]
   const hip=1-smooth(y,396,knee),shin=smooth(y,knee-18,knee+18),shoe=smooth(y,ankle-27,ankle+17)
   return {pelvis:hip,['knee'+side]:(1-hip)*(1-shin),['shin'+side]:(1-hip)*shin-shoe,['shoe'+side]:shoe}
 }
 return weights(k,x,y,joints,k==='coat'||k==='bodice')
}
const meshes=new WeakMap()
function mesh(model,k){
 if(k==='capeLining')return mesh(model,'coat')
 let cache=meshes.get(model)
 if(!cache){cache={};meshes.set(model,cache)}
 if(cache[k])return cache[k]
 const [x,y,w,h]=model.layers[k].box
 // A dense centre band follows the eyes and mouth without subdividing
 // every curl at eyelash resolution.
 const cell=k==='neckB'?3:blouse(k)?5:k.startsWith('leg')?9:k==='foreL'||k==='upperL'||k==='capeL'?4:k==='foreR'||k==='upperR'?6:15
 function grid(a,d,lo,hi){
   if(portrait.bunches.has(k)){
     const steps=Math.ceil(d/4)
     return Array.from({length:steps+1},(_,i)=>a+d*i/steps)
   }
   const count=Math.ceil(d/cell)
   if(!facial(k))return Array.from({length:count+1},(_,i)=>a+d*i/count)
   const axis=[a]
   for(let z=a;z<a+d;){
     z=Math.min(a+d,z<lo?Math.min(z+7,lo):z<hi?z+2:z+7)
     axis.push(z)
   }
   return axis
 }
 const xs=grid(x,w,204,278),ys=grid(y,h,86,148)
 const nx=xs.length-1,ny=ys.length-1,verts=[],tri=[]
 for(let j=0;j<=ny;j++)for(let i=0;i<=nx;i++){
   const u=xs[i],v=ys[j]
   const influences=Object.entries((model.scarfB?scarfWeights:weights)(k,u,v,model.joints)).filter(([,w])=>w>1e-9)
   verts.push([u,v,influences,model.scarfB&&(k==='coat'||k==='bodice'||k==='tailB'||blouse(k))?k:null])
   if(model.scarfB&&facial(k))verts.at(-1)[6]=faceTurn.bind(u,v)
   if(k==='neckB'&&model.scarfB)verts.at(-1)[6]=faceTurn.underJaw(model.scarfB,u,v)
   // Use the calibrated neutral position of each painted thigh point.
   // Keep the hem and the knee crease smoothly bound to their neighbours.
   if(model.scarfB?.stance?.footPlant&&(k==='legR'||k==='legL')){
     const s=k.at(-1),rest=model.scarfB.stance,j=model.joints
     const knee=j['knee'+s][1],hip=j['hip'+s][1]
     const w=smooth(v,hip+5,hip+35)*(1-smooth(v,knee-38,knee-18))
     if(w>0)verts.at(-1)[5]=[s,w,u+rest.hip+(rest.knees-rest.hip)*smooth(v,396,knee)]
   }
   if(i&&j){
     const d=verts.length-1,c=d-1,b=d-nx-1,a=b-1
     tri.push([a,b,d],[a,d,c])
   }
 }
 cache[k]={verts,tri}
 return cache[k]
}
function bind([x,y,influences,part,patch,thigh,relief],q){
 let u=0,v=0
 for(const [key,weight] of influences){
   const a=q[key]
   u+=weight*(a[0]*x+a[2]*y+a[4]);v+=weight*(a[1]*x+a[3]*y+a[5])
 }
 if(relief&&q.faceTurn){
   const [dx,dy]=faceTurn.shift(relief,q.faceTurn),m=q.head
   u+=m[0]*dx+m[2]*dy;v+=m[1]*dx+m[3]*dy
 }
 if(thigh&&q.legs?.[thigh[0]]?.thigh){
   const [s,w,tx]=thigh,m=q.legs[s].thigh
   u+=w*(m[0]*tx+m[2]*y+m[4]-u)
   v+=w*(m[1]*tx+m[3]*y+m[5]-v)
 }
 if(patch&&q.hairContact?.offsets){
   const field=q.hairContact.offsets
   for(let i=0;i<patch.length;i+=2){
     const delta=field[patch[i]],w=patch[i+1]
     u+=delta[0]*w;v+=delta[1]*w
   }
 }
 // The cape follows the acromion. Keep the central scarf, bow, waist
 // and sleeve hem free of this offset. Lining and shell share this mesh.
 if(part==='coat'&&q.girdle?.R&&y>149&&y<284){
   const d=q.girdle[x<240?'R':'L'],span=Math.abs(x-240)
   const w=smooth(span,27,63)*(1-smooth(span,68,107))*smooth(y,149,193)*(1-smooth(y,213,284))
   u+=w*d.dx;v+=w*d.dy
 }
 if(part&&q.sleeveContact?.deform)return q.sleeveContact.deform(part,x,y,u,v)
 return [u,v]
}
// Material point on the actual deforming triangle. Weights are interpolated
// after skinning so the contact follows the same surface as the rendered bow.
function pin(model,layer,[x,y]){
 const {verts,tri}=mesh(model,layer)
 for(const ids of tri){
   const corners=ids.map(i=>verts[i])
   const [[a,b],[c,d],[e,f]]=corners
   const det=(d-f)*(a-e)+(e-c)*(b-f)
   if(Math.abs(det)<1e-10)continue
   const u=((d-f)*(x-e)+(e-c)*(y-f))/det
   const v=((f-b)*(x-e)+(a-e)*(y-f))/det
   if(Math.min(u,v,1-u-v)<-1e-8)continue
   return q=>{
     const [p,r,s]=corners.map(vert=>bind(vert,q))
     return [0,1].map(i=>p[i]*u+r[i]*v+s[i]*(1-u-v))
   }
 }
 throw Error('接触点超出图层 '+layer)
}
const canvas=(w,h)=>{
 if(typeof document==='object'){
   const el=document.createElement('canvas');el.width=w;el.height=h;return el
 }
 return require('@napi-rs/canvas').createCanvas(w,h)
}
// Local-space eyelid occlusion shared by Canvas, WebGL and the offline
// atlas. Sample the original closed-lid pigments, keeping the iris behind
// the advancing lash. Only the covered area changes, never the whole face.
const lidCache=new WeakMap(),lidSteps=48
function lidIndex(p){return Math.round((p.lid??Number(p.eyes))*lidSteps)}
function lidFrame(model,image,index){
 let cache=lidCache.get(image)
 const [x,y,w,h]=model.layers.blink.box,scale=3
 if(!cache){
   const el=canvas(w*scale,h*scale),g=el.getContext('2d')
   g.drawImage(image,0,0,el.width,el.height)
   const pixels=g.getImageData(0,0,el.width,el.height).data
   const samples=[]
   for(let i=0;i<el.height;i++)for(let j=0;j<el.width;j++){
     const a=x+(j+.5)/scale,b=y+(i+.5)/scale
     const left=a<240,cx=left?221.7:259.6,cy=left?120.5:109
     const u=.956*(a-cx)-.294*(b-cy)+(left?1:0),v=.294*(a-cx)+.956*(b-cy)
     const t=(left?-u:u)/10
     if(Math.abs(t)>1.27||v < -10||v>9)continue
     const pigment=(s,r)=>{
       const m=Math.round((cx+.956*s+.294*r-x)*scale-.5)
       const n=Math.round((cy-.294*s+.956*r-y)*scale-.5)
       const off=4*(n*el.width+m)
       return [pixels[off],pixels[off+1],pixels[off+2]]
     }
     const upper=left?-4.65:-4.3
     const open=upper+4.95*t*t+.48*t
     const shut=2.68-2.15*t*t-.51*t
     const top=1-smooth(open-v,.25,5.4)
     const width=1-smooth(Math.abs(t-.025),.68,1.24)
     if(!width||!top)continue
     const base=pigment(u*.86,-1.28+.118*v)
     const ink=pigment(u*.49,4.3-.36*t*t)
     const skin=base.map((color,k)=>(.64*color+.36*[255,209,187][k])*(1-.08*Math.max(0,t)))
     samples.push({offset:4*(i*el.width+j),skin,ink,v,t,open,shut,top,width})
   }
   cache={samples,frames:[]}
   lidCache.set(image,cache)
 }
 if(cache.frames[index])return cache.frames[index]
 const lid=index/lidSteps,el=canvas(w*scale,h*scale),g=el.getContext('2d')
 const out=g.createImageData(el.width,el.height),data=out.data
 for(const {offset,skin,ink,v,t,open,shut,top,width}of cache.samples){
   const line=open+(shut-open)*lid
   const half=(1.24-.29*lid)*(.67+.18*t+.36*(1-t*t))
   const z=v-line
   const lash=.89*Math.exp(-.61*z*z/(half*half+.19))
   const shade=.087*Math.exp(-.43*(z+1.09)**2)+.044*Math.exp(-.86*(z+4.6-.75*t*t)**2)+.08*Math.exp(-.49*(z-1.79)**2)
   const cover=1-smooth(z,half*.5+.67*smooth(lid,.64,1),half+1.3+3.86*smooth(lid,.6,1))
   const alpha=Math.min(1,width*1.08)*top*cover*smooth(lid,0,.32)
   for(let k=0;k<3;k++){
     const color=skin[k]*(1-shade)
     data[offset+k]=color+(ink[k]-color)*lash
   }
   data[offset+3]=255*alpha
 }
 g.putImageData(out,0,0)
 cache.frames[index]=el
 return el
}
// The same eye tile is used by Canvas, WebGL and the Blender atlas.
const eyeFrames=new WeakMap()
function eyeIndex(p,q){
 const id=faceRig.eyeKey(p,q.gaze)
 return id?lidIndex(p)+'/'+id:lidIndex(p)
}
function eyeFrame(model,image,q){
 const p=q.pose,key=eyeIndex(p,q)
 if(typeof key==='number')return lidFrame(model,image,key)
 let cache=eyeFrames.get(image)
 if(!cache){cache=new Map();eyeFrames.set(image,cache)}
 if(cache.has(key))return cache.get(key)
 const [x,y,w,h]=model.layers.blink.box
 const layer=canvas(w*3,h*3),g=layer.getContext('2d')
 g.save();g.scale(3,3);g.translate(-x,-y)
 const values=key.slice(key.indexOf('/')+1).split(',').map(n=>Number(n)/64)
 faceRig.eyes(g,{face:values.slice(0,6),lid:lidIndex(p)/lidSteps},values.slice(6))
 g.restore()
 if(lidIndex(p))g.drawImage(lidFrame(model,image,lidIndex(p)),0,0)
 if(cache.size>=60)cache.delete(cache.keys().next().value)
 cache.set(key,layer)
 return layer
}
// Joint-local material. Only the part of the forearm backed by the
// upper sleeve can soften. The silhouette and the gathered cuff stay
// opaque. Sample the same two attributes in both rasterizers.
function elbowMaterial(k,x,y,d,out,i){
 out[i]=0;out[i+1]=0
 if(!d)return
 const dx=x-d.ex,dy=y-d.ey
 const along=-(dx*d.ux+dy*d.uy),n=d.sign*(dy*d.ux-dx*d.uy)
 const front=dx*d.fx+dy*d.fy
 const open=smooth(d.rise,.04,.61)*smooth(d.uy,-.04,.52)
 if(!open)return
 if(k.startsWith('under')){
   // Shade the inside of the fold and the portion under the cape.
   const lip=smooth(along,18,44)
   const gather=1-smooth(n,-11,6)
   out[i]=open*(.01-.19*lip-.115*gather)
 }else{
   const join=smooth(along,-2,15)*(1-smooth(along,23,34))
   // Restrict the edge to the centre of the supporting panel, leaving
   // a vertex-wide reserve on both sides during a bend.
   const inner=smooth(n,-3,2)*(1-smooth(n,5,10))*smooth(along,0,7)
   const cuff=1-smooth(front/d.fore,.22,.45)
   out[i+1]=.94*open*join*inner*cuff
   out[i]=(.015+.038*(1-inner))*open*join*cuff
 }
}
const panels=new WeakMap()
const surfaces=new WeakMap()
function surface(img,model,k){
 const old=surfaces.get(img)
 if(old&&old.model===model)return old
 const [x,y,w,h]=model.layers[k].box
 const sw=img.width,sh=img.height,pad=k==='tailB'?155:k.startsWith('leg')?78:48,scale=sw/w
 const tw=sw+pad*2,th=sh+pad*2
 const buffer=canvas(tw,th),g=buffer.getContext('2d',{willReadFrequently:true})
 g.drawImage(img,0,0)
 const pixels=g.getImageData(0,0,sw,sh).data
 const src=new Uint32Array(pixels.buffer)
 const dest=g.createImageData(tw,th),dst=new Uint32Array(dest.data.buffer)
 const {verts,tri}=mesh(model,k)
 const pts=verts.map(([u,v])=>[0,0,(u-x)*scale,(v-y)*scale])
 // No time-varying cutout, so empty triangles can be discarded once.
 const faces=tri.filter(([a,b,c])=>{
   const px=Math.max(0,Math.floor(pts[a][2])-1),py=Math.max(0,Math.floor(pts[a][3])-1)
   const right=Math.min(sw,Math.ceil(Math.max(pts[c][2],pts[b][2]))+2),low=Math.min(sh,Math.ceil(pts[c][3])+2)
   for(let i=py;i<low;i++)for(let j=px;j<right;j++)if(src[i*sw+j]>>>24)return true
   return false
 })
 const info={buffer,g,src,sw,sh,dest,dst,tw,th,verts,faces,pts,pad,scale,x,y,model,portrait:!!model.scarfB&&lit(k)}
 surfaces.set(img,info)
 return info
}
// A shared scan conversion rule fills neighboring triangles exactly once.
// Bilinear filtering at silhouettes uses coverage-weighted colors.
function fill(s,a,b,c){
 const {src,sw,sh,dst,tw,th}=s
 const x=a[0],y=a[1],u=a[2],v=a[3]
 const bx=b[0]-x,by=b[1]-y,cx=c[0]-x,cy=c[1]-y
 const area=bx*cy-by*cx
 if(area<=0)throw Error('骨骼网格翻折')
 const ux=((b[2]-u)*cy-(c[2]-u)*by)/area,uy=((c[2]-u)*bx-(b[2]-u)*cx)/area
 const vx=((b[3]-v)*cy-(c[3]-v)*by)/area,vy=((c[3]-v)*bx-(b[3]-v)*cx)/area
 const material=a.length>4
 const shade=material?a[4]:0,fade=material?a[5]:0
 const sx=material?((b[4]-shade)*cy-(c[4]-shade)*by)/area:0
 const sy=material?((c[4]-shade)*bx-(b[4]-shade)*cx)/area:0
 const ax=material?((b[5]-fade)*cy-(c[5]-fade)*by)/area:0
 const ay=material?((c[5]-fade)*bx-(b[5]-fade)*cx)/area:0
 if(b[1]<a[1]){const t=a;a=b;b=t}
 if(c[1]<b[1]){const t=b;b=c;c=t}
 if(b[1]<a[1]){const t=a;a=b;b=t}
 const first=Math.max(0,Math.ceil(a[1]-.5)),last=Math.min(th,Math.ceil(c[1]-.5))
 // Use identical arithmetic on either side of a shared edge. A half-pixel
 // can otherwise be rounded away by both adjacent triangles.
 for(let j=first;j<last;j++){
   const h=j+.5,pa=h<b[1]?a:b,pb=h<b[1]?b:c
   const x1=a[0]+(h-a[1])*(c[0]-a[0])/(c[1]-a[1]),x2=pa[0]+(h-pa[1])*(pb[0]-pa[0])/(pb[1]-pa[1])
   const lo=Math.max(0,Math.ceil(Math.min(x1,x2)-.5)),hi=Math.min(tw,Math.ceil(Math.max(x1,x2)-.5))
   let rx=u+ux*(lo+.5-x)+uy*(h-y)-.5,ry=v+vx*(lo+.5-x)+vy*(h-y)-.5
   for(let i=lo;i<hi;i++,rx+=ux,ry+=vx){
     const x0=Math.floor(rx),y0=Math.floor(ry)
     if(x0<0||x0>=sw-1||y0<0||y0>=sh-1)continue
     const o=y0*sw+x0,p=src[o],q=src[o+1],r=src[o+sw],t=src[o+sw+1]
     if(!((p|q|r|t)>>>24))continue
     const fx=rx-x0,fy=ry-y0
     const w1=(1-fx)*(1-fy)*(p>>>24),w2=fx*(1-fy)*(q>>>24),w3=(1-fx)*fy*(r>>>24),w4=fx*fy*(t>>>24)
     const alpha=w1+w2+w3+w4
     if(alpha<.5)continue
     const red=((p&255)*w1+(q&255)*w2+(r&255)*w3+(t&255)*w4)/alpha+.5
     const green=(((p>>8)&255)*w1+((q>>8)&255)*w2+((r>>8)&255)*w3+((t>>8)&255)*w4)/alpha+.5
     const blue=(((p>>16)&255)*w1+((q>>16)&255)*w2+((r>>16)&255)*w3+((t>>16)&255)*w4)/alpha+.5
     if(material){
       const gain=1+shade+sx*(i+.5-x)+sy*(h-y)
       const opacity=1-fade-ax*(i+.5-x)-ay*(h-y)
       // Keep the pink bounce of the painted shadows, including the lower lid.
       const shadow=s.portrait?Math.min(0,gain-1):0
       dst[j*tw+i]=Math.min(255,red*(gain-.61*shadow))|(Math.min(255,green*(gain+.12*shadow))<<8)|
         (Math.min(255,blue*(gain-.14*shadow))<<16)|((alpha*opacity+.5)<<24)
       continue
     }
     dst[j*tw+i]=(red|0)|(green<<8)|(blue<<16)|((alpha+.5)<<24)
   }
 }
}
function draw(g,model,image,k,q){
 if(k==='blink'){
   image=eyeFrame(model,image,q)
   if(!q.faceTurn){
     g.save();g.transform(...q.head)
     g.drawImage(image,...model.layers.blink.box)
     g.restore();return
   }
 }
 if(k==='underL')image=panels.get(image)||image
 const s=surface(image,model,k)
 const anchor=blouse(k)?q[k]:facial(k)?q.head:k.startsWith('leg')?q.root:k==='upperR'?q.upper:k==='upperL'?q.upperL:k==='capeL'?q.collarL:k==='foreR'?q.fore:k==='foreL'?q.foreL:q.torso
 const [a,b,c,d,u,v]=anchor,inv=1/(a*d-b*c)
 const sleeve=blouse(k),cloth=sleeve&&q.sleeveContact?.[k.at(-1)]
 let change=0
 for(let i=0;i<s.verts.length;i++){
   const [wx,wy]=bind(s.verts[i],q),pt=s.pts[i]
   if(sleeve)elbowMaterial(k,wx,wy,cloth,pt,4)
   else if(s.portrait){
     if(q.faceTurn)faceTurn.material(s.verts[i][6],q.faceTurn,pt,4)
     else pt.length=4
   }
   const x=(d*(wx-u)-c*(wy-v))*inv,y=(a*(wy-v)-b*(wx-u))*inv
   pt[0]=Math.round((x-s.x)*s.scale*65536)/65536+s.pad
   pt[1]=Math.round((y-s.y)*s.scale*65536)/65536+s.pad
   change=Math.max(change,Math.abs(pt[0]-pt[2]-s.pad),Math.abs(pt[1]-pt[3]-s.pad))
 }
 g.save();g.transform(...anchor)
 if(change<1e-6&&!cloth?.rise)g.drawImage(image,...model.layers[k].box)
 else{
   s.dst.fill(0)
   for(const [i,j,k] of s.faces)fill(s,s.pts[i],s.pts[j],s.pts[k])
   s.g.putImageData(s.dest,0,0)
   g.drawImage(s.buffer,s.x-s.pad/s.scale,s.y-s.pad/s.scale,s.tw/s.scale,s.th/s.scale)
 }
 g.restore()
}
// Draw skinned triangles directly on the GPU when WebGL2 is available.
const caches=new WeakMap()
function gpuRenderer(model,images){
 const el=canvas(840,1260)
 const gl=el.getContext('webgl2',{alpha:true,premultipliedAlpha:true,depth:false,antialias:false})
 if(!gl)return null
 function shader(type,src){
   const s=gl.createShader(type);gl.shaderSource(s,src);gl.compileShader(s)
   if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s))
   return s
 }
 const vs=shader(gl.VERTEX_SHADER,`#version 300 es
 layout(location=0) in vec2 dest;
 layout(location=1) in vec2 source;
 layout(location=2) in vec2 cloth;
 out vec2 fabric;
 out vec2 uv;
 void main(){
   gl_Position=vec4(dest.x/240.0-1.0,1.0-dest.y/360.0,0.0,1.0);
   uv=source;fabric=cloth;
 }`)
 const fs=shader(gl.FRAGMENT_SHADER,`#version 300 es
 precision highp float;
 in vec2 uv;
 in vec2 fabric;
 uniform sampler2D image;
 uniform bool portraitLight;

 out vec4 pixel;
 void main(){
   pixel=texture(image,uv);
   float shadow=portraitLight?min(0.,fabric.x):0.;
   pixel.rgb=min(pixel.rgb*(1.+fabric.x+shadow*vec3(-.61,.12,-.14)),vec3(pixel.a));
   pixel*=1.0-fabric.y;
 }`)
 const program=gl.createProgram()
 gl.attachShader(program,vs);gl.attachShader(program,fs);gl.linkProgram(program)
 if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program))
 gl.useProgram(program)
 const lightFlag=gl.getUniformLocation(program,'portraitLight')
 let lastLid=-1,lastMouth=-1
 gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA)
 gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true)
 function layer(key,link,box){
   const tex=gl.createTexture()
   gl.bindTexture(gl.TEXTURE_2D,tex)
   if(!box)gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,panels.get(images[key])||images[key])
   for(const mode of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,mode,gl.CLAMP_TO_EDGE)
   for(const mode of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,mode,gl.LINEAR)
   const [x,y,w,h]=box||model.layers[key].box
   const {verts,tri}=has(key)?mesh(model,key):{
     verts:[[x,y],[x+w,y],[x+w,y+h],[x,y+h]].map(p=>[...p,[[link,1]]]),
     tri:[[0,1,2],[0,2,3]]
   }
   const vao=gl.createVertexArray();gl.bindVertexArray(vao)
   const portraitLight=!!model.scarfB&&lit(key)
   const stride=blouse(key)||portraitLight?4:2
   const positions=new Float32Array(verts.length*stride)
   const vb=gl.createBuffer()
   gl.bindBuffer(gl.ARRAY_BUFFER,vb);gl.bufferData(gl.ARRAY_BUFFER,positions.byteLength,gl.DYNAMIC_DRAW)
   gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,2,gl.FLOAT,false,4*stride,0)
   if(stride===4){gl.enableVertexAttribArray(2);gl.vertexAttribPointer(2,2,gl.FLOAT,false,16,8)}
   gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer())
   gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(verts.flatMap(([a,b])=>[(a-x)/w,(b-y)/h])),gl.STATIC_DRAW)
   gl.enableVertexAttribArray(1);gl.vertexAttribPointer(1,2,gl.FLOAT,false,0,0)
   gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer())
   gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,new Uint16Array(tri.flat()),gl.STATIC_DRAW)
   return {key,vao,tex,verts,positions,vb,portraitLight,stride,count:3*tri.length}
 }
 const layers=model.layersOrder.map(([key,link])=>layer(key,link))
 const lookup=new Map(layers.map(entry=>[entry.key,entry]))
 return (g,p,q,pass,hands)=>{
   // Insert the small articulated palm tiles into the existing draw
   // list. Both sides of the torso can share one framebuffer resolve.
   if(hands){
     pass=pass.flatMap(group=>group.layers.concat(group.hands.map(side=>{
       const key='palmTile'+side
       if(!lookup.has(key)){
         const {bx,by,bottom}=hands.bounds
         lookup.set(key,layer(key,null,[-bx,-by,2*bx,by+bottom]))
       }
       return {key,side}
     })))
   }
   if(gl.isContextLost())return false
   const h=g.canvas.id==='stage'?Math.min(1260,g.canvas.height):1260
   if(h!==el.height){
     el.height=h;el.width=Math.round(2*h/3)
     gl.viewport(0,0,el.width,el.height)
   }
   gl.clear(gl.COLOR_BUFFER_BIT)
   for(const entry of pass||layers){
     const {key,vao,tex,verts,positions,vb,portraitLight,stride,count}=pass?lookup.get(entry.key):entry
     if(!visible(key,p,q))continue
     const side=entry.side
     if(side){
       const pose=side==='R'?q.rightHand:q.leftHand
       const tile=hands.raster(hands.build(model.hand,q.pose,pose),2,images.handPaint)
       gl.bindTexture(gl.TEXTURE_2D,tex)
       gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,tile)
     }
     for(let i=0;i<verts.length;i++){
       const [x,y]=side?hands.world(model,side==='R'?q.hand:q.handL,[verts[i][0],-verts[i][1]],side):bind(verts[i],q)
       positions[stride*i]=x;positions[stride*i+1]=y
       if(portraitLight)faceTurn.material(verts[i][6],q.faceTurn,positions,4*i+2)
       else if(stride===4)elbowMaterial(key,x,y,q.sleeveContact?.[key.at(-1)],positions,4*i+2)
     }
     if(key==='mouth1'&&lastMouth!==speech.index(p)){
       lastMouth=speech.index(p)
       gl.bindTexture(gl.TEXTURE_2D,tex)
       gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,mouthFrame(images,p))
     }
     if(key==='blink'&&lastLid!==eyeIndex(p,q)){
       lastLid=eyeIndex(p,q)
       gl.bindTexture(gl.TEXTURE_2D,tex)
       gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,eyeFrame(model,images.blink,q))
     }
     gl.uniform1i(lightFlag,portraitLight?1:0)
     gl.bindVertexArray(vao)
     gl.bindBuffer(gl.ARRAY_BUFFER,vb);gl.bufferSubData(gl.ARRAY_BUFFER,0,positions)
     gl.bindTexture(gl.TEXTURE_2D,tex)
     const clipped=entry.top!==undefined||entry.bottom!==undefined
     if(clipped){
       const row=y=>Math.round(y*el.height/720)
       const top=row(entry.top??0),bottom=row(entry.bottom??720)
       gl.enable(gl.SCISSOR_TEST)
       gl.scissor(0,el.height-bottom,el.width,bottom-top)
     }
     const cover=q[key]?.coverage
     if(cover!=null)gl.vertexAttrib2f(2,0,1-cover)
     gl.drawElements(gl.TRIANGLES,count,gl.UNSIGNED_SHORT,0)
     if(cover!=null)gl.vertexAttrib2f(2,0,0)
     if(clipped)gl.disable(gl.SCISSOR_TEST)
   }
   g.drawImage(el,0,0,480,720)
   return true
 }
}
function gpu(g,model,images,p,q,pass,hands){
 if(typeof document!=='object')return false
 if(!caches.has(images)){
   let render=null
   if(!new URLSearchParams(location.search).has('cpu')){
     try{render=gpuRenderer(model,images)}catch(e){console.warn('WebGL2 不可用，切换到软件绘制',e)}
   }
   caches.set(images,render)
 }
 return caches.get(images)?.(g,p,q,pass,hands)??false
}
const bundle=(model,images)=>portrait.bunches.bundle(model,images,canvas)
const mouthFrame=(images,p)=>speech.frame(images,p,canvas)
function visible(key,p,q){
 if(key==='sideLeft'||key==='sideRight'||key==='templeLeft'||key==='templeRight')return !!q?.[key]
 if(key==='blink')return lidIndex(p)>0||!!p.face?.some(x=>x>.001)
 if(key.startsWith('mouth'))return key==='mouth1'&&speech.index(p)>0
 return true
}
const api={panels,canvas,eyeFrame,eyeIndex,mouthFrame,mouthIndex:speech.index,visible,lidIndex,lidSteps,lidFrame,mesh,bind,pin,draw,has,gpu,bundle}
if(typeof module==='object')module.exports=api
else global.QigongSkin=api
})(globalThis)
