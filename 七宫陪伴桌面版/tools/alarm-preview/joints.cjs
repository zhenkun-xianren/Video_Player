// Rigid cutout joints from supplied sprite cells. No painted replacement fingers.
// A joint is specified in portrait pixels. Only the joint, not individual pixels,
// follows the trajectory. Draw the front-facing and side-facing cuffs separately.
const {Path2D,createCanvas}=require('@napi-rs/canvas')
const PI=Math.PI, radians=PI/180
const clamp=v=>Math.min(1,Math.max(0,v))
const mix=(a,b,t)=>a+(b-a)*t
const ease=u=>clamp(u)**2*(3-2*clamp(u))
const span=(x,a,b)=>ease((x-a)/(b-a))
function curve(u,keys){
 let i=0
 while(i<keys.length-2&&u>keys[i+1][0])i++
 const a=keys[i],b=keys[i+1],p=keys[Math.max(i-1,0)],q=keys[Math.min(i+2,keys.length-1)]
 const t=clamp((u-a[0])/(b[0]-a[0])),v=1-t
 return a.slice(1).map((x,k)=>{
   let n=k+1,d=b[0]-a[0]
   const ma=i===0?0:(b[n]-p[n])*d/(b[0]-p[0])
   const mb=i===keys.length-2?0:(q[n]-a[n])*d/(q[0]-a[0])
   return mix(x,b[n],ease(t))+v*v*t*ma-v*t*t*mb
 })
}
function bind(strip){
 const frames=new Map()
 strip.forEach(f=>frames.set(f.id,f))
 const cache=new Map()
 function sprite(g,id,dx=0,dy=0){
   const {atlas,j}=frames.get(id)
   g.drawImage(atlas,j%6*320,Math.floor(j/6)*480,320,480,dx,dy,480,720)
 }
 function crop(g,path,id,x=0,y=0,erase=false){
   g.save();g.clip(new Path2D(path))
   if(erase)g.clearRect(0,0,480,720)
   if(id!==null)sprite(g,id,x,y)
   g.restore()
 }
 function bone(g,id,path,ax,ay,px,py,phi){
   g.save();g.translate(px,py);g.rotate(phi*radians);g.translate(-ax,-ay)
   crop(g,path,id)
   g.restore()
 }
 function plate(id,draw){
   if(!cache.has(id)){
     const c=createCanvas(720,1080),ctx=c.getContext('2d')
     ctx.scale(1.5,1.5);ctx.imageSmoothingQuality='medium'
     draw(ctx);cache.set(id,c)
   }
   return cache.get(id)
 }
 function spreadBase(open){
   return plate(open?'open':'closed',g=>{
     if(open){
       sprite(g,248)
       crop(g,'M124 242L141 244L153 245L160 249Q176 256 167 274L149 281L133 279L125 272L124 261L134 254L135 252L124 249Z',null,0,0,true)
       crop(g,'M334 266L452 262V319L357 314L346 308Q341 290 334 266Z',null,0,0,true)
       // Restore the underside of the cape and upper sleeve, behind the moving cuff.
       crop(g,'M130 246Q151 243 154 237Q178 245 182 257Q184 281 171 290L149 290L137 284L136 260Z',244,3,-3,true)
       crop(g,'M119 239L133 238L145 242L144 279L116 284L120 278Q137 272 119 244Z',null,0,0,true)
       // Tuck a rounded section of the original sleeve behind the pivot.
       bone(g,248,'M175 264Q181 248 196 261Q201 281 186 286Q167 292 175 264Z',185,273,175,272,30)
       bone(g,248,'M304 275Q321 265 332 278Q342 304 317 302Q299 299 304 275Z',321,282,318,280,18)
     }else{
       sprite(g,247)
       crop(g,'M181 262Q195 253 203 262L207 278Q200 292 183 290Q178 285 181 262Z',247,23,1)
       // The same unoccupied waist and belt are visible in cell 243.
       crop(g,'M200 259L222 258L235 255L261 258L267 271L261 286L245 289L212 283L200 290L195 279Z',243,7,6,true)
       crop(g,'M308 272L327 277Q337 285 325 297L319 321L300 329L282 321L281 292L296 281Z',243,7,6,true)
     }
   })
 }
 const tuckL='M150 269 Q167 239 199 255L205 263Q221 267 229 260L240 257L250 260L263 265Q267 267 262 270L260 273L265 278L262 281L254 282L253 285L247 284L241 285L229 281L206 280L201 285L197 290L184 296Q161 300 152 283Z'
 const tuckR='M323 248L342 244L355 253Q353 278 347 289L332 297L326 302L315 316L306 322L296 322L290 319L287 320L285 316L301 296L291 299L286 297L295 288L309 282L312 278L310 269Z'
 const downL='M157 277 Q164 264 178 264Q202 268 186 296L183 305L186 316L177 324L173 329L172 346L165 351L166 363L162 365L154 364L145 362L140 361L139 356L142 348L144 329L151 314L144 308L146 301Q149 296 157 277Z'
 const freeL='M124 242L141 244L153 246L162 253L169 250Q184 253 191 271L187 285Q175 303 156 290L144 280L126 275L123 264L134 254L121 247Z'
 const freeR='M303 279Q316 269 345 269L351 272L361 278L381 261L434 260L436 310L361 307L354 303L347 306L336 307Q303 310 301 286Z'
 // The turn leads the sleeves. Separate the hair along the scarf seam and
 // move the whole head as one rigid piece. No second face is underneath.
 const neckline='M0 225L92 222L151 208Q181 192 201 170Q215 165 239 180Q260 191 293 189L315 206L342 229L390 248L480 248'
 const head=neckline+'V0H0Z'
 const torso=neckline+'V720H0Z'
 function turn(g,u,open){
   const t=span(u,.07,.68)
   const smiling=u>.36
   const [x,y,a]=smiling?[2*(1-t),-4*(1-t),-2*(1-t)]:[-t*2,t*5,t*2.5]
   g.save()
   g.translate(0,-1.5);g.clip(new Path2D(torso));g.translate(0,1.5)
   g.drawImage(spreadBase(open),0,0,480,720);g.restore()
   // A little overlap within the scarf covers the neck as it tilts.
   g.save()
   g.clip(new Path2D(head))
   g.translate(243+x,150+y);g.rotate(a*radians);g.translate(-243,-150)
   sprite(g,smiling?248:247);g.restore()
   if(smiling&&!open){
     g.save()
     g.clip(new Path2D('M48 176L109 184L173 179L205 173L169 223L141 246L137 282L45 307Z'))
     g.clearRect(0,0,480,720)
     g.drawImage(spreadBase(true),0,0,480,720)
     g.restore()
   }
 }
 function spread(g,u){
    const [lx,ly,la]=curve(u,[[0,173,273,0],[.28,174,280,34],[.48,177,285,82],[.64,178,288,125],[.78,175,286,155],[.89,173,282,180],[1,173,277,202]])
    const [rx,ry,ra]=curve(u,[[0,334,264,0],[.24,335,269,-25],[.51,331,275,-61],[.79,325,283,-104],[1,318,286,-125]])
    const outgoing=u>.49
    turn(g,u,outgoing)
    if(u<.445)bone(g,247,tuckL,173,273,lx,ly,la)
    else if(u<.70)bone(g,244,downL,175,282,lx,ly,la-105)
    else if(u<.81)bone(g,251,'M78 281L93 279L104 267L108 262L96 263L95 259L107 255L121 254L130 257L140 258Q157 242 178 266Q189 292 166 294L138 291L130 279L114 292L77 292Z',168,277,lx,ly,la-173)
    else bone(g,248,freeL,173,277,lx-10*(1-span(u,.81,.95)),ly+4*(1-span(u,.81,.95)),la-202)
    if(u<.51)bone(g,247,tuckR,334,264,rx,ry,ra)
    else bone(g,248,freeR,318,286,rx,ry-8*(1-span(u,.51,.78)),ra+125)
 }
 // Keep the fingertip upward while the forearm arcs around the elbow.
 const raised='M288 179Q291 176 293 181L293 194L303 208Q307 218 304 232L306 237Q315 234 316 249L324 251Q338 258 335 289Q334 309 311 294L297 281L292 276L293 263L287 251L290 238L279 224L275 201Q277 196 281 200L282 206L287 199Z'
 const fist='M260 282L258 277L262 273L268 273L266 247Q268 242 272 247L275 269L283 270L295 280L303 284L308 288L310 296L301 299L292 297L284 298L270 295L259 289Z'
 const lowArm='M296 282L307 279L313 274Q331 275 337 290Q337 306 326 311L307 314L293 307L292 298Z'
 function point(g,u){
   const [x,y,a]=curve(u,[[0,320,293,0],[.25,317,285,23],[.5,317,280,36],[.8,318,282,64],[1,319,280,73]])
   g.drawImage(plate('point',h=>{
     sprite(h,218)
     crop(h,'M255 237L277 239L282 268L295 275L306 296L308 303L279 306L254 290Z',219,2,-1,true)
     crop(h,'M290 271Q315 267 328 284Q342 305 325 309Q311 314 297 302Z',219,1,6)
   }),0,0,480,720)
   if(u<.47){
     bone(g,218,lowArm,320,293,x,y,a)
     const r=a*radians
     bone(g,218,fist,300,290,x-20*Math.cos(r)-a*.18+3*Math.sin(r),y-20*Math.sin(r)-3*Math.cos(r)-a*.26,-.35*a)
   }else{
     bone(g,219,raised,319,280,x,y+13*(1-span(u,.49,.91)),(a-73)*.90)
   }
 }
 const hanging='M145 299Q148 278 180 277Q211 288 192 314L180 324L164 327L153 333L148 333L134 348L116 360L102 366L96 360L103 349L117 333L105 335L101 331L128 319L139 317Z'
 const middle='M148 296Q153 274 180 277L192 285L210 291L214 297L221 297L229 292L250 298L253 302L245 304L237 302L242 305L268 314L273 317L271 322L267 325L250 324L238 327L227 326L213 319L208 322L190 326Q169 335 151 305Z'
 const heart='M150 298Q159 273 184 280L193 281L202 267L214 260L217 262L212 273L223 272L244 261L250 262L254 266L240 282L229 292L208 303L204 309L195 320Q144 331 150 298Z'
 function across(g,u){
   g.drawImage(plate('across',h=>{
     sprite(h,275)
     crop(h,'M191 291L224 282L275 291L280 338L191 336Z',274,0,0,true)
   }),0,0,480,720)
   const [x,y,a]=curve(u,[[0,174,302,136],[.28,172,304,113],[.5,170,304,75],[.74,171,302,36],[1,174,300,11]])
   if(u<.52)bone(g,274,hanging,174,302,x,y,a-136)
   else bone(g,275,middle,174,300,x,y,a-11)
 }
 function chest(g,u){
   const [x,y,a]=curve(u,[[0,174,300,11],[.55,170,301,-6],[1,170,303,-25]])
   g.drawImage(plate('chest',h=>{
     sprite(h,277)
     crop(h,'M186 290L218 284L272 292L278 338L187 334Z',274,0,-3,true)
   }),0,0,480,720)
   if(u<.5)bone(g,277,middle,174,300,x,y,a-11)
   else bone(g,278,heart,170,303,x,y,a+25)
 }
 const released='M324 265Q341 276 330 294L323 301L301 300L289 293L292 280L282 286L272 293L264 291L260 288L255 282L257 276L270 263L289 259L301 265Q311 254 324 265Z'
 function lower(g,u){
   const [x,y,r]=curve(u,[[0,318,278,0],[.38,318,281,-19],[.62,319,282,-32],[1,317,283,-60]])
   g.drawImage(plate('lower',h=>{
     sprite(h,227)
     crop(h,'M251 255L290 256L299 262L306 283L277 300L248 293Z',219,1,0,true)
   }),0,0,480,720)
   if(u<.42)bone(g,219,raised,319,280,x-3,y+11*span(u,.08,.46),r*1.3)
   else bone(g,227,released,317,283,x,y-10*(1-span(u,.45,.7)),(r+60)*.97)
 }
 const highR='M247 209L269 204L280 205L303 216Q315 217 316 229Q340 232 340 256L335 270Q305 276 297 252L296 232L277 231L261 237L257 233L250 230L245 225L243 214Z'
 function gather(g,u){
   const [x,y,r]=curve(u,[[0,176,283,105],[.32,174,283,85],[.65,174,278,30],[1,173,273,0]])
   const [a,b,q]=curve(u,[[0,321,254,0],[.34,324,257,-29],[.7,329,262,-74],[1,334,264,-105]])
   g.drawImage(plate('gather',h=>{
     sprite(h,245)
     crop(h,'M198 255L226 251L266 254L266 285L198 283Z',244,2,2,true)
     crop(h,'M302 272L322 269L324 289L313 324L283 324L280 287Z',244,2,2,true)
     crop(h,'M176 256Q187 250 204 262L204 279L185 286Z',245,17,1)
   }),0,0,480,720)
   if(u<.48)bone(g,244,downL,176,283,x,y,r-105)
   else bone(g,247,tuckL,173,273,x-3,y-3,r)
   if(u<.48)bone(g,244,highR,321,254,a,b,q)
   else bone(g,247,tuckR,334,264,a-4,b-3,q+105)
 }
 // Leave the bow before pointing, then let the fingers curl on the way back.
 const collar='M277 184L289 179L304 179L320 198L323 201L337 206Q341 212 335 220L339 237L331 252Q337 266 318 278L308 272L314 259L305 240L304 229L308 222L302 209L314 208L300 196L294 194L286 201L282 197L284 188L278 188Z'
 const loose='M257 273L264 264L277 252Q294 241 302 249L315 249Q338 251 340 275Q338 298 309 289L295 273L290 268L276 286L260 296L258 291L262 276L257 277Z'
 function prepare(g,u,from){
   const [x,y,a]=curve(u,[[0,322,257,0],[.26,322,260,-17],[.51,321,264,-46],[.8,320,268,-78],[1,320,271,-93]])
   // Lead with the hand. Keep the opposite shoulder in its old pose
   // until the wrist clears the bow. The two gestures have distinct exits.
   g.save()
   const lean=u<.52?-.5*span(u,0,.52):.5*(1-span(u,.52,1))
   g.translate(240,674);g.rotate(lean*radians);g.translate(-240,-674)
   if(u<.52){
     g.drawImage(plate('collar',h=>{
       sprite(h,211)
       crop(h,'M272 177Q292 171 318 160L381 161L409 248L345 256L322 244L298 218L274 201Z',212,5,-1,true)
     }),0,0,480,720)
   }else if(from===236){
     g.drawImage(plate('relaxed',h=>{
       sprite(h,236)
       crop(h,'M253 275L294 260L307 270L303 309L277 327L253 326Z',211,-6,0,true)
       crop(h,'M297 271Q315 266 323 278L318 295L302 303Z',236,-11,0)
     }),0,0,480,720)
   }else g.drawImage(plate('prepare',h=>{
     sprite(h,212)
     crop(h,'M255 270L268 244L301 244L309 264L298 281L280 298L251 300Z',211,-5,-1,true)
     crop(h,'M291 259Q309 245 322 257L331 266Q329 290 302 286Z',212,-18,0)
   }),0,0,480,720)
   g.restore()
   if(u<.22)bone(g,211,collar,322,257,x,y,a)
   else if(u<.63)bone(g,244,highR,321,254,x,y,a+28)
   else if(from===236)bone(g,236,'M261 284L289 267L300 267L308 262Q344 259 338 293L325 306L302 302L296 296L268 322L258 318L261 301L272 287L263 291Z',320,281,x-7*(1-span(u,.64,1)),y-6+15*span(u,.63,1),(a+93)*1.4)
   else bone(g,212,loose,320,271,x-6*(1-span(u,.65,1)),y-7*(1-span(u,.65,1)),a+93)
 }
 const wrist='M145 289Q159 265 186 278Q195 300 180 317L162 330L143 330L133 329L116 350L107 362L90 372L78 369L97 341L85 342L83 336L107 319L124 312L128 297L142 293Z'
 function enter(g,u){
   const t=ease(u)
   g.drawImage(plate('enter',h=>{
     sprite(h,242)
     crop(h,'M237 208L270 193L319 218L314 240L253 242Z',245,-3,0,true)
     crop(h,'M129 298L166 300L183 324L162 367L134 378L90 376L106 327Z',245,0,0,true)
   }),0,0,480,720)
   bone(g,241,wrist,166,296,166-2*t,296-9*t,-39*t)
   if(u<.45)bone(g,211,collar,322,257,322,257,-33*t)
   else bone(g,244,highR,321,254,321,254,34*(1-t))
 }
 return {spread,sprite,point,lower,across,chest,gather,prepare,enter}
}
module.exports={bind}
