// Measure the rendered B skeleton, not just the authored stride curves.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const {bind,root}=require('./b-local.cjs')
const {meta,rig,ctl,lib}=bind(),j=meta.joints,hz=60
const version=require('./package.json').version
const {take}=require('./take.cjs')
const reel=require('./conversation.js').rehearsal(ctl,meta,lib,take())
const stats={hz,cases:0,samples:0,peaks:{},where:{}}
const dist=([x,y],[a,b])=>Math.hypot(x-a,y-b)
function measure(name,value,where){
 assert(Number.isFinite(value),name)
 if(!(stats.peaks[name]>=value)){
   stats.peaks[name]=value
   stats.where[name]=where
 }
}
function points(q){
 return [rig.xy(q.pelvis,j.hip),q.points[0],...['R','L'].flatMap(side=>[
    rig.xy(q['knee'+side],j['knee'+side]),rig.xy(q['shoe'+side],j['toe'+side]),
    rig.xy(q['shoe'+side],j['ankle'+side])
 ])]
}
function series(name,group){
 let last,v
 return (p,t)=>{
   const q=rig.solve(meta,p),now=points(q)
   const location=[name,t]
   assert(Math.min(q.groundR.lift,q.groundL.lift)<1e-7,'lost support '+location)
   if(last){
     const speed=now.map(([x,y],i)=>[x-last[i][0],y-last[i][1]])
     for(let i=0;i<speed.length;i++){
       const type=['hip','head','knee','toe','ankle','knee','toe','ankle'][i]
       const key=group+'.'+type
       measure(key+'.step',Math.hypot(...speed[i]),location)
       if(v)measure(key+'.change',dist(v[i],speed[i]),location)
     }
     v=speed
   }
   last=now
   stats.samples++
   return now
 }
}
const play=series('22 seconds','dialogue')
for(let i=0;i<=reel.duration*hz;i++){
 const s=reel.sample(i/hz)
 play(ctl.decorate(s.raw,s.elapsed,{articulation:s.voice,delivery:s.delivery,deliveryGain:s.gain}),i)
}
for(const [src,dest]of [['listen','wave'],['wave','listen'],['listen','think'],['wave','idle'],['wave','wave'],['listen','listen']]){
 for(const start of [.25,.42,.49,.54,.62,.73,.93,1.16,1.56,1.92,2.08,2.84,3]){
   const id=[src,dest,start].join('/'),sample=series(id,'cut')
   const player=ctl.player(src)
   player.seek(start);sample(player.sample(),-1)
   player.advance(1/hz)
   const before=sample(player.sample(),0)
   player.play(dest)
   const after=points(rig.solve(meta,player.sample()))
   before.forEach((a,i)=>measure('jump',dist(a,after[i]),id))
   for(let i=1;i<=Math.round(1.65*hz);i++){
     player.advance(1/hz,false,true)
     sample(player.sample(),i)
   }
   if(dest==='listen'||dest==='think'){
     // Even a late reversal completes while the upper body holds still.
     const end=dest==='listen'?1:0
     assert(Math.abs(player.sample().stride-end)<1e-7,id)
     player.advance(4,false,true)
     assert(Math.abs(player.sample().stride-end)<1e-7,id)
   }
   stats.cases++
 }
}
// Going from a planted greeting into the same greeting must not
// release the foot just because the new clip begins with a step.
for(const id of ['listen','wave']){
 const player=ctl.player(id)
 player.seek(1.1);const sign=player.sample().stride
 player.play(id)
 for(let i=0;i<hz;i++){
   player.advance(1/hz)
   assert.equal(player.sample().stride,sign)
 }
}
// A free leg at the top of its arc must load the opposite hip.
const neutral=ctl.pose('idle',0)
for(const sign of [-1,1]){
 const p={...neutral,stride:sign*.5}
 const q=rig.solve(meta,p)
 const [hip]=rig.xy(q.pelvis,j.hip)
 assert(sign*(hip-240)<-3)
 assert((sign>0?q.groundR:q.groundL).lift===0)
}
const peaks=stats.peaks
console.log(stats.cases,stats.samples,peaks)
assert(peaks.jump<1e-6)
assert(peaks['cut.toe.step']<2.5&&peaks['cut.toe.change']<.9)
assert(peaks['dialogue.toe.step']<2&&peaks['dialogue.toe.change']<.5)
assert(peaks['cut.hip.step']<1.6&&peaks['cut.knee.step']<2)
const dir=path.join(root,'Reports',version)
fs.mkdirSync(dir,{recursive:true})
fs.writeFileSync(path.join(dir,'transfer-check.json'),JSON.stringify(stats,null,2)+'\n')
