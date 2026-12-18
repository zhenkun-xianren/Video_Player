// Measure curves in a frame fixed to the skull. Neither global head tilt
// nor translation can contribute to the change in a curl's chord length.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {model,root}=require('./local.cjs'),rig=require('./engine.js'),skin=require('./skin.js')
const meta=require(path.join(model,'model.json')),lib=require('./motions.json')
const portrait=require('./portrait.js'),ctl=rig.create(meta,lib)
const dir=path.join(root,'Reports',require('./package.json').version)
const distance=([x,y],[a,b])=>Math.hypot(x-a,y-b)
const span=a=>Math.max(...a)-Math.min(...a)
const area=([x,y],[a,b],[u,v])=>(a-x)*(v-y)-(b-y)*(u-x)
const meshes=['head','blink','mouth1','mouth2','mouth3'].map(k=>{
 const {verts,tri}=skin.mesh(meta,k)
 for(const [,,links]of verts)assert(Math.abs(1-links.reduce((s,[,w])=>s+w,0))<1e-7,k)
 return {k,verts,tri,base:tri.map(([i,j,n])=>area(verts[i],verts[j],verts[n]))}
})
const reference=rig.looseHair(rig.solve(meta,ctl.pose('idle',0)))
const stats={frames:0,minSignedRatio:1,maxSignedRatio:1,maxSegmentError:0,skullDrift:0,
  looseLockChordSpan:[],paintedCurlSpan:[],maxLockStep:0}
const chords=reference.map(()=>[]),loops=[[],[]]
const pins=[[[94,133],[135,204]],[[371,139],[383,224]]].map(pair=>pair.map(v=>skin.pin(meta,'head',v)))
const anchors=[[190,72],[303,62],[243,126],[240,124],[242,61]].map(v=>[v,skin.pin(meta,'head',v)])
// The chin was previously locked to the skull. It now follows only the
// local jaw axis and must still coincide with the resting anchor in silence.
const chin=skin.pin(meta,'head',[248,152])
const forelock=skin.pin(meta,'head',[242,76])
stats.fringeTravel=0
function check(q,track=false){
 stats.frames++
 const drop=1.113*(q.pose.voice?.[2]||0)
 assert(distance(chin(q),rig.xy(q.head,[248+.294*drop,152+.956*drop]))<1e-6,'chin anchor')
 for(const {k,verts,tri,base}of meshes){
   const pts=verts.map(v=>skin.bind(v,q))
   for(let t=0;t<tri.length;t++){
     const [i,j,n]=tri[t],ratio=area(pts[i],pts[j],pts[n])/base[t]
     assert(ratio>.035&&ratio<4,k+' triangle '+t+' ratio '+ratio)
     if(ratio<stats.minSignedRatio)stats.minSignedRatio=ratio
     if(ratio>stats.maxSignedRatio)stats.maxSignedRatio=ratio
   }
 }
 stats.fringeTravel=Math.max(stats.fringeTravel,distance(forelock(q),rig.xy(q.head,[242,76])))
 for(const [v,pin]of anchors){
   const p=pin(q)
   stats.skullDrift=Math.max(stats.skullDrift,distance(p,rig.xy(q.head,v)))
 }
 const locks=rig.looseHair(q)
 for(const [i,{points}]of locks.entries()){
   const rest=reference[i].points
   for(let j=1;j<points.length;j++){
     const err=Math.abs(distance(points[j],points[j-1])-distance(rest[j],rest[j-1]))
     stats.maxSegmentError=Math.max(stats.maxSegmentError,err)
     const [x,y]=points[j];assert(x>2&&x<478&&y>2&&y<338,'hair crop')
   }
   if(track)chords[i].push(distance(points[0],points.at(-1)))
 }
 if(track)pins.forEach(([a,b],i)=>loops[i].push(distance(a(q),b(q))))
 return locks
}
for(const [id,action]of Object.entries(lib.actions)){
 let last
 const rate=id==='demo'?60:12
 for(let i=0;i<action.duration*rate;i++){
   const t=i/rate,p=ctl.decorate(ctl.pose(id,t),t),q=rig.solve(meta,p)
   const locks=check(q,id==='demo')
   if(last&&id==='demo')for(const [k,l]of locks.entries()){
     stats.maxLockStep=Math.max(stats.maxLockStep,distance(l.points.at(-1),last[k].points.at(-1)))
   }
   last=locks
 }
}
for(const k of Object.keys(portrait.moods)){
 const selector=ctl.expressions()
 for(const t of [0,1.41,4.33,4.58,6.27,8.24,12.42,14.16]){
   const p=ctl.pose('demo',t)
   selector.set(k,p,true)
   for(const wind of [0,1.8]){
     check(rig.solve(meta,ctl.decorate(selector.apply(p),t,{wind,speaking:true})))
   }
 }
}
for(const id of ['wave','listen','demo']){
 const player=ctl.player(id);player.seek(.81)
 const origin=player.sample();player.play('nod')
 assert.deepEqual(player.sample().locks,origin.locks)
 assert.deepEqual(player.sample().feeling,origin.feeling)
 player.seek(.72);assert.deepEqual(player.sample(),ctl.pose('nod',.72))
}
stats.looseLockChordSpan=chords.map(span)
stats.paintedCurlSpan=loops.map(span)
console.log(stats)
assert(stats.looseLockChordSpan.every(x=>x>4))
assert(stats.paintedCurlSpan.every(x=>x>4))
assert(stats.skullDrift<1e-6&&stats.maxSegmentError<1e-6)
assert(stats.fringeTravel>.2&&stats.fringeTravel<1.5)
assert(stats.maxLockStep<8)
fs.mkdirSync(dir,{recursive:true})
fs.writeFileSync(path.join(dir,'portrait-check.json'),JSON.stringify(stats,null,2)+'\n')
console.log('PASS: face, strands, non-rigid curls, interrupts and seek')
