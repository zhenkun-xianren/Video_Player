// The target lives in the 480 x 720 rig plane. Both arms share a
// mirrored coordinate system: positive x points away from the chest.
;(function(global){
'use strict'
const plane=typeof module==='object'?require('./reach-plane.js'):global.QigongReachPlane
const coordination=typeof module==='object'?require('./coordination.js'):global.QigongCoordination
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x))
const ease=x=>(x=clamp(x),x*x*(3-2*x))
const mix=(x,y,t)=>x+(y-x)*t
const rad=Math.PI/180
const size=([x,y],[a,b])=>Math.hypot(x-a,y-b)
const rotate=([x,y],a)=>[x*Math.cos(a)-y*Math.sin(a),x*Math.sin(a)+y*Math.cos(a)]
const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a))
const weight=(p,b)=>clamp((p[b.channel]||0)*(1-(p.bManual||0)))
// Anticipation is evaluated before pelvis, stance, cloth, hair and sleeves.
// This only estimates load. The final target is resolved from the actual
// moving bone or mesh later, with no feedback from the previous frame.
function prepare(model,raw){
 const B=model.scarfB
 if(!B)return raw
 if(!B.spatial)return coordination.active(raw)?coordination.apply(model,raw,[]):raw
 let p,total=0,x=0,y=0
 for(const spec of B.bindings){
   if(!spec.spatial)continue
   const amount=weight(raw,spec)
   if(!amount)continue
   p??={...raw}
   const side=spec.hand,sign=side==='L'?1:-1
   const [tx,ty]=B.targets[spec.target].at
   const dx=tx-(side==='L'?288:199),dy=ty-230
   const phase=raw.flow?.[spec.channel],free=1-(raw.bManual||0)
   const lift=phase?clamp(amount+free*phase[0]):amount
   const lead=lift*(1.32-.32*lift)
   const high=clamp(-dy/125),far=clamp(Math.hypot(dx,dy)/154)
   const key='clav'+side
   p[key]=clamp(p[key]-sign*lead*(.7+1.1*far+3.1*high),...model.limits[key])
   const load=phase?clamp(amount*(1.32-.32*amount)+free*phase[2]):lead
   x+=load*clamp(dx/139,-1,1);y+=load*clamp(dy/142,-1,1)
   total+=load
 }
 if(!p)return coordination.active(raw)?coordination.apply(model,raw,[]):raw
 x/=Math.max(1,total);y/=Math.max(1,total)
 for(const [k,value]of Object.entries({weight:8.6*x,lean:11*x,turn:6*x,roll:1.9*x,drop:3*y})){
   p[k]=clamp(p[k]+value,...model.limits[k])
 }
 return coordination.apply(model,p,B.bindings)
}
function request(model,p,side,q,shoulder,kit){
 if(!model.scarfB.spatial)return null
 const items=[]
 let total=0,index=0,lowAmount=0,depth=0,advance=0,delay=0
 for(const spec of model.scarfB.bindings){
   if(!spec.spatial||spec.hand!==side)continue
   const amount=weight(p,spec)
   if(!amount)continue
   const phase=p.flow?.[spec.channel]
   if(phase){
     advance+=phase[0]*(1-(p.bManual||0))
     delay+=phase[1]*(1-(p.bManual||0))
   }
   total+=amount
   if(spec.point==='index')index+=amount
   const target=kit.anchor(model,q,spec.target)
   const low=plane.lowering(shoulder,target,side)
   depth+=low*plane.depth(shoulder,target)*amount
   lowAmount+=low*amount
   items.push({...spec,amount,targetPosition:target,low})
 }
 if(!total)return null
 // Ease the index out of the hand before arrival. A palm contact keeps
 // relaxed fingers. An explicit hand override releases both controls.
 const right=side==='R',suffix=right?'':'L',t=clamp(total),aim=index/total
 // Rotate the palm as the hand leaves the collar. Point with the
 // index on the upper edge, instead of keeping the palm facing up.
 const low=lowAmount/total,fingers=clamp(t+delay)
 const shape={palmTurn:mix(right?141:26,17,low*aim),palmPitch:mix(4,29,low*aim),cup:.20+.35*aim,thumbBend:.2+.42*aim,
   indexBend:.05-.04*aim,middleBend:.13+(.57-.095*low)*aim,ringBend:.17+(.63-.06*low)*aim,littleBend:.21+(.65-.04*low)*aim}
 for(const [key,value]of Object.entries(shape)){
   const k=key+suffix
   p[k]=mix(p[k],value,ease(fingers*1.13))
 }
 p['fan'+side]=mix(p['fan'+side],.36-.81*aim,fingers)
 return {items,amount:t,lift:clamp(t+advance),wrist:clamp(t+.74*delay),total,low,depthPitch:22*depth/total*ease(t)*aim}
}
// Solve the shoulder and elbow triangle with the selected fingertip
// included in the second link. This accounts for hand size, rotation,
// curling and palm contact before calculating the wrist position.
function solve(plan,model,q,side,shoulder,elbow,wrist,transform,digits,angle,kit,place,bend){
 const sign=side==='L'?1:-1
 const local=(x,y)=>Math.atan2(y,sign*x)
 const along=(a,r)=>[sign*r*Math.cos(a),r*Math.sin(a)]
 const upper0=local(elbow[0]-shoulder[0],elbow[1]-shoulder[1])
 const lower0=local(wrist[0]-elbow[0],wrist[1]-elbow[1])
 // A barely active reach must still use the source arm's bend branch.
 // Recover the continuous bearing even past the atan2 cut at ±180°.
 const source=(sign===1?bend:-180-bend)*rad
 const restU=Math.PI/2+wrap(upper0-Math.PI/2),restF=source+wrap(lower0-source)
 const initialAngle=angle*rad
 const wrist0=wrap(initialAngle-(sign===1?restF:Math.PI-restF)-Math.PI/2)
 let u=0,f=0,a=0,b=0,twist=0
 const records=[]
 for(const spec of plan.items){
   const target=spec.targetPosition
   const dx=target[0]-shoulder[0],dy=target[1]-shoulder[1],radius=Math.hypot(dx,dy)
   const heading=local(dx,dy)
   const tip=kit.probe(model,transform,digits,side,spec.point)
   const flex=sign*rad*(spec.point==='palm'?mix(9,13,spec.low):mix(-5,23,spec.low))
   const [ox,oy]=rotate([tip[0]-wrist[0],tip[1]-wrist[1]],Math.PI/2+flex-initialAngle)
   const close=1-ease((radius-42)/66)
   const {upper,lower,stop}=plane.project(radius,heading,69-7*close,67-18*close,ox,oy,spec.low)
   const effective=Math.hypot(lower+ox,oy)
   const offset=sign*Math.atan2(oy,lower+ox)
   const r=clamp(radius,Math.max(38,Math.abs(upper-effective)+4),upper+effective-2)
   const alpha=Math.acos(clamp((r*r+upper*upper-effective*effective)/(2*r*upper),-1,1))
   const beta=Math.acos(clamp((r*r+effective*effective-upper*upper)/(2*r*effective),-1,1))
   const upperAngle=clamp(heading+alpha,-75*rad,stop)
   const lowerAngle=clamp(heading-beta-offset,upperAngle-169*rad,upperAngle-6*rad)
   const share=spec.amount/plan.total
   a+=share*upper;b+=share*lower;u+=share*upperAngle;f+=share*lowerAngle;twist+=share*flex
   records.push({hand:side,point:spec.point,target:spec.target,amount:spec.amount,position:target,spatial:true})
 }
 const t=plan.amount
 const lenU=mix(size(shoulder,elbow),a,t),lenF=mix(size(elbow,wrist),b,t)
 // Let the free elbow open away from the waist before the wrist
 // rolls over. The arc and its derivative vanish at both endpoints.
 const open=16*t*t*(1-t)*(1-t)*plan.low
 const shoulderAngle=mix(restU,u,plan.lift)-rad*14*open,fore=mix(restF,f,t)+rad*5*open
 const v=along(shoulderAngle,lenU),w=along(fore,lenF)
 for(let i=0;i<2;i++){elbow[i]=shoulder[i]+v[i];wrist[i]=elbow[i]+w[i]}
 plan.foreDegrees=(sign===1?fore:Math.PI-fore)/rad
 const final=((sign===1?fore:Math.PI-fore)+Math.PI/2+mix(wrist0,twist,plan.wrist))/rad
 const next=place(model.joints['wrist'+side],wrist,final-model.hand.baseAngle[side])
 for(let i=0;i<6;i++)transform[i]=next[i]
 for(const record of records){
   record.tip=kit.probe(model,transform,digits,side,record.point)
   record.gap=size(record.tip,record.position)
   record.weight=record.amount*kit.proximity(record.tip,record.position)
   q.actionContacts.push(record)
 }
 return final
}
const api={prepare,request,solve}
if(typeof module==='object')module.exports=api
else global.QigongSpatial=api
})(globalThis)
