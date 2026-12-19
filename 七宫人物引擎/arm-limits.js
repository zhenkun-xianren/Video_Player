// Limits for the B illustration in projected rig space, in degrees.
// Both arms use the same outward-positive frame. Values describe this
// drawing and its bind pose, not anatomical ranges in three dimensions.
;(function(global){
'use strict'
const rad=Math.PI/180
const clamp=(x,lo=0,hi=1)=>Math.min(hi,Math.max(lo,x))
const smooth=x=>(x=clamp(x),x*x*(3-2*x))
const wrap=x=>x-360*Math.floor((x+180)/360)
const bearing=(a,b)=>Math.atan2(b[1]-a[1],b[0]-a[0])/rad
const distance=(a,b)=>Math.hypot(b[0]-a[0],b[1]-a[1])
const ranges={shoulder:[-60,144],elbow:[0,170],wrist:[-42,42]}
const labels={shoulder:'肩',elbow:'肘',wrist:'腕'}
// The transition is tangent to the identity at entry, flat at the stop.
function stop(x,min,max,w){
 if(x<=min-w)return min
 if(x<min+w)return min+(x-min+w)**2/(4*w)
 if(x>=max+w)return max
 if(x>max-w)return max-(max+w-x)**2/(4*w)
 return x
}
function rotate(point,origin,angle){
 const x=point[0]-origin[0],y=point[1]-origin[1]
 const c=Math.cos(angle*rad),s=Math.sin(angle*rad)
 point[0]=origin[0]+c*x-s*y
 point[1]=origin[1]+s*x+c*y
}
// The wrist can legitimately project across the upper arm when a hand
// is on the chest or supports the other elbow. Keep that continuous
// branch only while a close contact owns it. A free hand cannot use it.
function projected(side,p,contacts,shoulder,wrist,reach){
 const support=side==='R'?p.Bbrace:p.Bchin
 let local=0
 for(const c of contacts)if(!c.spatial&&c.hand===side)local+=c.amount
 const near=smooth((74-distance(shoulder,wrist))/34)
 const inward=smooth((10+(side==='R'?1:-1)*(wrist[0]-shoulder[0]))/20)
 const crossing=clamp((support||0)*2.5)*(side==='R'?Math.max(inward,near):near)
 return (1-reach)*Math.max(crossing*(side==='R'?82:25),clamp(local*2)*near*23)
}
// Apply after the final anchor solve and before skinning, cuff, cloth
// and hair. Swing downstream joints around their actual pivots so the
// projected link lengths cannot change. The caller rebuilds the hand
// matrix and remeasures contacts if the result needed correction.
function solve(side,p,contacts,shoulder,elbow,wrist,angle,torso,bend,plan){
 const s=side==='R'?1:-1
 const upper=bearing(shoulder,elbow),lower=bearing(elbow,wrist)
 const lift=wrap(s*(upper-90-torso))
 // Unwrap using the requested forearm direction, not the previous
 // frame. A backwards elbow stays on the same branch during a seek.
 const reference=plan?plan.foreDegrees:side==='R'?bend+360:bend
 const fore=reference+wrap(lower-reference)
 const fold=s*(fore-90-torso)-lift
 const flex=wrap(s*(angle-90-lower))
 const extra=projected(side,p,contacts,shoulder,wrist,plan?.amount||0)
 const free=side==='R'?p.Boffer+p.Bwave:p.Bshow
 const open=smooth((free-.35)/.65)*(1-(plan?.amount||0))
 // Let a reachable pin settle exactly. Fade the braking margin on
 // approach while keeping the actual anatomical stops at full strength.
 const margin=1-smooth(((plan?.amount||0)-.72)/.28)
 const a=stop(lift,...ranges.shoulder,2*margin)
 // A free forearm can arrive fast. Brake over a wider arc on the
 // folded side while retaining the small extension margin at zero.
 const width=fold>90 ? .6+13*open : .6
 const b=stop(fold,ranges.elbow[0],ranges.elbow[1]+extra-22*open,width*margin)
 const c=stop(flex,...ranges.wrist,3*margin)
 const changes=[]
 const log=(key,before,after)=>{
   if(Math.abs(before-after)>1e-7)changes.push({side,key,before,after})
 }
 log('shoulder',lift,a);log('elbow',fold,b);log('wrist',flex,c)
 const da=s*(a-lift),db=s*(b-fold),dc=s*(c-flex)
 if(da){rotate(wrist,shoulder,da);rotate(elbow,shoulder,da)}
 if(db)rotate(wrist,elbow,db)
 return {shoulder:a,elbow:b,maxElbow:ranges.elbow[1]+extra-22*open,wrist:c,angle:angle+da+db+dc,changes,projected:extra>0}
}
function describe(change){
 const {side,key,before,after}=change
 const pretty=x=>Math.round(x*10)/10+'°'
 return (side==='R'?'右':'左')+labels[key]+' '+pretty(before)+' → '+pretty(after)
}
const api={ranges,solve,describe}
if(typeof module==='object')module.exports=api
else global.QigongArmLimits=api
})(globalThis)
