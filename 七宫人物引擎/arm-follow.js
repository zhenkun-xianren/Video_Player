// Passive motion for a hanging arm. All samples belong to the rig clock,
// including the previous socket position and each hinge's velocity.
;(function(global){
'use strict'
const rad=Math.PI/180
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x))
const ease=x=>(x=clamp(x),x*x*(3-2*x))

// Project shoulder travel onto the tangent to the hanging chain. At rest
// the forearm is farther from the body than the elbow. Integrating the
// driver before constraints avoids feeding the secondary deflection back
// into the next shoulder measurement.
function simulator(spec,hz,seed){
 const [x,y]=spec.start,[wx,wy]=spec.wrist
 const ratio=(wx-x)/(wy-y),h=1/hz
 const rates=[33,26,22,24,26],decay=rates.map(w=>Math.exp(-w*h))
 let row=seed?.origin.armFlow
 return q=>{
   const [a,b,c,d,dx,dy]=q.torso
   const socket=a*x+c*y+dx-ratio*(b*x+d*y+dy+clamp(.76*q.pose.clavL,-5,5))
   if(!row)return row=[socket,...Array(2*rates.length).fill(0)]
   const next=[socket]
   // Limit the impulse before filtering. The elbow reacts first, the
   // wrist and the two finger groups continue after the socket stops.
   let goal=Math.tanh((socket-row[0])*hz/38)
   for(let i=0;i<rates.length;i++){
     const w=rates[i],k=i*2+1,z=row[k]-goal,v=row[k+1],u=v+w*z
     next.push(goal+(z+u*h)*decay[i],(v-w*u*h)*decay[i])
     goal=next[k]
   }
   row=next
   return row
 }
}
// Fade out ahead of a raised arm, depth instruction, manual override or
// hand target. The other arm on Daily B is already holding the scarf.
function response(model,p,side,raised){
 if(!p.armFlow||side!=='L')return
 let control=Math.max(raised,p.poseArmL||0,p.armDepthL||0,p.bManual||0)
 for(const b of model.scarfB.bindings)if(b.hand===side)control=Math.max(control,p[b.channel]||0)
 const gain=(p.armGain??1)*(1-ease(control/.46))*(1-.58*(p.Bchat||0))
 if(!gain)return
 const [,upper,,fore,,hand,,near,,far]=p.armFlow
 const [lift,fall]=p.armBreath||[0,0]
 const u=gain*(2.9*upper+.48*lift)
 const f=gain*(2.6*fore+.46*fall)
 const w=gain*(8.8*hand+1.8*fall)
 const curl=gain*(near+.25*fall),tip=gain*(far+.23*fall)
 const add=(key,delta)=>{p[key]=clamp(p[key]+delta,...model.limits[key])}
 add('palmTurnL',gain*(15*hand+3*fall))
 add('palmPitchL',gain*(3.5*fore+.9*lift))
 add('fanL',-.064*tip)
 add('thumbBendL',.028*curl)
 add('indexBendL',.045*curl)
 add('middleBendL',.072*curl)
 add('ringBendL',.10*tip)
 add('littleBendL',.13*tip)
 return {upper:u,fore:f,wrist:w}
}
// Swing about the two pivots, never translate a detached hand or scale
// its artwork. Elbow limits, avoidance and cuff fitting run afterwards.
function swing(delta,origin,e,wrist){
 const x=e[0]-origin[0],y=e[1]-origin[1],a=delta.upper*rad
 const u=wrist[0]-e[0],v=wrist[1]-e[1],b=a+delta.fore*rad
 e[0]=origin[0]+x*Math.cos(a)-y*Math.sin(a)
 e[1]=origin[1]+x*Math.sin(a)+y*Math.cos(a)
 wrist[0]=e[0]+u*Math.cos(b)-v*Math.sin(b)
 wrist[1]=e[1]+u*Math.sin(b)+v*Math.cos(b)
}
const api={simulator,response,swing}
if(typeof module==='object')module.exports=api
else global.QigongArmFollow=api
})(globalThis)
