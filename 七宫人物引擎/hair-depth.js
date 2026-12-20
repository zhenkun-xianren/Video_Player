// Offline calibration for curl-map.cjs. No runtime layer changes.
'use strict'
const skin=require('./skin.js')
const clamp=x=>Math.min(1,Math.max(0,x))
function ease(x){x=clamp(x);return x*x*(3-2*x)}
// Centre lines follow the two independent spiral shapes of Daily-B-v3.
// x,y,half-width are in the 928 x 680 source atlas, not screen space.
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
     const z=255*(front+(edge-front)*d*d+.033*(k-1+t)/line.length)
     if(z<a[o])a[o]=z
   }
 }
 g.putImageData(data,0,0)
 maps.set(img,result)
 return result
}
module.exports={atlas,locks}
