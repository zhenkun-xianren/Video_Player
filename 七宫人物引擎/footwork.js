// One signed travel phase keeps the two shoes from leaving the floor
// together. Positive = character L (screen right), negative = character R.
// Heel pitch is a separate toe-planted motion, independent of lateral travel.
;(function(global){
'use strict'
const chain=typeof module==='object'?require('./leg-chain.js'):global.QigongLegChain
const unit=x=>Math.max(0,Math.min(1,x))
const ease=x=>(x=unit(x),x*x*(3-2*x))
// Solve the projected shin between the actual knee and ankle, keeping
// the transverse scale unchanged. The two endpoints match exactly.
function segment([x,y],[a,b],dx,dy,m){
 const ux=a-x,uy=b-y,vx=m[0]*a+m[2]*b+m[4]-x-dx,vy=m[1]*a+m[3]*b+m[5]-y-dy
 const sy=Math.sqrt(Math.max(1,vx*vx+vy*vy-ux*ux))/uy
 const angle=Math.atan2(vy,vx)-Math.atan2(uy*sy,ux)
 const c=Math.cos(angle),s=Math.sin(angle)
 return [c,s,-s*sy,c*sy,x+dx-c*x+s*sy*y,y+dy-s*x-c*sy*y]
}
// B's free leg traces a shallow arc. The projection has zero speed at
// either footprint and a broad crest so the knee can lead the ankle.
function swing(u){return 16*u*u*(1-u)*(1-u)}
// Carry the velocity of an interrupted step, finishing an outward reach
// or an almost completed return before changing the supporting leg.
function transfer(from,speed,next,touchdown){
 const v=Math.max(-2.8,Math.min(2.8,speed)),s=Math.sign(from)
 const target=Math.sign(next)
 const outward=v*s>0,dist=Math.abs(from)
 const continuing=target===s,opposite=target!==0&&!continuing
 const finish=outward&&!continuing&&dist>.38&&dist<.99999
 const close=!outward&&continuing&&v*s<-.12&&dist<.62
 const via=finish?s:close?0:from
 const reach=Math.abs(via-from)
 const land=reach?Math.max(.075,Math.min(.22+.40*reach,1.64*reach/Math.abs(v))):0
 const length=Math.abs(target-via)
 const move=opposite ? Math.max(.98,.85+.27*Math.abs(via)) : target===0 ? .36+.36*length : .23+.48*length
 // A repeated request for the current gesture can land well before
 // the new clip would have finished its own step. Hold that footprint.
 const arrival=land+move
 return {from,v,target,via,land,arrival,touchdown,span:Math.max(touchdown,arrival)}
}
function transit({from,v,via,target,land,span,arrival,touchdown,overlay=0},t,goal){
 const first=t<land
 const start=first?from:via,end=first?via:target
 const duration=first?land:arrival-land
 const phase=unit((first?t:t-land)/duration)
 // Crossing from one footprint to the other is fastest near the centre.
 // Redistribute time within the same interval, retaining endpoint times
 // and derivatives, including the velocity of a mid-step interruption.
 const reverse=first?0:ease(-via*target)
 const u=phase+.84*reverse*phase*phase*(1-phase)**2*(1-2*phase)
 const velocity=first||!land?v:0
 const tangent=velocity*duration
 // The cubic's first control point must remain between the outer
 // footprints. This keeps the knee moving through a reversal.
 const slope=Math.max(-3*(1+start),Math.min(3*(1-start),tangent))
 const x=start+(end-start)*ease(u)+slope*u*(1-u)**2
 // Merge back into the incoming clip only after its natural touchdown.
 if(!first&&span>touchdown&&t>touchdown){
   const fade=ease((t-touchdown)/(span-touchdown))
   return x+(goal-target)*(overlay+(1-overlay)*fade)
 }
 return x
}
// Signed projected support. The loaded leg is opposite the heel
// rolling off the floor. The feet remain pinned during a quiet shift.
function support(p){
 const u=unit(Math.abs(p.stride||0)),direction=Math.sign(p.stride||0)
 const heel=Math.tanh(3.65*((p.heelR||0)-(p.heelL||0)))
 const rest=(p.stanceSway||0)*(1-.85*u)*(1-.86*heel*heel)
 const push=heel*(1-.82*u)
 const transfer=swing(u)
 const hold=transfer*(1+.08*(1-transfer))
 return {rest,push,hold,bias:(.65*rest+.86*push)*(1-hold)-direction*hold}
}
function placement(model,p,side){
   const phase=p.stride||0
   const sign=side==='R'?-1:1,u=unit(sign*phase)
   const curved=model.scarfB?.stance?.transfer
   const flight=curved?swing(u):Math.sin(Math.PI*u)**2,air=flight*(1.04-.08*u)
   // Toe roll and toe-off precede horizontal travel. End horizontal
   // travel above the floor, then put the toe back on its exact mark.
   const plant=model.scarfB?.stance?.footPlant
   const place=plant?ease((u-.13)/.74):ease((u-.055)/.89)
   // Bank onto the ball of the foot first. The opposite heel stays
   // down during the entire swing, including an interrupted return.
   const other=unit(-sign*phase),both=1-(curved?swing(other):Math.sin(Math.PI*other)**2)
   const otherHeel=p[side==='R'?'heelL':'heelR']||0
   const planted=1-ease(other/.33)*ease((1-other)/.30)
   const heel=plant?unit((p['heel'+side]||0)-otherHeel)*planted*(1-flight):
     unit(p['heel'+side]||0)*both*(1-flight)
   const rest=model.scarfB?.stance?.[side]
   const dx=sign*place*(rest?.travel??(side==='R'?22:19))
   const floor=sign*place*(side==='R'?5:6)
   const lift=air*(side==='R'?13:14)
   return {sign,u,air,dx,offset:rest?.ankle||0,floor,lift,place,heel}
}
// The shadow stays on the floor as the shoe lifts. Its density is
// strongest at contact and moves towards the toe when the heel rises.
function shadows(g,model,p){
 for(const side of ['R','L']){
   const plant=model.scarfB?.stance?.footPlant
   const [x,y]=model.joints[(plant?'toe':'foot')+side],{dx,offset,floor,heel,lift,sign}=placement(model,p,side)
   g.save();g.translate(x+offset+dx+(plant?0:sign*5*heel),y+floor-(plant?4:5))
   g.scale(1+.012*lift,.26+.003*lift)
   const shadow=g.createRadialGradient(0,0,0,0,0,47)
   shadow.addColorStop(0,'rgba(44,15,37,'+(.55-.022*lift-.1*heel)+')')
   shadow.addColorStop(1,'rgba(44,15,37,0)')
   g.fillStyle=shadow;g.fillRect(-47,-47,94,94);g.restore()
 }
}
function solve(model,p,stance,translate,mul,about,pelvis){
 const j=model.joints,out={}
 const stabilizer=model.scarfB?.stance?.footPlant?support(p):null
 const x0=stance.knees[4],y0=stance.knees[5],load=Math.tanh(p.weight/6)
 for(const side of ['R','L']){
   const {sign,u,air,dx,offset,floor,lift,place,heel}=placement(model,p,side)
   const toe=j['toe'+side],pitch=sign*(-heel*5.8+air*(4.8-6*u))
   const roll=about(translate(0,0),toe,pitch)
   const shorten=.13*heel+.035*air
   const pivot=mul(roll,[1,0,0,1-shorten,0,shorten*toe[1]])
   const shoe=mul(translate(offset+dx,floor-lift),pivot)
   // The planted knee yields while the free knee folds. Both remain
   // connected to the exact positions of the shin and shoe.
   const free=model.scarfB?.stance?.transfer?air:0
   const grounded=model.scarfB?.stance?.transfer?swing(unit(-sign*p.stride)):0
   const link=p.support
   const flex=link?link.flex*(1-.30*sign*link.bias):0
   // As pressure transfers, bend the unloaded knee towards the
   // other leg, and let the weight-bearing knee absorb the landing.
   const light=stabilizer?unit(-sign*stabilizer.bias*(1-.47*stabilizer.hold)):0
   const tuck=light*light*(3-2*light)
   const correction=stabilizer?1.35*stabilizer.rest-sign*tuck:0
   const kneeX=correction+(link?1.65*link.bias+sign*1.88*flex:0)+x0+.30*dx+sign*(1.5*air-3.6*heel+3.1*free+1.15*grounded)+.52*load
   const kneeY=-.9*tuck+(link?sign*1.1*link.bias-2.2*flex:0)+y0+sign*load*1.6+.22*floor-6.1*heel-5.2*air-4.1*free+1.0*grounded
   if(!stabilizer||!pelvis)out['shin'+side]=segment(j['knee'+side],j['ankle'+side],kneeX,kneeY,shoe)
   out['shoe'+side]=shoe
   out['knee'+side]=translate(kneeX,kneeY)
   out['ground'+side]={air,dx:offset+dx,floor,heel,lift,place}
 }
 if(stabilizer&&pelvis)chain.solve(model,pelvis,out,translate,segment)
 return out
}
// Bridge from a live stride to the first excursion of the new phrase.
// When a rest is written into the motion, finish the old step, release
// the load, then let all authored channels take over together.
function handoff(from,speed,step){
 if(!from&&!speed)return {from,span:0}
 const home=transfer(from,speed,0,0)
 // A nearly stationary foot has no return stroke to wait for. Blend
 // only its small residual displacement, not the whole incoming step.
 home.overlay=1-ease(Math.abs(from)/.18)
 if(!step?.side||step.start>=home.arrival)return home
 // A small overlap is safe: the old foot is already in its final roll.
 // Rejoin the new curve over that overlap instead of skipping the pause.
 if(step.start>=.5&&home.arrival-step.start<=.16){
   home.touchdown=step.start
   return home
 }
 const travel=transfer(from,speed,step.side,step.at)
 if(travel.target*travel.via<0&&step.at>travel.arrival){
   travel.arrival=Math.min(step.at,travel.arrival+.38)
 }
 // At the instant of take-off tiny differences in input time must not
 // switch an entire leg from the keyed curve to a full transfer.
 const mix=1-home.overlay
 if(mix===1)return travel
 if(!mix)return home
 return {from,home,travel,mix,span:Math.max(home.span,travel.span)}
}
// Keep the landing clock independent of long or short arm transitions.
// Clamp the tangent so reversing direction never drags an already planted shoe.
function release(from,speed,next){
 const opposite=from*next<0,continuing=from*next>0
 const v=Math.max(-2.3,Math.min(2.3,speed))
 // An interruption past mid-swing still needs a touchdown. A new
 // phrase must not leave the foot hovering or pull it back mid-air.
 const finish=from*v>0&&Math.abs(from)>.38&&Math.abs(from)<.9999
 const land=finish?Math.max(.07,Math.min(.36,1.75*(1-Math.abs(from))/Math.abs(v))):0
 const plant=finish?Math.sign(from):from
 const span=opposite ? .95+Math.min(.20,land) : continuing ? .91 : land+.57+.12*Math.abs(plant)
 return {from,span,v,opposite,continuing,land,plant}
}
function advance(track,t,goal){
 if(!track||t>=track.span)return goal
 if(track.home){
   const a=advance(track.home,t,goal),b=advance(track.travel,t,goal)
   return a+(b-a)*track.mix
 }
 if(track.via!==undefined)return Math.max(-1,Math.min(1,transit(track,t,goal)))
 const {from,span,v,opposite,continuing,land,plant}=track
 if(land&&t<land){
   const h=t/land
   const tangent=Math.sign(v)*Math.min(Math.abs(v)*land,3*Math.abs(plant-from))
   return from+(plant-from)*ease(h)+tangent*h*(1-h)**2
 }
 if(from===0)return goal
 const u=unit((t-land)/(span-land))
 const end=continuing?Math.sign(plant):0
 let x=plant+(end-plant)*ease(u)+(land?0:v)*u*(1-u)**2*span
 if(opposite)x+=goal*(land?ease(u):ease((u-.34)/.66))
 if(continuing)x+=(goal-end)*ease((u-.66)/.34)
 return Math.max(-1,Math.min(1,x))
}
const api={swing,shadows,solve,handoff,release,advance,support,placement}
if(typeof module==='object')module.exports=api
else global.QigongFootwork=api
})(globalThis)
