// B has the raised hand on the opposite side. Retarget the two chains
// separately, keeping the original gesture player and phoneme clock.
;(function(global){
'use strict'
const isNode=typeof module==='object'
const base=isNode?require('./engine.js'):global.Qigong
const portrait=isNode?require('./portrait.js'):global.QigongPortrait
const skin=isNode?require('./skin.js'):global.QigongSkin
const hair=isNode?require('./hair-contact.js'):global.QigongHairContact
const lockRig=isNode?require('./locks.js'):global.QigongLocks
const hand=base.handModel,xy=base.xy,rad=Math.PI/180
const tr=(x,y)=>[1,0,0,1,x,y]
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x))
const ease=x=>(x=clamp(x),x*x*(3-2*x))
const mix=(a,b,t)=>a+(b-a)*t
const lerp=(a,b,t)=>a.map((v,i)=>mix(v,b[i],t))
const mul=([a,b,c,d,x,y],[A,B,C,D,X,Y])=>[a*A+c*B,b*A+d*B,a*C+c*D,b*C+d*D,a*X+c*Y+x,b*X+d*Y+y]
function inv([a,b,c,d,x,y]){
 const k=a*d-b*c
 return [d/k,-b/k,-c/k,a/k,(c*y-d*x)/k,(b*x-a*y)/k]
}
function place([x,y],[u,v],deg,scale=1){
 const a=Math.cos(deg*rad)*scale,b=Math.sin(deg*rad)*scale
 return [a,b,-b,a,u-a*x+b*y,v-b*x-a*y]
}
const about=(m,p,deg)=>mul(m,place(p,p,deg))
const direction=([a,b],[u,v])=>Math.atan2(v-b,u-a)/rad
const len=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
function span(a,b,A,B,width=1){
 const angle=direction(a,b)*rad,rot=direction(A,B)*rad
 const cs=Math.cos(angle),sn=Math.sin(angle),x=Math.cos(rot),y=Math.sin(rot)
 const scale=len(A,B)/len(a,b)
 const out=mul([x*scale,y*scale,-y*width,x*width,0,0],[cs,-sn,sn,cs,0,0])
 return mul(tr(...A),mul(out,tr(-a[0],-a[1])))
}
const pos=(x,y)=>[10+.44*x,29+.44*y]
const armR={start:pos(417,454),elbow:pos(365,537),wrist:pos(410,380),tilt:37,
  rest:[123,7,.43,.5,.18,.55,.63,.69,-.07]}
const armL={start:pos(618,465),elbow:pos(666,618),wrist:pos(752,719),tilt:132,
  rest:[3,1,.09,.12,.08,.12,.16,.22,.15]}
const scarfPins=new WeakMap()
function scarfAnchor(model,q){
 if(!scarfPins.has(model))scarfPins.set(model,skin.pin(model,'coat',[224,166]))
 return scarfPins.get(model)(q)
}
const keys=['palmTurn','palmPitch','cup','thumbBend','indexBend','middleBend','ringBend','littleBend','fan']
function retarget(model,raw){
 const q=base.solve(model,raw),p={...q.pose},j=model.joints,B=model.scarfB
 const active=clamp(p.Bwave+p.Boffer+p.Bbrace),other=clamp(p.Bshow+p.Bear+p.Bchin)
 const grip=1-ease(5*active+p.Bchat+(p.bManual||0))
 const anchor=scarfAnchor(model,q)
 const torsoAngle=Math.atan2(q.torso[1],q.torso[0])/rad
 const baseline=mul(B.world,inv(B.face))
 // Calibrate the facial landmarks in the original eye and lip rig, then
 // parent them to the moving neck. This is a single rest-frame change.
 q.head=mul(q.head,baseline)
 portrait.solve(q,p,tr,mul,about)
 q.points[0]=xy(q.head,[242,99])
 function arm(side,spec,weight,oldE,oldW){
   const right=side==='R',suffix=right?'':'L'
   const origin=xy(q.torso,spec.start)
   const body=xy(q.torso,spec.elbow)
   const e=lerp(body,oldE,weight)
   const axis=direction(spec.elbow,spec.wrist)+torsoAngle
   const a=p.Bchat
   let bend,wrist,angle,roll
   if(right){
     // From the scarf, release the fingertips first and lead the outward
     // swing with the elbow. The arm under the cape stays attached.
     const arc=4*weight*(1-weight)
     const toward=p.Bbrace/(active||1)
     const open=p.Boffer/(active||1)
     e[0]+=arc*(-14+23*toward)-a*3
     e[1]+=arc*(4+8*toward)+a*1.6
     const reach=ease((weight-.38)/.62)
     const motion=mix(-117-23*open,-53,toward)
     const joint=p.upper+p.fore+p.clavR+torsoAngle
     // Use distinct folded and outward branches. A signed atan2 would
     // jump by 360 degrees when a cut passes a horizontal forearm.
     const end=mix(clamp(-216.03+joint,-159,-58),clamp(143.97+joint,-77,-34),toward)
     bend=mix(axis,mix(motion,end,reach),weight)-arc*(10-13*toward)-a*2
     const wa=p.upper+p.fore+p.palm+p.clavR+torsoAngle-132
     const final=mix(clamp(wa,-89,32),clamp(wa+360,28,81),toward)
     angle=mix(spec.tilt+torsoAngle,mix(-21-33*open+75*toward,final,reach),weight)-10*arc-4*a
     roll=ease(weight)
   }else{
     // Outward rise to the ear or a foreshortened reach across the
     // chest. Keep the selected open palm when the other hand waves.
     const arc=4*weight*(1-weight)
     const ear=p.Bear/(other||1),chin=p.Bchin/(other||1)
     const adjust=1-ease((weight-.36)/.64)
     e[0]+=arc*(9-19*chin)+a*4-2*p.Bwave+weight*adjust*(ear*(347-oldE[0])+chin*(292-oldE[0]))
     e[1]+=arc*5-a*4+18*p.Bear+weight*adjust*(ear*(207-oldE[1])+chin*(250-oldE[1]))
     const final=-91.06+p.upperL+p.foreL+p.clavL+torsoAngle
     bend=mix(axis,final+adjust*(ear*(-128-final)+chin*(-102-final)),weight)-a*6+p.Bwave*3
     const wa=p.upperL+p.foreL+p.palmL+p.clavL+torsoAngle-49
     angle=mix(spec.tilt+torsoAngle,wa+adjust*(ear*(-9-wa)+chin*(-29-wa)),weight)-a*9+3*p.Bwave
     roll=weight
   }
   const depth=4*weight*(1-weight)*(right ? .14 : .21+.34*p.Bchin)
   const reach=mix(len(spec.elbow,spec.wrist),len(oldE,oldW),weight)*(1-depth)
   wrist=[e[0]+Math.cos(bend*rad)*reach,e[1]+Math.sin(bend*rad)*reach]
   // The final aim of the index and the listening palm is relative to
   // the new head calibration, including pitch, roll and jaw offset.
   if(!right){
     const tip=ease((weight-.39)/.61)
     wrist[0]+=(-1*p.Bchin+.2*p.Bear)*tip
     wrist[1]+=(-3*p.Bchin-24*p.Bear)*tip
   }
   for(const [i,key]of keys.entries()){
     const name=key==='fan'?'fan'+side:key+suffix
     p[name]=mix(spec.rest[i],p[name],mix(roll,1,p.bManual||0))
   }
   if(!right)p.palmL=clamp(48+(p.palmL-48)*weight,-26,87)
   const transform=place(j['wrist'+side],wrist,angle-model.hand.baseAngle[side])
   const digits=hand.solve(model.hand,p,side)
   // The hand cups the ear. Allow space for the fingers when the head
   // leans toward the palm and let the elbow follow part of the reach.
   if(!right&&p.Bear>.62){
     const palm=hand.world(model,transform,digits.rotate([0,17,0]),side)
     const ear=xy(q.head,[304,128])
     const w=ease((p.Bear-.62)/.38)*Math.min(1,10/Math.max(.01,len(ear,palm)))
     for(let i=0;i<2;i++){
       const d=w*(ear[i]-palm[i])
       transform[4+i]+=d
       wrist[i]+=d
       e[i]+=.38*d
     }
   }
   // Bowing shortens the projected torso. Pin the fingertip to the
   // deformed cloth, then solve the cuff from that same corrected wrist.
   if(right&&grip){
     const index=digits.joints.find(f=>f.name==='index')
     const tip=hand.world(model,transform,index.world[3])
     for(let i=0;i<2;i++){
       const d=grip*(anchor[i]-tip[i])
       transform[4+i]+=d
       wrist[i]+=d
     }
   }
   q['under'+side]=span(pos(374,449),pos(365,545),origin,e,right ? .94 : 1.06)
   q['sleeve'+side]=span(spec.elbow,spec.wrist,e,wrist)
   q['hand'+suffix]=transform
   q[right?'rightHand':'leftHand']=digits
   const palm=hand.world(model,transform,digits.rotate([0,17,0]),side)
   return [origin,e,wrist,palm]
 }
 q.points=[...q.points.slice(0,2),...arm('R',armR,active,q.points[3],q.points[4])]
 q.left=arm('L',armL,other,q.left[1],q.left[2])
 q.pose=p
 q.hairContact=hair.solve(model,q)
 q.grip={weight:grip,targets:[anchor],digits:q.rightHand}
 return q
}
function draw(g,model,images,p){
 p={...p,scarfB:true}
 const q=retarget(model,p)
 if(p.wind&&p.flyaways!==false)lockRig.draw(g,base.looseHair(q),p.wind)
 if(skin.gpu(g,model,images,p,q))q.renderer='WebGL2'
 else{
   q.renderer='CPU'
   for(const [key,link]of model.layersOrder){
     if(!skin.visible(key,p))continue
     if(skin.has(key))skin.draw(g,model,key==='mouth1'?skin.mouthFrame(images,p):images[key],key,q)
     else{g.save();g.transform(...q[link]);g.drawImage(images[key],...model.layers[key].box);g.restore()}
   }
 }
 hand.draw(g,model,q.pose,q,images.handPaint)
 return q
}
const api={...base,solve:retarget,draw}
if(isNode)module.exports=api
else global.Qigong=api
})(globalThis)
