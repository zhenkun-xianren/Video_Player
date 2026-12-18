// The time track is independent of playback rate, rendering and seeking.
;(function(global){
'use strict'
const faceRig=typeof module==='object'?require('./facial.js'):global.QigongFacial
const clamp=x=>Math.min(1,Math.max(0,x))
function ease(x){x=clamp(x);return x*x*(3-2*x)}
const targets=[[0,0],[.52,0],[1,0],[.75,1]]
function validate(seq){
 if(!Array.isArray(seq)||seq.length<2||seq[0][0]!==0||seq.some(([at,id],i)=>
   !Number.isFinite(at)||!Number.isInteger(id)||!targets[id]||i&&at<=seq[i-1][0]))throw Error('口型时序无效')
}
// Interpolate across the *boundary* between vowel holds. The last timestamp
// is the loop end; the last actual vowel is the penultimate entry.
function vowel(seq,t){
 const last=seq.length-1,period=seq[last][0],phase=((t+.042)%period+period)%period
 let k=last-1
 while(k>0&&seq[k][0]>phase)k--
 const [start,id]=seq[k],prev=targets[seq[k?k-1:last-1][1]]
 const u=ease((phase-start)/Math.min(.097,seq[k+1][0]-start))
 return targets[id].map((x,i)=>prev[i]+(x-prev[i])*u)
}
function sample(seq,t,end=Infinity){
 const line=Number.isFinite(end)
 if(line&&(t<=0||t>=end))return [0,0,0]
 // Let go of the last syllable without starting the next one during release.
 const time=Math.min(t,Math.max(0,end-.123))
 const gate=(line?ease(t/.085):1)*ease((end-t)/.14)
 const [open,round]=vowel(seq,time)
 // The mandible carries less of the fast articulation than the lower lip.
 const jaw=.18*open+.52*vowel(seq,time-.026)[0]+.30*vowel(seq,time-.054)[0]
 return [gate*open,gate*round,gate*jaw]
}
function transition(p,blend,t){
 if(t>=.17)return
 p.voice=p.voice.map((goal,i)=>{
   const u=clamp(t/(i===2?.17:.145)),start=blend.origin.voice[i]
   const delta=(start-blend.prior.voice[i])/blend.dt
   const carry=Math.max(-3*start,Math.min(3*(1-start),delta*.12))
   return clamp(start+(goal-start)*ease(u)+carry*u*(1-u)**3)
 })
}
// One mouth surface, one UV frame. Never draw two mouth silhouettes together.
const cache=new WeakMap(),levels=72,stride=33
function index(p){
 const [open,round]=p.voice||targets[p.mouth||0],n=Math.round(clamp(open)*levels)
 return 4096*faceRig.mouth(p)+(n?n*stride+Math.round(clamp(round)*(stride-1)):0)
}
function palette(images,canvas){
 // Read pigment from inside the artist's original three mouth shapes.
 const el=canvas(54,45),g=el.getContext('2d',{willReadFrequently:true})
 return [1,2,3].map(i=>{
   g.clearRect(0,0,54,45);g.drawImage(images['mouth'+i],0,0,54,45)
   function ink(u,v){
     const x=Math.floor((18+.956*u+.294*v)*1.5),y=Math.floor((17-.294*u+.956*v)*1.5)
     return Array.from(g.getImageData(x,y,1,1).data.slice(0,3))
   }
   const x=[0,-1.3,0,.8][i]
   return [ink(x,i===1?-3.5:-1.5),ink(x,i===1?0:2.5),ink(i===3?-1.6:i===1?-5:-4,i===1?-3.3:-2)]
 })
}
function frame(images,p,canvas){
 let store=cache.get(images)
 if(!store){store={inks:palette(images,canvas),tiles:new Map()};cache.set(images,store)}
 const {tiles,inks}=store,id=index(p)
 if(tiles.has(id))return tiles.get(id)
 const sound=id%4096
 const a=Math.floor(sound/stride)/levels,r=(sound%stride)/(stride-1)
 const [listen,think,greet]=faceRig.shapes(Math.floor(id/4096))
 const strength=clamp(listen+think+greet)
 const inksOn=ease(strength/.54)
 const hush=1-ease((a-.01)/.56)
 const expression=hush*inksOn
 const scale=3,w=36*scale,h=30*scale,el=canvas(w,h),g=el.getContext('2d')
 const pic=g.createImageData(w,h),pixels=pic.data
 const deep=ease((a-.45)/.52)
 const width=6.63+1.41*deep-2.59*r
 const lerp=(x,y,u)=>x+(y-x)*u
 const [shade,light,edge]=inks[0].map((row,j)=>row.map((c,k)=>lerp(lerp(c,inks[1][j][k],deep),inks[2][j][k],r)))
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const dx=(x+.5)/scale-18,dy=(y+.5)/scale-17
   const u=dx*.956-dy*.294,v=dy*.956+dx*.294
   // Feather only the narrow region containing the painted resting smile.
   const alpha=(1-(1-ease(a/.18))*(1-inksOn))*ease((12.3-Math.abs(u))/(3.1-.4*inksOn))*ease((8.2-Math.abs(v))/3.2)
   if(!alpha)continue
   // A shallow upper arc and a deeper elliptical lower arc share a
   // vertical tangent at each corner. Measure the edge in radial space
   // so the feather also wraps around the sides of the mouth.
   // The original vowels take priority as the mouth opens. In a pause
   // the same curve forms an attentive aperture, pursed lip or smile.
   const half=width+hush*(-3.12*listen-1.72*think+2.82*greet)
   const U=u+2.35*think*hush
   const s=Math.abs(U)/half,arch=Math.min(1,s*s)
   const dip=.57*deep*(1-r)*Math.exp(-arch*7)
   const slope=U/half
   const curl=listen*(.85*arch-.25)+think*(-1.03+1.68*arch+.89*slope-.25*Math.sin(slope*5))
     +greet*(1.21-3.17*arch)
   const seam=lerp(.93-1.03*arch,-1.61,a)+.88*r+hush*curl
   const upper=v<seam
   const softness=listen*(upper?2.29:3.07)+.49*think+greet*(upper ? .52:1.12)
   const height=Math.max(.05,a*(upper?3.72+1.42*r-dip:6.93-1.23*r)+hush*softness)
   const power=upper?5.2-2.5*r-2.6*hush*listen:2.12
   const signed=(v-seam)/height,radial=Math.sqrt(s**power+signed*signed)
   const standard=(1-radial)*lerp(height,width*2/power,clamp(arch))
   const lip=height*Math.sqrt(1-Math.min(1,s**power))-Math.abs(v-seam)
   const rounded=lip-Math.max(0,s-1)*half
   const distance=lerp(standard,rounded,strength?hush:0)
   const cover=p.scarfB?ease((distance+.82)/1.54):ease((distance+1.54)/2.85)
   const tongue=ease((signed+.025+.05*u/width)*2.95)
   const rim=1-ease((distance+.4)/2.43)
   const fade=ease((v+4)/10),side=ease((u+7)/14)
   const skin=[248+3*side,211+10*side-7*fade,192+11*side-10*fade]
   const offset=(y*w+x)*4
   // Keep the warmer lower surface and the shadow under the left
   // corner in the same local coordinates while the opening changes.
   const shadow=ease((s-.18)/.68)*(u<0?.86:.57)*ease((.58-signed)/.72)
   const tint=deep*(.10+.10*tongue)
   for(let j=0;j<3;j++){
     const tone=lerp(shade[j],light[j],tongue)
     const warmth=deep*[3,1,-4][j]
     const pigment=lerp(lerp(tone,skin[j],tint),edge[j],clamp(rim*.15+shadow))+warmth
     const lipTint=lerp(pigment,(p.scarfB?[117,46,55]:[151,67,71])[j],expression*(.3*listen+.79*think+.58*greet))
     const highlight=Math.exp(-((s-.18)**2)*2-((v-3.64)**2)*1.5)*expression*.32
     pixels[offset+j]=lerp(lerp(skin[j],[255,247,224][j],highlight),lipTint,cover)
   }
   pixels[offset+3]=255*alpha
 }
 // Match the soft painted outline, including at the two lip corners.
 // Filter only the fully covered interior so no black leaks across alpha.
 for(const step of (p.scarfB?[]:[4,4*w])){
   const src=pixels.slice()
   for(let i=0;i<pixels.length;i+=4){
     if(src[i+3]===0||src[i+3]!==src[i+3-4*step]||src[i+3]!==src[i+3+4*step])continue
     for(let k=i;k<i+3;k++)pixels[k]=(6*src[k]+4*(src[k-2*step]+src[k+2*step])+src[k-4*step]+src[k+4*step])/16
   }
 }
 g.putImageData(pic,0,0)
 if(tiles.size>=128)tiles.delete(tiles.keys().next().value)
 tiles.set(id,el)
 return el
}
const api={validate,sample,transition,index,frame}
if(typeof module==='object')module.exports=api
else global.QigongSpeech=api
})(globalThis)
