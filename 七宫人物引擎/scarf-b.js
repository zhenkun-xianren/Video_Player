// B has the raised hand on the opposite side. Retarget the two chains
// separately, keeping the original gesture player and phoneme clock.
;(function(global){
'use strict'
const isNode=typeof module==='object'
const hanging=isNode?require('./arm-follow.js'):global.QigongArmFollow
const gesture=isNode?require('./gesture-pose.js'):global.QigongGesturePose
const base=isNode?require('./engine.js'):global.Qigong
const gaze=isNode?require('./gaze.js'):global.QigongGaze
const portrait=isNode?require('./portrait.js'):global.QigongPortrait
const skin=isNode?require('./skin.js'):global.QigongSkin
const hair=isNode?require('./hair-contact.js'):global.QigongHairContact
const aperture=isNode?require('./cape-opening.js'):global.QigongCapeOpening
const girdle=isNode?require('./shoulder-girdle.js'):global.QigongGirdle
const armDepth=isNode?require('./arm-depth.js'):global.QigongArmDepth
const avoid=isNode?require('./avoidance.js'):global.QigongAvoidance
const limits=isNode?require('./arm-limits.js'):global.QigongArmLimits
const spatial=isNode?require('./spatial.js'):global.QigongSpatial
const kit=isNode?require('./action-kit.js'):global.QigongActionKit
const surface=isNode?require('./b-hair.js'):global.QigongBHair
const lockRig=isNode?require('./locks.js'):global.QigongLocks
const cuffs=isNode?require('./sleeve-contact.js'):global.QigongSleeveContact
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
// Ease into the angular stops over a short interval without shifting
// the middle of a normal wrist swing.
function softStop(x,lo,hi,width){
 if(x<=lo-width||x>=hi+width)return clamp(x,lo,hi)
 if(x<lo+width)return lo+(x-lo+width)**2/(4*width)
 if(x>hi-width)return hi-(x-hi-width)**2/(4*width)
 return x
}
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
const keys=['palmTurn','palmPitch','cup','thumbBend','indexBend','middleBend','ringBend','littleBend','fan']
// Both upper sleeves use the single uninterrupted blouse fold. The
// left source is two cut-outs with a straight boundary through the bend.
// Bind the continuous weave in the left panel's own socket coordinates.
// The stored layers and the independent cuff/forearm artwork stay intact.
function linkSleeves(model,images){
 const src=images.underR,ref=images.underL
 if(!model.scarfB||!src||!ref||skin.panels.has(ref))return
 const patch=skin.canvas(ref.width,ref.height),g=patch.getContext('2d')
 const [x,y,w,h]=model.layers.underL.box
 const a=pos(374,449),b=pos(365,545)
 const right=span(a,b,[0,0],[len(a,b),0])
 const left=span([0,0],[len(a,b),0],armL.start,armL.elbow,.95)
 g.scale(ref.width/w,ref.height/h)
 g.translate(-x,-y)
 g.transform(...mul(left,mul([1,0,0,-1,0,0],right)))
 g.drawImage(src,...model.layers.underR.box)
 skin.panels.set(ref,patch)
}
// A sideways palm can leave too much of the upper arm foreshortened
// beneath the cape. Recover its projection along the shoulder ray while
// the wrist and fingertips stay where the reach solver placed them.
function projectElbow(side,p,o,e,w,j,plan){
 const sign=side==='R'?-1:1
 const ax=e[0]-o[0],ay=e[1]-o[1],bx=w[0]-e[0],by=w[1]-e[1]
 const upper=Math.hypot(ax,ay),fore=Math.hypot(bx,by)
 if(upper<1||fore<1)return
 const ramp=(v,a,b)=>ease((v-a)/(b-a))
 const open=ramp(sign*bx/fore,-.08,.78)*ramp(ay/upper,.04,.62)
 const lifted=ramp(-by/fore,-.5,.12)*ramp(sign*ax,10,35)
 const room=ramp(upper,43,63)*ramp(fore,41,58)*(1-ramp(upper,66,84))
 const free=(1-ramp(Math.abs(j.wrist),20,38))*(1-ramp(j.elbow,117,146))
 const extended=Math.max(p['poseArm'+side]||0,side==='R'?p.Boffer+p.Bwave:p.Bshow)
 const active=ramp(extended,0,.95)*(1-ramp(plan?.amount||0,0,.8))*
    (1-ramp(p['armDepth'+side]||0,0,.4))
 if(!(open*lifted*room*free*active>0))return
 // The angle swept at the locked wrist is bounded by asin(shift / fore).
 // Keep a reserve at both mechanical stops, even during interrupted reaches.
 const reserve=clamp(Math.min(j.maxElbow-j.elbow,42-Math.abs(j.wrist)),0,32)
 const shift=Math.min(17,fore*Math.sin(reserve*rad))*open*lifted*room*free*active
 const dx=ax*shift/upper,dy=ay*shift/upper
 const delta=-sign*Math.atan2(by*dx-bx*dy,bx*(bx-dx)+by*(by-dy))/rad
 e[0]+=dx;e[1]+=dy
 j.elbow+=delta;j.wrist-=delta
}
function fitArms(model,q){
 const p={...q.pose},j=model.joints,B=model.scarfB
 const active=clamp(p.Bwave+p.Boffer+p.Bbrace),other=clamp(p.Bshow+p.Bear+p.Bchin)
 const grip=1-ease(5*(p.poseArmR||0)+5*active+p.Bchat+(p.bManual||0))
 q.actionContacts=[]
 q.armLimits={}
 q.armDepth={R:0,L:0}
 const anchor=kit.anchor(model,q,'scarf')
 const torsoAngle=Math.atan2(q.torso[1],q.torso[0])/rad
 const baseline=mul(B.world,inv(B.face))
 // Calibrate the facial landmarks in the original eye and lip rig, then
 // parent them to the moving neck. This is a single rest-frame change.
 q.neckB=q.head
 q.head=mul(q.head,baseline)
 portrait.solve(q,p,tr,mul,about)
 q.points[0]=xy(q.head,[242,99])
 function arm(side,spec,weight,oldE,oldW){
   const right=side==='R',suffix=right?'':'L'
   const origin=xy(q.torso,spec.start)
   const shoulder=right?p.clavR:p.clavL
   origin[1]+=clamp(shoulder*(right?-1:1)*.76,-5,5)
   const body=xy(q.torso,spec.elbow)
   const e=lerp(body,oldE,weight)
   const axis=direction(spec.elbow,spec.wrist)+torsoAngle
   const a=p.Bchat
   let bend,wrist,angle,roll
   if(right){
     // From the scarf, release the fingertips first and lead the outward
     // swing with the elbow. The arm under the cape stays attached.
     const arc=4*weight*(1-weight)
     const toward=p.Bbrace/(p.Bwave+p.Boffer+p.Bbrace||1)
     const open=p.Boffer/(p.Bwave+p.Boffer+p.Bbrace||1)
     e[0]+=arc*(-14+23*toward)-a*3
     e[1]+=arc*(4+8*toward)+a*1.6
     const reach=ease((weight-.38)/.62)
     const motion=mix(-117-23*open,-53,toward)
     const joint=p.upper+p.fore+p.clavR+torsoAngle
     // Use distinct folded and outward branches. A signed atan2 would
     // jump by 360 degrees when a cut passes a horizontal forearm.
     const end=mix(softStop(-216.03+joint,-159,-58,23),-53+5*Math.tanh((joint+197)/15),toward)
     bend=mix(axis,mix(motion,end,reach),weight)-arc*(10-13*toward)-a*2
     const wa=p.upper+p.fore+p.palm+p.clavR+torsoAngle-132
     const final=mix(softStop(wa,-89,32,23),56+5*Math.tanh((wa+304)/16),toward)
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
   const depth=4*weight*(1-weight)*(right ? .14 : .16+.12*p.Bchin)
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
     // The launch curve already decelerates at each end. Easing it
     // twice compressed a 130-degree palm turn into just a few frames.
     const turn=right&&key==='palmTurn'?mix(weight,roll,ease(p.Bbrace/.30)):roll
     p[name]=mix(spec.rest[i],p[name],mix(Math.max(turn,p['poseArm'+side]||0),1,p.bManual||0))
   }
   if(!right)p.palmL=clamp(48+(p.palmL-48)*weight,-26,87)
   const raised=p.Bear+p.Bchin
   const blend=right?0:raised/(raised+p.Bshow||1)
   const chinMix=raised?p.Bchin/raised:0
   const swing=4*chinMix*(1-chinMix)
   const headAngle=Math.atan2(q.head[1],q.head[0])/rad
   const facing=headAngle-21.3+13*swing
   if(blend)angle=mix(angle,mix(spec.tilt+torsoAngle-a*9+3*p.Bwave,facing,weight),blend)
   const transform=place(j['wrist'+side],wrist,angle-model.hand.baseAngle[side])
   const plan=spatial.request(model,p,side,q,origin,kit)
   armDepth.relax(p,side,plan)
   const drift=hanging.response(model,p,side,weight)
   const detail=hand.articulate(p,side)
   if(plan?.depthPitch)detail.depthPitch=plan.depthPitch
   const digits=hand.solve(model.hand,p,side,detail)
   function move(target,amount){
     for(let i=0;i<2;i++){
       const delta=amount*(target[i]-wrist[i])
       transform[4+i]+=delta;wrist[i]+=delta
     }
   }
   const index=digits.joints.find(f=>f.name==='index')
   function wristAt(pt,contact){
     const offset=hand.world(model,transform,contact,side)
     return [wrist[0]+pt[0]-offset[0],wrist[1]+pt[1]-offset[1]]
   }
   if(blend){
     // Solve the two contact points in the moving head frame. Both
     // arms use an elbow arc and a separate forearm rotation, including
     // the exit from a half-finished gesture. No last-moment pinning.
     const end=place(j.wristL,[0,0],facing-model.hand.baseAngle.L)
     function contact(pt,v){
       const offset=hand.world(model,end,v,'L')
       return pt.map((x,i)=>x-offset[i])
     }
     const ear=contact(kit.anchor(model,q,'ear'),digits.rotate([0,17,0]))
     const chin=contact(kit.anchor(model,q,'chin'),index.world[3])
     const target=lerp(ear,chin,chinMix)
     target[0]+=12*swing;target[1]+=17*swing
     const arc=4*weight*(1-weight)
     const heading=headAngle+mix(-132,-99,chinMix)+5*swing
     const radius=mix(68,66,chinMix)-6*swing
     const elbow=[target[0]-radius*Math.cos(heading*rad),target[1]-radius*Math.sin(heading*rad)]
     const pivot=lerp([body[0]+4*a-2*p.Bwave,body[1]-4*a],elbow,weight)
     pivot[0]+=arc*mix(8,-12,chinMix)
     pivot[1]+=arc*mix(-3,10,chinMix)
     const bearing=mix(axis-6*a+3*p.Bwave,heading,weight)*rad
     const length=mix(len(spec.elbow,spec.wrist),radius,weight)*(1-arc*mix(.18,.31,chinMix))
     move([pivot[0]+length*Math.cos(bearing),pivot[1]+length*Math.sin(bearing)],blend)
     e[0]=mix(e[0],pivot[0],blend)
     e[1]=mix(e[1],pivot[1],blend)
   }
   if(right){
     // Only correct the drift of the neutral contact when bowing.
     // Pulling a moving fingertip back onto the scarf until the very
     // last part of a release causes a sharp stop at the cuff.
     const pinned=1-ease(active+p.Bchat+(p.bManual||0))
     if(pinned){
       const neutral={...p}
       keys.forEach((k,i)=>neutral[k==='fan'?'fanR':k]=spec.rest[i])
       const axis=direction(spec.elbow,spec.wrist)+torsoAngle
       const home=xy(q.torso,spec.elbow)
       home[0]+=Math.cos(axis*rad)*len(spec.elbow,spec.wrist)
       home[1]+=Math.sin(axis*rad)*len(spec.elbow,spec.wrist)
       const rest=place(j.wristR,home,spec.tilt+torsoAngle-model.hand.baseAngle.R)
       const restIndex=hand.solve(model.hand,neutral,'R').joints.find(f=>f.name==='index')
       const tip=hand.world(model,rest,restIndex.world[3])
       move(wrist.map((v,k)=>v+anchor[k]-tip[k]),pinned)
     }
     // The planted hand is fixed by its contact below. Let the elbow
     // unfold towards the side seam before the forearm turns across the
     // chest, without changing the active wrist or its finger targets.
     const cradle=ease((p.Bbrace-.16)/.84)
     e[0]-=16.5*cradle
     e[1]+=7*cradle
     const brace=ease((p.Bbrace-.32)/.68)*ease((p.Bchin-.42)/.58)*(1-ease((p.Bwave+p.Boffer)/.55))*(1-(p.bManual||0))
     if(brace){
       const target=wristAt(kit.anchor(model,q,'elbowSupport'),index.world[3])
       move(target,brace)
     }
   }
   if(drift){
     hanging.swing(drift,origin,e,wrist)
     bend+=drift.upper+drift.fore
     angle+=drift.upper+drift.fore+drift.wrist
     Object.assign(transform,place(j.wristL,wrist,angle-model.hand.baseAngle.L))
   }
   if(B.bindings.length)kit.reach(model,q,p,side,origin,e,wrist,transform,digits,move)
   if(plan)angle=spatial.solve(plan,model,q,side,origin,e,wrist,transform,digits,angle,kit,place,bend)
   const result=limits.solve(side,p,q.actionContacts,origin,e,wrist,angle,torsoAngle,bend,plan)
   const steered=gesture.apply(side,p,origin,e,wrist,result,torsoAngle,plan)
   projectElbow(side,p,origin,e,wrist,result,plan)
   q.armLimits[side]=result
   const depthValue=armDepth.amount(p,side)
   q.armDepth[side]=armDepth.solve(side,depthValue,origin,e,wrist,result,torsoAngle)
   if(steered||depthValue||result.changes.length)Object.assign(transform,place(j['wrist'+side],wrist,result.angle-model.hand.baseAngle[side]))
   const palm=hand.world(model,transform,digits.rotate([0,17,0]),side)
   const tips=digits.joints.map(f=>hand.world(model,transform,f.world.at(-1),side))
   return {side,origin,e,wrist,transform,digits,result,spec,moved:depthValue>0,hand:[palm,...tips]}
 }
 function finish(chain){
   const {side,origin,e,wrist,transform,digits,result,spec}=chain
   const right=side==='R',suffix=right?'':'L',angle=result.angle
   if(chain.moved||result.changes.length){
     const next=place(j['wrist'+side],wrist,angle-model.hand.baseAngle[side])
     for(let i=0;i<6;i++)transform[i]=next[i]
     for(const contact of q.actionContacts)if(contact.hand===side){
       contact.tip=kit.probe(model,transform,digits,side,contact.point)
       contact.gap=len(contact.tip,contact.position)
       contact.weight=contact.amount*kit.proximity(contact.tip,contact.position)
     }
   }
   // The cuff direction comes from the final elbow and wrist, after
   // the ear, chin, elbow support and scarf constraints have been solved.
   const relative=(angle-90-direction(e,wrist)+540)%360-180
   digits.cuff=clamp(relative*(right?1:-1),-38,38)
   q['under'+side]=right?span(pos(374,449),pos(365,545),origin,e,.94):span(spec.start,spec.elbow,origin,e)
   q['sleeve'+side]=span(spec.elbow,spec.wrist,e,wrist)
   q['hand'+suffix]=transform
   q[right?'rightHand':'leftHand']=digits
   return [origin,e,wrist,chain.hand[0]]
 }
 const left=arm('L',armL,other,q.left[1],q.left[2])
 // Resolve the support anchor before collecting the other arm.
 q.left=[left.origin,left.e,left.wrist,left.hand[0]]
 const right=arm('R',armR,active,q.points[3],q.points[4])
 avoid.solve(q,p,right,left,B.targets)
 girdle.solve(q,right,left)
 q.left=finish(left)
 q.points=[...q.points.slice(0,2),...finish(right)]
 q.pose=p
 // Read the fitted fingertip only once. This direction drives the eyes
 // on this frame, and the delayed neck response on the next solver tick.
 if(p.focus&&(p.focus[0]||p.focus[1]||p.focus[2])){
   const index=q.leftHand.joints.find(j=>j.name==='index')
   const finger=v=>hand.world(model,q.handL,v,'L')
   q.eyeRay=gaze.ray(q,finger(index.world.at(-1)),finger(index.world[0]))
   q.gaze=gaze.solve(q)
   portrait.solve(q,p,tr,mul,about)
 }
 const tip=kit.probe(model,q.hand,q.rightHand,'R','index')
 q.grip={weight:grip*kit.proximity(tip,anchor),targets:[anchor],digits:q.rightHand}
 return q
}
function retarget(model,raw){
 const q=fitArms(model,base.solve(model,raw)),p=q.pose
 cuffs.solve(model,q)
 // The front edge of the frill follows the deformed opening, in both
 // renderers. Neither hand is cut against the undeformed sleeve atlas.
 for(const side of ['R','L']){
   if(side==='L'&&!q.sleeveContact)continue
   const digits=side==='R'?q.rightHand:q.leftHand
   const transform=side==='R'?q.hand:q.handL
   const toSleeve=inv(q.sleeveContact?.[side].opening||q.sleeveR)
   const [x,y]=model.layers['sleeve'+side].box
   const uv=(a,b)=>xy(toSleeve,hand.world(model,transform,[a,b],side))
   const o=uv(0,0),u=uv(1,0),v=uv(0,1)
   digits.rim=[2*(o[0]-x),2*(o[1]-y),2*(u[0]-o[0]),2*(u[1]-o[1]),
     2*(v[0]-o[0]),2*(v[1]-o[1])]
 }
 q.hairContact=(model.scarfB.stance.hairSurface?surface:hair).solve(model,q)
 return q
}
function draw(g,model,images,p){
 linkSleeves(model,images)
 p={...p,scarfB:true}
 const q=retarget(model,p)
 if(p.wind&&p.flyaways!==false)lockRig.draw(g,model.scarfB.stance.hairSurface?surface.looseHair(model,q):base.looseHair(q),p.wind)
 ;({model,images}=aperture.prepare(model,images))
 const passes=armDepth.order(model,q)
 if(skin.gpu(g,model,images,p,q,passes,passes?hand:null)){
   q.renderer='WebGL2'
   if(!passes)hand.draw(g,model,q.pose,q,images.handPaint)
   gesture.paint(g,q)
   return q
 }
 function paint(layers){
   q.renderer='CPU'
   for(const {key,link,top,bottom}of layers||model.layersOrder.map(([key,link])=>({key,link}))){
     if(!skin.visible(key,p))continue
     const clipped=top!==undefined||bottom!==undefined
     if(clipped){
       g.save();g.beginPath();g.rect(0,top??0,480,(bottom??720)-(top??0));g.clip()
     }
     if(skin.has(key))skin.draw(g,model,key==='mouth1'?skin.mouthFrame(images,p):images[key],key,q)
     else{g.save();g.transform(...q[link]);g.drawImage(images[key],...model.layers[key].box);g.restore()}
     if(clipped)g.restore()
   }
 }
 if(passes)for(const pass of passes){
   paint(pass.layers)
   for(const side of pass.hands)hand.draw(g,model,q.pose,q,images.handPaint,0,side)
 }else{
   paint()
   hand.draw(g,model,q.pose,q,images.handPaint)
 }
 gesture.paint(g,q)
 return q
}
// The predictor is the last consumer of the temporary skeleton. Use the
// same calibrated elbow path as the final contact pass, including cuts.
function create(model,lib){
 return base.create(model,lib,(model,hz,seed)=>{
   const step=cuffs.simulator(model,hz,seed)
   return skeleton=>{
     const q=fitArms(model,skeleton),flow=step(q)
     if(model.scarfB.stance.hairSurface){
       q.pose.sleeveFlow=flow
       cuffs.solve(model,q)
     }
     return flow
   }
 },model.scarfB.stance.hairSurface?surface:null,
   model.scarfB.stance.armFollow?(hz,seed)=>hanging.simulator(armL,hz,seed):null)
}
const api={...base,create,solve:retarget,draw,linkSleeves,projectElbow}
if(isNode)module.exports=api
else global.Qigong=api
})(globalThis)
