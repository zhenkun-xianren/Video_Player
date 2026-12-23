// Daily B. Plan preparatory weight shifts and follow-through from the
// actual motion after delays and layer retiming. No action names here.
;(function(global){
'use strict'
const unit=x=>Math.min(1,Math.max(0,x))
const ease=x=>(x=unit(x),x*x*x*(10-15*x+6*x*x))
const zero=()=>[0,0,0,0,0,0]
// In portrait space: chest angle, rib shortening, lumbar angle, pelvic
// roll, horizontal support shift, vertical knee yield. L is screen right.
const arm=side=>[-1.55*side,1.55,.54*side,.88*side,-3.25*side,2.25]
const axes=[arm(-1),arm(1),[-2.15,0,.64,.78,-3.45,1.05],[0,-2.9,0,0,0,-1.05]]
const limit=[2.2,3.3,1,1.1,3.8,2.55]
function signals(p,neutral){
 function side(s,upper,gestures){
   const k='raiseArm'+s,m=p['poseArm'+s]||0
   const lift=(p[k]-(neutral[k]??0))/48
   const mapped=Math.max(...gestures,Math.abs(upper)/100)
   return (1-m)*mapped+(m?m*lift:0)
 }
 return [side('R',p.upper,[p.Bwave,p.Boffer,p.Bbrace]),
   side('L',p.upperL,[p.Bear,p.Bshow,p.Bchin]),
   (p.orient||0)+p.turn/10,(p.incline||0)+p.bow/13]
}
// Collapse each monotone run into one stroke. Intermediate keys, short
// pauses and small oscillations of a held hand should not cause bobs.
function strokes(rows,col,h){
 const out=[]
 let start=0,last=0,dir=0
 function close(){
   if(dir)out.push({start,last,delta:rows[last].v[col]-rows[start].v[col]})
 }
 for(let i=1;i<rows.length;i++){
   const dv=rows[i].v[col]-rows[i-1].v[col]
   if(Math.abs(dv)<.055*h)continue
   if(dir!==Math.sign(dv)||(i-last)*h>.15){
     close()
     start=i-1
     dir=Math.sign(dv)
   }
   last=i
 }
 close()
 return out
}
function plan(action,sample,neutral){
 const n=Math.max(2,Math.ceil(action.duration*30)),h=action.duration/n
 const rows=Array.from({length:n+1},(_,i)=>{
   const p=sample(i*h)
   return {v:signals(p,neutral),drop:p.drop,weight:p.weight,lean:p.lean}
 })
 const events=[]
 for(let col=0;col<axes.length;col++){
   const runs=strokes(rows,col,h)
   for(const [index,{start,last,delta}]of runs.entries()){
     const a=start*h,b=last*h,d=b-a,travel=Math.abs(delta)
     const force=ease((travel-.2)/.49)*ease((travel/d-.19)/.68)*ease((d-.09)/.23)
     if(!force)continue
     const prev=runs[index-1],next=runs[index+1]
     const earlier=prev&&(start-prev.last)*h<.34?Math.abs(prev.delta):0
     const later=next&&(next.start-last)*h<.28?Math.abs(next.delta):0
     const from=rows[Math.max(0,start-7)],to=rows[Math.min(start+5,last)]
     // Respect an authored counter-movement or a crouch already timed
     // to the stroke. A lower-body accent also absorbs the upper load.
     const written=Math.max(Math.abs(to.drop-from.drop)/2.35,
       Math.abs(to.weight-from.weight)/3.3,Math.abs(to.lean-from.lean)/6)
     const returning=Math.abs(rows[last].v[col])<Math.abs(rows[start].v[col])
     const prep=force*(returning ? .35:1)*(1-ease(earlier/.105))*(1-.96*ease(written))
     const settle=force*(1-ease(later/.18))*ease((action.duration-b+.18)/.46)
     const sign=Math.sign(delta)
     const accent=(lo,peak,hi,gain)=>{
       if(!gain||hi-lo<=.26)return
       const ramp=Math.min(.18,(hi-lo)/2)
       const at=Math.max(lo+ramp,Math.min(hi-ramp,peak))
       // A compressed beat loses amplitude instead of snapping.
       events.push({lo,at,hi,col,sign,gain:gain*ease((hi-lo-.26)/.2)})
     }
     // Use any available lead-in first. When the clip itself starts
     // moving at zero, place the load before the first velocity peak.
     const lead=Math.min(.29,.38*d)
     accent(Math.max(0,a-lead),a+Math.max(-.03,lead*.66-a),a+Math.min(.41,.64*d),sign*prep)
     // A single overshoot and a quiet return. Ease into a loop boundary
     // even if there is no spare time beyond the last authored key.
     accent(b-Math.min(.25,.36*d),b+.065,Math.min(action.duration,b+.39),-sign*.50*settle)
   }
 }
 return events
}
function at(events,action,t){
 const out=zero()
 if(t<=0||t>=action.duration)return out
 const free=action.hold?ease(Math.abs(t-action.hold)/.31):1
 for(const {lo,at,hi,col,sign,gain}of events){
   if(t<=lo||t>=hi)continue
   const u=t<at?(t-lo)/(at-lo):(hi-t)/(hi-at)
   // The pelvis initiates the load, then the ribs catch up. Neither
   // end of the window moves the next clip's first frame.
   const w=gain*ease(u),ahead=(t<at?1:-1)*.29*u*(1-u)
   for(let i=0;i<out.length;i++){
     const amount=i<2?gain*ease(u-ahead):i>=4?gain*ease(u+ahead):w
     // Turning in either direction starts with the same vertical yield.
     out[i]+=axes[col][i]*amount*(col===2&&i===5?sign:1)
   }
 }
 return out.map((v,i)=>v?free*limit[i]*Math.tanh(v/limit[i]):0)
}
// Use measured velocity at a cut instead of replaying a new wind-up
// from neutral. A short release avoids swinging through a second accent.
function transfer(p,blend,t){
 if(!p.preparation)return
 const d=Math.min(.29,blend.duration)
 if(t>=d)return
 const u=t/d,old=blend.origin.preparation||zero(),prior=blend.prior.preparation||old
 p.preparation=p.preparation.map((v,i)=>{
   const rate=(old[i]-prior[i])/blend.dt
   const slope=Math.max(-11*limit[i],Math.min(11*limit[i],rate))
   return old[i]+(v-old[i])*ease(u)+slope*t*(1-u)**3
 })
}
const api={plan,at,transfer}
if(typeof module==='object')module.exports=api
else global.QigongAnticipation=api
})(globalThis)
