// Expressions are evaluated in portrait coordinates, on the original head.
// Each gesture has independent beats for the gaze, brows, cheeks and lips.
// The pose and phoneme clocks are never altered by these tracks.
;(function(global){
'use strict'
const clamp=(x,a=0,b=1)=>Math.min(b,Math.max(a,x))
function ramp(x,a,b){const u=clamp((x-a)/(b-a));return u*u*u*(10+u*(-15+u*6))}
const bell=(x,a,b,c)=>ramp(x,a,b)*(1-ramp(x,b,c))
const rest=[0,0,0,0,0,0]
// Listen, ponder, greet, brow lift, compression, catchlight. A reaction
// starts in the eyes, then the lips follow. During a long recording the
// hand stays put but the reaction can still soften and refocus.
function at(action,t,held=0){
 for(const [start,key] of action.parts){
   const ear=key==='listen',chin=key==='ponder',wave=key==='waveBody'
   if(!ear&&!chin&&!wave)continue
   const d=ear?2.36:chin?3.28:action.parts.some(x=>x[1]==='helloNod')?action.duration:3.48
   const u=t-start
   if(u<=0||u>=d)continue
   const age=u+held,release=1-ramp(u,d-(ear ? .64 : chin ? .76 : .64),d)
   const easeIn=(lo,hi)=>ramp(u,lo,hi)*release
   const late=ramp(age,1.08,2.02)
   if(ear){
     const notice=bell(age,.015,.37,1.09),agree=bell(age,.88,1.45,2.22)
     const attention=.5-.3*Math.cos(age*2.06)-.2*Math.cos(age*3.56)
     const lift=clamp(.40+.58*notice+.21*agree+late*(attention-.5)*.49)
     return [easeIn(.09,.51),0,0,easeIn(0,.25)*lift,easeIn(.17,.53)*(.55+.4*notice-.34*agree+late*(attention-.5)*.43),easeIn(.04,.4)*(.40+.45*notice+.12*agree)]
   }
   if(chin){
     const search=bell(age,0,.34,1.05),consider=bell(age,.54,1.09,1.94)
     const revise=late*(.5+.29*Math.cos(age*2.65)+.21*Math.sin(age*1.11))
     return [0,easeIn(.13,.57),0,easeIn(.015,.3)*(.33+.61*search+.39*revise),
       easeIn(.21,.66)*(.52+.46*consider-.23*revise),easeIn(.09,.5)*(.23+.19*search+.14*revise)]
   }
   const welcome=bell(age,.02,.48,1.32),accent=bell(age,1.15,1.71,2.55)
   const smile=clamp(.74+.21*welcome+.22*accent+.14*bell(age,2.22,2.72,3.46))
   return [0,0,easeIn(.065,.49)*smile,easeIn(0,.29)*(.5+.43*welcome+.28*accent),
     easeIn(.15,.64)*(.5+.32*accent),easeIn(0,.36)*(.66+.31*welcome+.22*accent)]
 }
 return rest.slice()
}
// A spoken welcome may precede the hand wave. It has its own end
// time so both the first consonant and the release keep their timing.
function welcome(age,duration){
 const a=ramp(age,0,.24)*(1-ramp(age,duration-.34,duration))
 return [0,0,.84*ramp(age,.01,.32)*a,.76*a,.63*a,.78*a]
}
function incoming(action){return !!action.expression||action.parts.some(([,key])=>['listen','ponder','waveBody'].includes(key))}
// Source velocity at an interruption is measured on the same step used by
// the body solver. Stop the eyes a little earlier than the mouth.
function transition(p,blend,t){
 const prior=blend.prior.face||rest,src=blend.origin.face||rest
 p.face=p.face.map((v,i)=>{
   const span=blend.toFace?(i<3 ? .52 : .36):(i<3 ? .31 : .24)
   if(t>=span)return v
   const u=t/span,travel=clamp((src[i]-prior[i])*span/blend.dt,-2.8*src[i],2.8*(1-src[i]))
   // While both expressions are active, carry the source past the
   // destination's anticipation. Do not visit a neutral smile in between.
   const start=blend.toFace&&i<3 ? .19 : 0
   const w=ramp(u,start,1)
   return clamp(src[i]+travel*u*(1-u)**3+(v-src[i])*w)
 })
}
// Encode all three rest shapes in the mouth atlas key. The original
// aperture occupies the low 12 bits, including its closed frame.
function mouth(p){
 if(!p.face)return 0
 const [a,b,c,,press]=p.face
 const q=x=>Math.round(64*clamp(x))
 return q(a*(.47+.53*press))+65*(q(b*(.74+.26*press))+65*q(c))
}
function shapes(id){
 return [(id%65)/64,(Math.floor(id/65)%65)/64,Math.floor(id/4225)/64]
}
function eyeKey(p,gaze){
 const f=p.face
 if(!f||!f.some(x=>x>.001))return ''
 return f.concat(gaze).map(n=>Math.round(n*64)).join(',')
}
// These small details share the blink surface. No face swap, and no
// second outline across a blinking eye. Work in the sloped iris axes.
function eyes(g,p,gaze){
 const [a,b,c,lift,press,light]=p.face
 const awake=1-ramp(p.lid||0,.06,.74),energy=clamp(a+b+c+.5*lift)
 function glow(x,y,w,h,color,opacity){
   if(opacity<.002)return
   g.save();g.translate(x,y);g.scale(w,h)
   const gradient=g.createRadialGradient(0,0,0,0,0,1)
   gradient.addColorStop(0,'rgba('+color+','+opacity+')')
   gradient.addColorStop(.55,'rgba('+color+','+opacity*.56+')')
   gradient.addColorStop(1,'rgba('+color+',0)')
   g.fillStyle=gradient;g.fillRect(-1,-1,2,2);g.restore()
 }
 for(const side of [-1,1]){
   const right=side>0
   g.save();g.translate(right?259.6:221.7,right?109:120.5);g.rotate(-.2985)
   // Blush stays below the orbit. The original heart mark remains intact.
   glow(-side*2,10.1,8.3,4.4,'243,98,109',.4*c+.04*a)
   glow(-side*4,9.35,4.8,1.85,'255,185,165',.18*c)
   // The brows change inclination independently. Taper both ends and
   // keep the strokes clear of the fringe and upper eyelash.
   g.save();g.scale(side,1)
   const inner=-9.3-2.5*lift+.55*b*press-side*1.25*b
   const outer=-10.15-1.8*lift+1.5*b+side*1.14*b
   const peak=(inner+outer)*.5-2.98-1.85*a-1.28*c+1.05*b
   const start=right?-9.7:-6.9,end=right?5.1:5.9
   g.globalAlpha=.52*energy
   g.beginPath();g.moveTo(start,inner)
   g.quadraticCurveTo(-2.8,peak,end,outer+.62)
   g.quadraticCurveTo(-2,peak+2.71,start+.52,inner+1.02)
   g.quadraticCurveTo(start-.26,inner+.76,start,inner)
   const ink=g.createLinearGradient(start,0,end,0)
   ink.addColorStop(0,'rgba(117,52,58,.48)');ink.addColorStop(.26,'#893f49')
   ink.addColorStop(.75,'rgba(145,66,74,.78)');ink.addColorStop(1,'rgba(149,72,77,0)')
   g.fillStyle=ink;g.fill();g.restore()
   if(awake>0){
     const x=(right?-.65:2.0)+2.38*gaze[0],y=.22+1.45*gaze[1]
     const shine=clamp(.17*energy+.92*light)*awake
     glow(x,y+2.74,3.85,1.78,'179,196,239',.44*shine)
     glow(x-1.24,y-1.24,1.94,1.74,'255,235,223',.85*shine)
     glow(x-1.42,y-1.31,.99,.91,'255,254,240',.96*shine)
     glow(x+1.83,y+1.54,.93,.87,'255,253,237',.83*shine)
   }
   g.restore()
 }
}
const api={at,incoming,welcome,transition,mouth,shapes,eyeKey,eyes}
if(typeof module==='object')module.exports=api
else global.QigongFacial=api
})(globalThis)
