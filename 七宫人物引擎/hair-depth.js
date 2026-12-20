// Occlusion in B's head UVs. Store only a depth and the original alpha.
// The only source of visible hair color remains the original head layer.
;(function(global){
'use strict'
const skin=typeof module==='object'?require('./skin.js'):global.QigongSkin
const clamp=t=>Math.max(0,Math.min(1,t))
function ease(t){t=clamp(t);return t*t*(3-2*t)}
// Automatic ordering uses the final limb, independent of action names.
// A high open elbow can enter the curls. A palm held out to the viewer
// stays forward. A signed override blends back to automatic at zero.
function solve(q){
 const out={}
 for(const side of ['R','L']){
   const [shoulder,elbow,wrist,palm]=side==='R'?q.points.slice(2):q.left
   const handHeight=ease((298-Math.min(wrist[1],palm[1]))/102)
   const open=ease((Math.abs(elbow[0]-shoulder[0])-25)/30)
   const inward=ease(((palm[0]-elbow[0])*(side==='R'?1:-1)+48)/40)
   const nearEar=side==='L'?clamp(q.pose.Bear||0):0
   const natural=Math.max(ease((q.armDepth[side]-.19)/.55),
     handHeight*open*(.16+.255*inward)*(1-.44*nearEar))
   const k=q.pose['hairDepth'+side]||0
   out[side]=clamp(natural*(1-Math.abs(k))+Math.max(0,k))
 }
 return out
}
// Centre lines follow the two independent spiral shapes of Daily-B-v3.
// x,y,half-width are in the 928 x 680 source atlas, not screen space.
// Each lock has a curved depth profile, so a passing sleeve uncovers
// progressively different parts of the curl, even on a paused pose.
const locks=[
 [.30,.53,[[370,160,7],[320,207,17],[292,249,19],[287,282,19],[300,308,17],[326,333,16],[330,360,14],[311,388,11],[283,403,8],[262,400,5],[252,385,2]]],
 [.09,.35,[[268,336,7],[236,335,14],[194,337,19],[164,355,23],[146,386,25],[150,418,24],[168,443,17],[184,465,14],[186,502,12],[170,521,10],[140,531,7],[111,524,3]]],
 [.40,.61,[[198,327,6],[130,341,12],[94,355,12],[71,373,13],[64,400,12],[78,441,9],[95,462,6],[122,469,5],[140,459,2]]],
 [.23,.49,[[592,174,6],[620,204,19],[632,246,20],[628,280,18],[609,308,15],[570,336,9],[556,354,2]]],
 [.10,.34,[[658,323,6],[627,347,21],[608,376,23],[604,402,21],[618,425,16],[644,438,14],[678,439,11],[745,413,12],[777,406,14],[810,414,13],[830,434,11],[833,456,9],[818,477,6],[796,494,2]]],
 [.36,.60,[[625,429,6],[657,452,15],[711,460,18],[748,475,19],[776,499,17],[790,533,17],[782,558,13],[767,575,7],[750,586,2]]],
 [.41,.60,[[652,225,4],[684,265,11],[720,295,13],[747,324,16],[758,355,14],[752,391,9],[737,409,3]]]
]
const maps=new WeakMap()
function atlas(img){
 if(maps.has(img))return maps.get(img)
 const w=img.width,h=img.height,result=skin.canvas(w,h),g=result.getContext('2d')
 g.drawImage(img,0,0)
 const data=g.getImageData(0,0,w,h),a=data.data
 for(let j=0,o=0;j<h;j++)for(let i=0;i<w;i++,o+=4){
   const x=(i+.5)*928/w,y=(j+.5)*680/h
   // Confine the field to side hair. Keep the temples, clips and face clear.
   const outer=Math.max(368-x,x-572)
   a[o+3]*=ease(outer/32)*ease((y-168)/52)
   a[o]=255*(.69+.14*ease((520-y)/300)+.13*ease((141-outer)/129))
   a[o+1]=a[o+2]=0
 }
 for(const [front,edge,line]of locks)for(let k=1;k<line.length;k++){
   const [x,y,r]=line[k-1],[u,v,s]=line[k],dx=u-x,dy=v-y
   const pad=Math.max(r,s)+1
   const x0=Math.max(0,Math.floor((Math.min(x,u)-pad)*w/928)),x1=Math.min(w,(Math.max(x,u)+pad)*w/928)
   const y0=Math.max(0,Math.floor((Math.min(y,v)-pad)*h/680)),y1=Math.min(h,(Math.max(y,v)+pad)*h/680)
   for(let j=y0;j<y1;j++)for(let i=x0;i<x1;i++){
     const px=(i+.5)*928/w-x,py=(j+.5)*680/h-y
     const t=clamp((px*dx+py*dy)/(dx*dx+dy*dy))
     const d=Math.hypot(px-t*dx,py-t*dy)/(r+t*(s-r))
     if(d>=1)continue
     const o=4*(j*w+i)
     a[o]=Math.min(a[o],255*(front+(edge-front)*d*d+.033*(k-1+t)/line.length))
   }
 }
 g.putImageData(data,0,0)
 maps.set(img,result)
 return result
}
const cache=new WeakMap()
function context(w,h){
 return skin.canvas(w,h).getContext('2d',{willReadFrequently:true})
}
// Deform the field by the identical mesh and spring state used for the
// head. Restore curls only over actual limb pixels. Punching a hole in
// the sleeve instead would reveal any intervening cape or shirt.
function painter(g,model,field,q,head){
 const w=960,h=720
 if(!cache.has(field))cache.set(field,{map:context(w,h),arm:context(g.canvas.width,g.canvas.height),R:context(w,h),L:context(w,h)})
 const {map,arm,...sides}=cache.get(field)
 const {width,height}=g.canvas
 if(arm.canvas.width!==width)arm.canvas.width=width
 if(arm.canvas.height!==height)arm.canvas.height=height
 const {a,b,c,d,e,f}=g.getTransform()
 map.setTransform(2,0,0,2,0,0);map.clearRect(0,0,w/2,h/2)
 skin.draw(map,model,field,'head',q)
 const pixels=map.getImageData(0,0,w,h)
 map.clearRect(0,0,w/2,h/2)
 skin.draw(map,model,head,'head',q)
 for(const side of ['R','L']){
   const depth=q.hairDepth[side]
   if(depth<.06)continue
   const m=sides[side],out=m.createImageData(w,h)
   for(let i=0;i<out.data.length;i+=4){
     const alpha=pixels.data[i+3]
     if(!alpha)continue
     const delta=depth-pixels.data[i]/255
     out.data[i+3]=255*ease((alpha/255-.06)/.88)*ease((delta+.027)/.054)
   }
   m.putImageData(out,0,0)
   m.save();m.globalCompositeOperation='source-in'
   m.drawImage(map.canvas,0,0);m.restore()
 }
 return (side,draw)=>{
   if(q.hairDepth[side]<.06)return draw(g)
   // Keep the destination's scale and phase, especially for hand close-ups.
   arm.resetTransform();arm.clearRect(0,0,width,height)
   arm.setTransform(a,b,c,d,e,f)
   draw(arm)
   arm.save();arm.globalCompositeOperation='source-atop'
   arm.drawImage(sides[side].canvas,0,0,w/2,h/2)
   arm.restore()
   g.save();g.resetTransform();g.drawImage(arm.canvas,0,0);g.restore()
 }
}
function tracks(duration,value){
 return [[0,0],[.29*duration,value],[.71*duration,value],[duration,0]]
}
const api={solve,atlas,painter,tracks,locks}
if(typeof module==='object')module.exports=api
else global.QigongHairDepth=api
})(globalThis)
