// One source for the whole head, including both ponytails. Only the small
// eyelid and lip masks sample other expressions. Units are portrait pixels.
const {Path2D,createCanvas}=require('@napi-rs/canvas')
const BASE=210, rad=Math.PI/180
const ease=t=>t*t*(3-2*t)
// time, sideways displacement, vertical displacement, roll about the neck
const beats=[
 [0,0,0,0],[.36,.4,.4,-.3],[.83,-3,3,1.3],[1.21,-4,5,2.8],
 [1.68,-2,4,1.9],[2.19,-2,6,3.2],[2.65,0,1,.3],
 [3.04,3,6,2.8],[3.36,3,10,4.9],[3.79,1,19,6.2],
 [4.01,0,19,5.9],[4.38,1,7,3.3],[4.66,0,6,2.6],
 [4.93,0,0,0],[5.15,-2,-5,-1.2],[5.4,0,-3,-.5],[5.92,-1,3,2.9],
 [6.21,0,6,3.8],[6.63,1,4,3],[7.13,1,-2,.5],[7.57,-2,-5,-1.1],
 [7.72,-2,-5.5,-1.4],[8.04,1,5.8,3.3],[8.14,1,6.1,3.4],
 [8.56,-1,-4.5,-.7],[8.78,-1,-4.3,-.6],[9.24,0,0,0],
 [9.61,1,1.2,1.2],[10.12,0,-.7,-.3],[10.65,0,0,0],[11,0,0,0]
]
function tracking(t){
 const i=beats.findIndex(a=>a[0]>t)
 if(i<=0)return [0,0,0]
 const a=beats[i-1],b=beats[i],u=ease((t-a[0])/(b[0]-a[0]))
 return [1,2,3].map(k=>a[k]+(b[k]-a[k])*u)
}
// Short closed-mouth breaks are intentional. This is a silent timing preview.
function expression(t){
 const blink=[[.6,.74],[2.5,2.62],[3.55,4.11],[5.17,5.29],[7.91,8.24],[10.22,10.36]].some(([a,b])=>t>=a&&t<b)
 const words=[[1.17,1.69],[1.88,2.39],[2.8,3.43],[4.13,4.77],[5.02,5.69],[5.99,6.42],[6.57,7.17],[7.48,7.73],[8.33,8.87],[9.03,9.56],[9.68,10.18]]
 const k=words.findIndex(([a,b])=>t>=a&&t<b)
 const lips=k<0?0:[1,2,2,1,0,1,3,1,0,1,2,2,1,0,1,1][Math.floor((t-words[k][0])*30)%16]
 return {blink,lips}
}
// Keep the hands in front of the collar. Track the scarf separately from
// the hair so the scarf can still lift during the outward sweep.
function shoulder(row){
 let id=row.from||row.id,u=row.u
 if(row.method==='spread')id=u>.49?248:247
 if(row.method==='gather')id=245
 if(row.method==='settle')id=u<.345?248:245
 if(row.method==='enter')id=242
 if(row.method==='across')id=275
 if(row.method==='chest')id=277
 if(row.method==='prepare')id=u<.52?211:row.from===236?236:212
 if(row.method==='point')id=218
 if(row.method==='lower')id=227
 if(id>=248&&id<=262)return [4,id,Math.min(1,Math.min(id-247,263-id)/5)]
 if(id>=241&&id<=267)return [-5,id,0]
 if(id>=212&&id<=236)return [6,id,0]
 if(id>=272&&id<=296)return [id===272?4:id<=277?9:id<=280?13:id<=287?20:10,id,0]
 return [0,id,0]
}
function bodyMask(row){
 const [y,id,rise]=shoulder(row)
 const open=id>=248&&id<=262
 let b=new Path2D()
 b.moveTo(0,214)
 if(open){
   b.lineTo(73,219-rise*9);b.bezierCurveTo(109,213-rise*2,130,211,151,197)
 }else{
   b.lineTo(91,233);b.lineTo(112,229);b.quadraticCurveTo(156,216,177,189+y*.35)
 }
 b.quadraticCurveTo(182,186+y*.6,197,160+y)
 b.bezierCurveTo(215,145+y,242,173+y,266,173+y)
 b.lineTo(279,170+y)
 if(id>=218&&id<=227){
   // The index finger passes in front of the folded scarf.
   b.bezierCurveTo(286,176,290,169,296,178);b.lineTo(305,189)
   b.quadraticCurveTo(322,218,343,240);b.lineTo(361,252)
 }else if(id>=241&&id<=267){
   b.bezierCurveTo(302,174+y,314,191+y,325,205+y)
   b.quadraticCurveTo(331,217+y,346,227+y)
   b.quadraticCurveTo(356,229+y,365,242+y)
 }else{
   b.quadraticCurveTo(307,169+y,325,199+y)
   b.bezierCurveTo(352,209+y,326,221+y,351,232+y);b.lineTo(370,249+y)
 }
 b.lineTo(421,243);b.lineTo(480,243)
 b.lineTo(480,720);b.lineTo(0,720);b.closePath()
 return b
}
const hair=new Path2D('M0 0H480V253H363L358 241Q338 239 342 212L339 206L330 197L319 195L302 192L290 179L277 175L265 182L231 183L206 172L191 179Q178 197 155 206Q136 214 119 203L117 228L81 231H0Z')
const chin=new Path2D('M214 136L219 139Q230 148 249 153Q262 148 270 136Z')
function createPortrait(sprite){
 const cache=new Map()
 function stamp(g,id,outline,dx,dy){
   g.save();g.clip(new Path2D(outline));sprite(g,id,dx,dy);g.restore()
 }
 function head(g,t){
   const {blink,lips}=expression(t)
   g.save();g.clip(hair)
   sprite(g,BASE)
   // The idle hand touches the scarf here. Use a clean bit of the same curl.
   stamp(g,BASE,'M288 174Q301 173 311 183L319 195L306 194L292 189Z',-23,0)
   if(blink){
     stamp(g,285,'M209 122Q211 109 221 109Q235 110 233 122Q226 135 216 130Z',0,-23)
     stamp(g,285,'M246 108Q248 96 263 96L271 99L269 114Q261 119 253 118L247 115Z',0,-26)
   }
   if(lips){
     const [id,x,y]=[[0,0,0],[230,2,-11],[212,4,-6],[216,4,-8]][lips]
     stamp(g,id,'M234 138Q233 131 241 128L254 127Q257 136 251 142L243 144Z',x,y)
   }
   g.restore()
 }
 function sample(g,t){
   const {blink,lips}=expression(t),key=Number(blink)*4+lips
   if(!cache.has(key)){
     const c=createCanvas(720,390),p=c.getContext('2d')
     p.scale(1.5,1.5);p.imageSmoothingQuality='medium';head(p,t);cache.set(key,c)
   }
   g.drawImage(cache.get(key),0,0,480,260)
 }
 function position(g,t){
   const [x,y,a]=tracking(t)
   g.translate(246+x,155+y);g.rotate(rad*a);g.translate(-246,-155)
 }
 function draw(g,row,t,body){
   g.save();position(g,t);sample(g,t);g.restore()
   g.save();g.clip(bodyMask(row));body(g,row);g.restore()
   // On a downward nod the chin moves in front of the upper scarf fold.
   g.save();position(g,t);g.clip(chin);sample(g,t);g.restore()
 }
 return {draw,sample,position}
}
module.exports={createPortrait,tracking,expression,BASE}
