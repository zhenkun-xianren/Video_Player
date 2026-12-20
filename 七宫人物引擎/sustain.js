// B: keep the gesture's contact key while elapsed time and secondary
// motion continue. The solver sees a bounded history, even on a long turn.
;(function(global){
'use strict'
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x))
const ease=x=>{const t=clamp(x);return t*t*t*(10+t*(-15+6*t))}
const pulse=(t,a,b,c)=>ease((t-a)/(b-a))*(1-ease((t-b)/(c-b)))
// Avoid a periodic nod. A single adjustment transfers weight, and a
// quieter change in gaze precedes the next head/shoulder response.
function adjust(p,id,t,gain,limits){
 const listening=id==='listen'
 const enter=ease(t/.55)
 const relax=ease((t-.11)/.83)
 const drift=enter*(.56*Math.sin(.91*t-.65)+.44*Math.sin(1.53*t+.14))
 const look=listening?pulse(t,.63,.94,1.77):pulse(t,.35,.78,2.32)
 const shift=listening?pulse(t,.84,1.38,2.52):pulse(t,.57,1.18,2.79)
 const rest=ease((t-1.91)/1.35)
 const settle=listening?pulse(t,.07,.47,1.15):pulse(t,1.88,2.61,3.88)
 const add=(key,x)=>{p[key]=clamp(p[key]+gain*x,...limits[key])}
 if(listening){
   add('tilt',-1.15*relax-1.63*shift+.44*drift+.97*rest)
   add('lean',-1.3*relax-1.08*shift+.43*drift+.67*rest)
   add('turn',.94*shift+.42*drift)
   add('bow',1.14*settle-.62*shift+.38*drift)
   add('clavL',.62*relax+.34*shift-.18*drift)
   add('clavR',-.41*settle-.28*shift)
   add('weight',.49*shift+.34*drift)
   add('roll',.46*shift-.17*drift)
   add('drop',.46*settle-.18*drift)
   add('palmTurnL',-6.4*relax+1.8*drift+2.2*rest)
   add('fanL',-.082*relax+.03*drift)
   add('ringBendL',.033*relax+.011*drift)
   add('littleBendL',.055*relax+.02*drift)
   p.focus[3]+=gain*(.11*look+.04*drift)
   p.focus[4]-=gain*(.096*look+.029*drift)
 }else{
   add('tilt',2.1*shift+.76*relax+.41*drift-.55*settle)
   add('turn',-1.26*shift-.52*relax+.38*drift)
   add('lean',1.58*shift+.70*relax+.46*drift)
   add('bow',.94*shift-.76*settle+.26*drift)
   add('weight',-.83*shift+.31*drift)
   add('roll',-.53*shift+.22*settle)
   add('clavL',.39*shift-.15*drift)
   add('clavR',-.45*shift+.12*drift)
   add('drop',.35*shift-.23*settle)
   add('palmTurnL',-3.2*shift+1.42*drift)
   add('palmTurn',2.1*relax-1.45*drift)
   add('middleBendL',.032*shift)
   add('ringBendL',.044*shift+.014*drift)
   add('littleBendL',.028*shift+.013*drift)
   p.focus[3]+=gain*(-.36*look+.11*settle+.052*drift)
   p.focus[4]+=gain*(.22*look-.10*settle+.061*drift)
 }
}
// Four rows suffice for interpolation plus the two historical samples
// needed to seed an interruption. Never use animation-frame wall time.
function follow(hz,tracks,first,prior,step,at){
 const rows=[first],h=1/hz
 let last=0
 const integrate=step({origin:first,prev:prior,dt:h})
 return (p,seconds)=>{
   const frame=seconds*hz,i=Math.floor(frame),u=frame-i
   if(i<last-3)throw Error('Sustained pose history underrun')
   while(last<i+1){
     last++
     rows[last%4]=integrate(at(last*h))
   }
   const a=rows[i%4],b=rows[(i+1)%4]
   if(a.curlOrder)p.curlOrder=(u>1-1e-7?b:a).curlOrder
   for(const key of tracks)p[key]=a[key].map((v,j)=>v+u*(b[key][j]-v))
   return p
 }
}
const api={adjust,follow}
if(typeof module==='object')module.exports=api
else global.QigongSustain=api
})(globalThis)
