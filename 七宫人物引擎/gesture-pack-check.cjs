const fs=require('fs'),path=require('path'),assert=require('node:assert/strict')
const {bind,root}=require('./b-local.cjs'),kit=require('./action-kit.js'),layers=require('./action-layers.js')
const {ctl,meta,lib,rig}=bind(),pack=require('./gesture-pack.json'),version=require('./package.json').version
const times={akimbo:1.8,bashful:1.86,shrug:2.5,bounce:1.08,conjure:4.16,wave:1.27,think:1.56,listen:1.24,idle:1.15}
const ids=Object.keys(times),rows=[],out=path.join(root,'Reports',version)
const delta=(x,y)=>Math.hypot(...x.map((v,i)=>v-y[i]))
const difference=(xs,ys)=>Math.max(...xs.map((x,i)=>delta(x,ys[i])))
const stats={actions:pack.actions.map(a=>a.id),samples:0,margin:480,cases:0,cutJump:0,peakStep:0,peakChange:0,ankleError:0}
function sample(raw){
 const q=rig.solve(meta,raw),points=[...q.points,...q.left]
 stats.samples++
 for(const side of ['R','L']){
   const matrix=side==='R'?q.hand:q.handL,hand=side==='R'?q.rightHand:q.leftHand
   const wrist=side==='R'?q.points[4]:q.left[2]
   assert(delta(wrist,rig.xy(matrix,meta.joints['wrist'+side]))<1e-6)
   for(const {name}of hand.joints){
     const pt=kit.probe(meta,matrix,hand,side,name)
     stats.margin=Math.min(stats.margin,pt[0],480-pt[0],pt[1],720-pt[1])
     points.push(pt)
   }
   const ankle=meta.joints['ankle'+side]
   stats.ankleError=Math.max(stats.ankleError,delta(rig.xy(q['shin'+side],ankle),rig.xy(q['shoe'+side],ankle)))
 }
 assert(Math.min(q.groundR.lift,q.groundL.lift)<1e-7)
 return points
}
for(const [id,at]of Object.entries(times)){
 const start=ctl.pose(id,at),before=sample(start)
 for(const next of ids){
   if(id===next||!stats.actions.includes(id)&&!stats.actions.includes(next))continue
   const pl=ctl.player(id);pl.seek(at);pl.play(next)
   let prev,v,peak=0,change=0,jump=0,which
   for(let i=0;i<=96;i++){
     const raw=pl.sample(i/60),f=sample(raw)
     if(i===0){
       jump=difference(f,before)
       for(const key of ['face','feeling','focus'])assert(delta(raw[key],start[key])<1e-7,id+' to '+next+' '+key)
     }
     if(prev){
       const vel=f.map((pt,j)=>pt.map((x,k)=>x-prev[j][k]))
       const speed=difference(f,prev)
       if(speed>peak){peak=speed;which=i}
       if(v)change=Math.max(change,difference(vel,v))
       v=vel
     }
     prev=f
   }
   stats.cutJump=Math.max(stats.cutJump,jump);stats.peakStep=Math.max(stats.peakStep,peak)
   stats.peakChange=Math.max(stats.peakChange,change)
   rows.push({id,next,peak,change,jump,which});stats.cases++
 }
}
const film=require('./gesture-pose.js').reel(ctl,lib)
let last
stats.reelStep=0
for(let i=0;i<=Math.ceil(film.duration*60);i++){
 const s=film.sample(i/60),f=sample(ctl.decorate(s.raw,s.elapsed))
 if(last)stats.reelStep=Math.max(stats.reelStep,difference(f,last))
 last=f
}
for(const t of [1.62,5.07,9.5,11.1,17.4]){
 const s=film.sample(t),p=ctl.player('idle')
 p.play('listen',false,true,{raw:s.raw,prior:film.sample(t-1/120).raw,elapsed:t})
 assert(difference(sample(p.sample()),sample(s.raw))<1e-6)
 p.advance(.19);const frame=sample(p.sample());p.play('bounce')
 assert(difference(sample(p.sample()),frame)<1e-6)
 assert.equal(p.sample(2).halo,0)
}
// Recompose face and arms in a clean library to catch lost dependencies.
const original=bind({baseOnly:true}),mix={id:'testCombination',title:'试验组合',duration:5,clips:[
 {action:'bashful',at:0,span:5,zones:['face']},{action:'shrug',at:0,span:5,zones:['armR','armL']}]}
const bundle=layers.portable(meta,lib,mix)
const check=kit.install(rig,original.meta,original.lib,bundle)
assert(delta(check.engine.pose(mix.id,2.5).feeling,ctl.pose('bashful',2.45).feeling)<1e-7)
assert.equal(check.engine.pose(mix.id,2.5).poseArmL,1)
const bad=structuredClone(bundle);bad.actions[0].expression={title:'错误',keys:[[0,10],[5,0]]}
assert.throws(()=>kit.install(rig,meta,lib,bad),/表情/)
console.log(stats,rows.slice().sort((a,b)=>b.change-a.change).slice(0,3))
fs.mkdirSync(out,{recursive:true})
fs.writeFileSync(path.join(out,'gesture-pack-check.json'),JSON.stringify({...stats,rows},null,2))
assert.equal(stats.cases,60)
assert(stats.ankleError<1e-6&&stats.cutJump<1e-6&&stats.margin>8)
assert(stats.peakStep<13&&stats.reelStep<13&&stats.peakChange<3)
console.log('PASS all directions, film, repeat interruption, expressions, layer portability')
