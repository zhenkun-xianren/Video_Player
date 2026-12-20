// Depth in the B rig. Each side has its own continuous travel control.
// Pass the hip on the outside, then turn the elbow's bending plane towards
// the back. A change in projected bend direction is not a reversed hinge.
;(function(global){
'use strict'
const rad=Math.PI/180
const unit=x=>Math.max(0,Math.min(1,x))
const ease=x=>(x=unit(x),x*x*(3-2*x))
const mix=(a,b,t)=>a+(b-a)*t
const dist=(a,b)=>Math.hypot(b[0]-a[0],b[1]-a[1])
// A depth track has already been blended with the incoming pose.
// Multiplying it by the incoming pin here would accelerate the release twice.
function amount(p,side){
 return unit(p['armDepth'+side]||0)
}
// Release the collar grip before the wrist turns past the side seam.
// Bind each digit to the same hand rig; retain part of an authored curl.
function relax(p,side,plan){
 const d=amount(p,side)
 if(!d)return
 const free=(1-unit(p.bManual||0))*(1-ease(plan?.amount||0))
 const suffix=side==='R'?'':'L',turn=free*ease((d-.06)/.55)
 const weight=.75*free*ease(d/.36),closing=ease((d-.58)/.4)
 const hand={cup:.18,thumbBend:.25,indexBend:.14,middleBend:.20,ringBend:.25,littleBend:.31}
 for(const [name,v]of Object.entries(hand)){
   const k=name+suffix
   p[k]=mix(p[k],v+.17*closing,weight)
 }
 const k='palmTurn'+suffix
 p[k]=mix(p[k],side==='R'?70:48,.86*turn)
}
function solve(side,d,origin,e,wrist,joint,torso){
 if(!d)return 0
 const s=side==='R'?1:-1
 const down=1-(1-unit(d/.55))**2
 const back=ease((d-.48)/.52),around=ease((d-.36)/.53)
 const pole=around*Math.PI
 const shoulder=mix(joint.shoulder,30,down)+7*Math.sin(Math.PI*down)-17*back
 const flex=mix(joint.elbow,9,down)+(side==='R'?83:65)*back
 const curl=mix(joint.wrist,3,down)-8*back
 const a=(90+torso+s*shoulder)*rad,b=flex*rad
 const u=mix(dist(origin,e),70,down)*Math.cos(.37*back)
 const length=mix(dist(e,wrist),66,down)
 const x=Math.cos(b),y=Math.sin(b)*Math.cos(pole)
 const fore=a+s*Math.atan2(y,x)
 const lower=length*Math.hypot(x,y)
 e[0]=origin[0]+u*Math.cos(a);e[1]=origin[1]+u*Math.sin(a)
 wrist[0]=e[0]+lower*Math.cos(fore);wrist[1]=e[1]+lower*Math.sin(fore)
 joint.shoulder=shoulder
 joint.elbow=flex
 joint.wrist=curl
 joint.angle=fore/rad+90+s*curl
 joint.projected=back>0
 return d
}
// Partition a single set of skinned layers. The moving cut travels from
// elbow to cuff as it goes under the cape. The two complementary strips
// use the SAME deformed mesh. No alpha fade or alternate character frame.
function order(model,q){
 const d=q.armDepth
 if(!d||d.R<=.12&&d.L<=.29)return null
 const base=[],rear=[],body=[],front=[],nearHands=[],farHands=[]
 const byName=new Map(model.layersOrder.map(([key,link])=>[key,{key,link}]))
 for(const entry of byName.values()){
   const {key}=entry
   if(key.startsWith('sleeve'))continue
   // In the original binding the right upper arm is over the bodice.
   // Tuck its root below the cape before transferring the sleeve.
   if(key==='underR'){
     const t=ease((d.R-.12)/.2)
     if(t<=0)body.push(entry)
     else if(t>=1)base.push(entry)
     else{
       const y=mix(q.points[2][1]-46,q.points[3][1]+45,t)
       base.push({...entry,bottom:y});body.push({...entry,top:y})
     }
   }else if(key==='bodice'||key==='coat')body.push(entry)
   else base.push(entry)
 }
 for(const side of ['R','L']){
   const phase=d[side],limb=side==='R'?q.points.slice(2):q.left
   const entry=byName.get('sleeve'+side)
   const t=ease((phase-.29)/.25)
   if(t<=0)front.push(entry)
   else if(t>=1)rear.push(entry)
   else{
     const start=Math.min(limb[1][1],limb[2][1])-54
     const end=Math.max(limb[1][1],limb[2][1])+54
     const cut=mix(start,end,t)
     rear.push({...entry,bottom:cut})
     front.push({...entry,top:cut})
   }
   // The palm crosses the depth plane only after the forearm has
   // cleared the side of the cape. Its cuff follows the same wrist.
   if(phase>=.55)farHands.push(side)
   else nearHands.push(side)
 }
 if(!farHands.length)return [{layers:[...base,...rear,...body,...front],hands:nearHands}]
 return [{layers:[...base,...rear],hands:farHands},{layers:[...body,...front],hands:nearHands}]
}
function tracks(duration,value){
 return [[0,0],[.415*duration,value],[.585*duration,value],[duration,0]]
}
const api={amount,relax,solve,order,tracks}
if(typeof module==='object')module.exports=api
else global.QigongArmDepth=api
})(globalThis)
