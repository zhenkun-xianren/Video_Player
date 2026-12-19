// Reproduce speech callbacks on the actual B controller. The optional
// previous source directory is only for the before/after measurements.
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict')
const {bind,root}=require('./b-local.cjs'),dialogue=require('./conversation.js')
const current=bind(),{ctl,lib,meta,rig}=current
const report={rates:{},cuts:0,frames:0,positionError:0,rateError:0,firstFrame:{}}
const distance=([x,y],[a,b])=>Math.hypot(x-a,y-b)
const points=(q,model=meta,r=rig)=>({
 head:q.points[0],elbowR:q.points[3],wristR:q.points[4],palmR:q.points[5],
 elbowL:q.left[1],wristL:q.left[2],palmL:q.left[3],
 toeR:r.xy(q.shoeR,model.joints.toeR),toeL:r.xy(q.shoeL,model.joints.toeL)
})
const delta=(a,b)=>Object.fromEntries(Object.keys(a).map(k=>[k,distance(a[k],b[k])]))
const error=(a,b)=>Math.max(...Object.values(delta(a,b)))
function solve(state,session=current){
 const {meta,rig,ctl}=session
 const p=ctl.decorate(state.raw,state.elapsed,{articulation:state.voice})
 const q=rig.solve(meta,p)
 assert(Math.min(q.groundL.lift,q.groundR.lift)<1e-7)
 return points(q,meta,rig)
}
const cases=[['listen','comfort','hearing',2.25],['think','think','thinking',2.90]]
function firstFrame(session,controller){
 const result={}
 for(const [id,action,mode,t]of cases){
   const turn=controller.create(session.ctl,session.meta,session.lib)
   turn.change(action,true)
   for(let i=0;i<Math.round(60*t);i++)turn.advance(1/60)
   const start=solve(turn.sample(),session)
   turn.change(id,false,false,mode)
   turn.advance(1/60)
   result[id]=delta(start,solve(turn.sample(),session))
 }
 return result
}
report.firstFrame.current=firstFrame(current,dialogue)
for(const d of Object.values(report.firstFrame.current)){
 assert(d.palmL<9&&d.palmR<5&&d.head<1.2&&d.toeL<2&&d.toeR<2)
}
if(process.argv[2]){
 const old=path.resolve(process.argv[2])
 const oldSession=require(path.join(old,'b-local.cjs')).bind()
 report.firstFrame.previous=firstFrame(oldSession,require(path.join(old,'conversation.js')))
}
// Cover the plateau, first movement, mid-descent and nearly neutral arm.
// For the zero-time cut the entire solved skeleton must remain unchanged.
const reference=new Map()
for(const rate of [30,60,120]){
 const peaks=report.rates[rate]={head:0,arm:0,foot:0}
 for(const [id]of cases){
   const {hold,duration}=lib.actions[id]
   const times=id==='listen'?[hold+.01,1.50,1.73,1.95,2.12,2.25,duration-.01]
                              :[hold+.01,2.0,2.32,2.54,2.70,2.9,duration-.01]
   for(const age of times){
     const pl=ctl.player(id)
     pl.seek(age)
     let last=points(rig.solve(meta,pl.sample()))
     pl.advance(0,false,true)
     const start=points(rig.solve(meta,pl.sample()))
     report.positionError=Math.max(report.positionError,error(last,start))
     report.cuts++
     for(let f=1;f<=rate*1.6;f++){
       pl.advance(1/rate,false,true)
       const q=rig.solve(meta,pl.sample()),now=points(q)
       assert(Math.min(q.groundL.lift,q.groundR.lift)<1e-7)
       for(const [k,d] of Object.entries(delta(last,now))){
         const group=k.startsWith('toe')?'foot':k==='head'?'head':'arm'
         peaks[group]=Math.max(peaks[group],d)
       }
       if(f%(rate/30)===0){
         const key=[id,age,Math.round(f*30/rate)].join('/')
         if(rate===30)reference.set(key,now)
         else report.rateError=Math.max(report.rateError,error(reference.get(key),now))
       }
       report.frames++;last=now
     }
     assert.equal(pl.age,hold)
     const p=pl.sample()
     if(id==='listen')assert(p.Bear===1&&p.stride===1)
     else assert(p.Bchin===1&&p.Bbrace===1)
   }
 }
 assert(peaks.head*rate<90&&peaks.arm*rate<800&&peaks.foot*rate<170,JSON.stringify(peaks))
}
assert(report.positionError<1e-6&&report.rateError<1e-5,JSON.stringify(report))
// A short status gap must not launch a false lowering motion. Longer
// silence still lets the actor relax. Cancelled audio cannot come back.
for(const [action,,phase]of cases){
 const turn=dialogue.create(ctl,meta,lib)
 turn.change(action,false,false,phase)
 turn.advance(2)
 const before=turn.sample()
 for(const status of ['interrupt','waiting','ready']){
   turn.change('idle',false,false,status)
   turn.advance(.04)
   const s=turn.sample()
   assert(s.base===action&&s.phase===status&&s.held>before.held)
 }
 turn.change(action,false,false,phase)
 turn.advance(.06)
 assert(turn.sample().held>before.held+.17)
 turn.change('idle',false,false,'waiting')
 turn.advance(.20)
 const relaxed=turn.sample()
 assert(relaxed.base==='idle'&&Math.abs(relaxed.age-.05)<1e-6)
 turn.change(action,true)
 const sound={voice:[.7,.3,.1],time:.12,timed:true}
 turn.advance(.02,sound)
 assert.equal(turn.sample().voice[0],.7)
 turn.change('idle',false,false,'interrupt')
 turn.advance(.14,sound)
 assert.deepEqual(turn.sample().voice,[0,0,0])
 turn.reset()
 assert.equal(turn.sample().base,'idle')
}
// Several intentions can arrive inside the same browser frame.
// Intermediate clips without elapsed time must not erase the tangent.
report.chainedError=0
for(const [from,age,target]of [['wave',.55,'listen'],['think',2.7,'wave'],['listen',.57,'think']]){
 const direct=ctl.player(from),chain=ctl.player(from)
 direct.seek(age);chain.seek(age)
 direct.play(target)
 chain.play('idle');chain.play('nod');chain.play(target)
 for(let i=0;i<10;i++){
   const delta=error(points(rig.solve(meta,direct.sample())),points(rig.solve(meta,chain.sample())))
   report.chainedError=Math.max(report.chainedError,delta)
   direct.advance(1/120);chain.advance(1/120)
 }
}
assert(report.chainedError<1e-6,'instant callback chain '+report.chainedError)
// The short replay uses the live controller and retains a deterministic
// pose across repeated seeks, including both early and late cuts.
const movie=dialogue.reentryPreview(ctl,meta,lib)
let last
report.previewPeak=0
for(let i=0;i<=movie.duration*60;i++){
 const pose=movie.sample(i/60),now=solve(pose)
 if(last)report.previewPeak=Math.max(report.previewPeak,error(last,now))
 last=now
}
assert(report.previewPeak<13)
assert(movie.sample(2.27).raw.Bear<.16&&movie.sample(3.6).raw.Bear===1)
assert(movie.sample(7.05).raw.Bchin<.55&&movie.sample(8.55).raw.Bbrace===1)
const folder=path.join(root,'Reports',require('./package.json').version)
fs.mkdirSync(folder,{recursive:true})
fs.writeFileSync(path.join(folder,'reentry-check.json'),JSON.stringify(report,null,2))
console.log('PASS',JSON.stringify(report))
