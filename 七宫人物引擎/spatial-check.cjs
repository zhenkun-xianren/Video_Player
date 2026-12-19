const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict')
const {bind,root}=require('./b-local.cjs'),kit=require('./action-kit.js')
const layers=require('./action-layers.js'),examples=require('./spatial-examples.json')
const {rig,meta,lib,ctl}=bind()
const compiled=kit.install(rig,meta,lib,examples),{model,engine,ids}=compiled
const stats={frames:0,cuts:0,jump:0,step:0,stepCuts:0,contactError:0,contacts:0,rateError:0,
             lengths:[Infinity,0,Infinity,0],declined:0,oldPoses:0,handovers:{},shoulder:0,weight:0}
const dist=([x,y],[a,b])=>Math.hypot(x-a,y-b)
const points=q=>[...q.points,...q.left,...['R','L'].map(side=>rig.xy(q['shoe'+side],model.joints['toe'+side]))]
const error=(x,y)=>Math.max(...x.map((v,i)=>dist(v,y[i])))
const solved=p=>rig.solve(model,p)
const rest=solved(engine.pose('idle',0))
function check(q){
 const pts=points(q)
 assert(pts.every(pt=>pt.every(Number.isFinite))&&Math.min(q.groundR.lift,q.groundL.lift)<1e-6)
 for(const c of q.actionContacts){
   assert(c.spatial)
   const R=c.hand==='R'
   const tip=kit.probe(model,R?q.hand:q.handL,R?q.rightHand:q.leftHand,c.hand,c.point)
   if(c.amount>.999999){
     stats.contacts++
     stats.contactError=Math.max(stats.contactError,dist(tip,kit.anchor(model,q,c.target)))
   }
 }
 stats.frames++
 return pts
}
for(const a of examples.actions){
 let prev
 for(let i=0;i<=186;i++){
   const t=i/60,q=solved(engine.decorate(engine.pose(a.id,t),t,{wind:1,breeze:.45,air:t}))
   const pts=check(q)
   if(prev)stats.step=Math.max(stats.step,error(pts,prev))
   prev=pts
   for(const side of [q.points.slice(2),q.left]){
     const [s,e,w]=side,upper=dist(s,e),fore=dist(e,w)
     stats.lengths=[Math.min(stats.lengths[0],upper),Math.max(stats.lengths[1],upper),
       Math.min(stats.lengths[2],fore),Math.max(stats.lengths[3],fore)]
   }
   if(i===90){
     assert.equal(q.actionContacts.length,a.contacts.length)
     if(a.id==='offerStage')assert(Math.abs(q.pose.weight)<1.5)
     if(a.id==='aimR'||a.id==='aimL'){
       const R=a.id==='aimR'
       const shoulder=R?q.points[2]:q.left[0],wrist=R?q.points[4]:q.left[2]
       const base=R?rest.points.slice(2):rest.left
       assert((R?-1:1)*q.pose.weight>5&&dist(shoulder,base[0])>4&&dist(wrist,base[2])>70)
       stats.shoulder=Math.max(stats.shoulder,dist(shoulder,base[0]))
       stats.weight=Math.max(stats.weight,Math.abs(q.pose.weight))
     }
   }
 }
}
assert(stats.step<10&&stats.contacts>210&&stats.contactError<1e-5,JSON.stringify(stats))
assert(stats.lengths[0]>39&&stats.lengths[1]<75&&stats.lengths[2]>43&&stats.lengths[3]<80)
for(const id of Object.keys(lib.actions))for(const t of [0,.4,.95]){
 const before=rig.solve(meta,ctl.pose(id,t)),after=solved(engine.pose(id,t))
 assert(error(points(before),points(after))<1e-8)
 stats.oldPoses++
}
// Test both directions of every mixed handoff from a held target.
const names=[...ids,'wave','think','listen','both']
for(const src of names)for(const dst of names){
 if(!ids.includes(src)&&!ids.includes(dst))continue
 const player=engine.player(src);player.seek(1.46)
 let prev=points(solved(player.sample())),peak=0
 player.play(dst)
 stats.jump=Math.max(stats.jump,error(prev,points(solved(player.sample()))))
 for(let f=1;f<=86;f++){
   player.advance(1/60)
   const pts=check(solved(player.sample()))
   peak=Math.max(peak,error(prev,pts))
   prev=pts
 }
 stats.handovers[src+'-'+dst]=peak
 stats.stepCuts=Math.max(stats.stepCuts,peak);stats.cuts++
}
assert(stats.jump<1e-6&&stats.stepCuts<13)
function series(rate){
 const pl=engine.player('hairTouch'),samples=[]
 pl.seek(1.45)
 for(const id of ['aimR','aimL','offerStage','hairTouch','listen','aimR','idle']){
   pl.play(id)
   for(let i=0;i<19;i++){
     for(let j=0;j<rate/30;j++)pl.advance(1/rate)
     samples.push(...points(solved(pl.sample())))
   }
 }
 return samples
}
const ref=series(30)
for(const rate of [60,120])stats.rateError=Math.max(stats.rateError,error(ref,series(rate)))
assert(stats.rateError<1e-6)
// Compose a moving head, a retimed spatial hand and a fixed opposite
// target. Export includes the original custom stage coordinates.
const action={id:'layeredTouch',title:'组合接触',duration:3.8,clips:[
 {action:'hairTouch',zones:['armL'],at:0,span:3.6},
 {action:'aimR',zones:['armR'],at:.1,span:3.5},
 {action:'nod',zones:['head'],at:.25,span:3.45}]}
const portable=layers.portable(model,compiled.lib,action)
const trip=kit.install(rig,meta,lib,portable)
let initial
for(const t of [1.45,1.62,1.78,1.96,2.08]){
 const q=rig.solve(trip.model,trip.engine.pose(action.id,t)),cs=q.actionContacts
 assert.equal(cs.length,2)
 for(const c of cs)assert(c.gap<1e-5&&c.amount>.99999)
 const staticTarget=cs.find(c=>c.hand==='R'),head=cs.find(c=>c.hand==='L')
 assert.deepEqual(staticTarget.position,examples.anchors.leftStar.at)
 initial??=head.position
 stats.moving=Math.max(stats.moving||0,dist(head.position,initial))
}
assert(stats.moving>.5)
const original=JSON.stringify([meta,lib])
function reject(edit,reason){
 const pack=structuredClone(examples);edit(pack)
 assert.throws(()=>kit.install(rig,meta,lib,pack),reason)
 assert.equal(original,JSON.stringify([meta,lib]));stats.declined++
}
reject(p=>p.anchors.leftStar.at=[-10,110],/超出画布/)
reject(p=>p.anchors.leftStar.at=[15,30],/够不到/)
reject(p=>p.anchors.leftStar.at=[NaN,120],/锚点无效/)
reject(p=>p.actions[0].contacts[0].mode='other',/接触模式/)
reject(p=>p.actions[0].contacts[0].target='elbowSupport',/另一条手臂/)
reject(p=>p.actions[0].contacts.push(p.actions[0].contacts[0]),/重叠/)
const out=path.join(root,'Reports',require('./package.json').version)
fs.mkdirSync(out,{recursive:true})
fs.writeFileSync(path.join(out,'spatial-check.json'),JSON.stringify(stats,null,2))
console.log('PASS',stats)
