// Run old and imported arm paths through the same shoulder solver.
const {bind,root}=require('./b-local.cjs'),{meta,lib,rig,ctl}=bind()
const skin=require('./skin.js'),girdle=require('./shoulder-girdle.js')
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const version=require('./package.json').version
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
const maxDelta=(a,b)=>Math.max(...a.map((pt,i)=>distance(pt,b[i])))
const stats={frames:0,cuts:0,step:0,acceleration:0,cutJump:0,rateError:0,lengthError:0,gripError:0,peak:[0,0],cape:[0,0],forward:0,retraction:0}
const sleeves=[[176,210],[304,210]].map(pt=>skin.pin(meta,'coat',pt))
const scarf=skin.pin(meta,'coat',meta.scarfB.targets.scarf.at)
function inspect(p){
 const q=rig.solve(meta,p),out=[]
 stats.frames++
 const off={...q,girdle:null}
 stats.gripError=Math.max(stats.gripError,distance(scarf(q),scarf(off)))
 for(const [i,side]of ['R','L'].entries()){
   const d=q.girdle[side],[a,e,w]=i?q.left:q.points.slice(2)
   assert.equal(distance(d.socket,a),0)
   stats.lengthError=Math.max(stats.lengthError,Math.abs(distance(d.root,e)-distance(a,e)))
   stats.peak[i]=Math.max(stats.peak[i],d.elevation)
   stats.forward=Math.max(stats.forward,d.protraction)
   stats.retraction=Math.min(stats.retraction,d.protraction)
   stats.cape[i]=Math.max(stats.cape[i],distance(sleeves[i](q),sleeves[i](off)))
   assert(d.rotation>=-4.001&&d.rotation<=34)
   assert(distance(d.socket,d.root)<18)
   assert(distance(w,rig.xy(i?q.handL:q.hand,meta.joints['wrist'+side]))<1e-6)
   out.push(d.sternum,d.acromion,d.inferior,d.socket,sleeves[i](q))
 }
 return out
}
// Anatomical projection in a mirrored torso frame. Compare horizontal
// reaches with elbow flexion alone and a synthetic cross-body target.
function synthetic(x,y,u,v,depth=0){
 const make=(s,side)=>{const a=[240+s*48,230]
   return {side,origin:a.slice(),e:[a[0]+s*x,a[1]+y],wrist:[a[0]+s*u,a[1]+v],
    spec:{start:a},result:{shoulder:50,elbow:88,maxElbow:168}}}
 const q={torso:[1,0,0,1,0,0],pose:{},armDepth:{R:depth,L:depth}}
 const r=make(-1,'R'),l=make(1,'L')
 girdle.solve(q,r,l)
 for(const k of ['socket','acromion','spine','inferior']){
   const a=q.girdle.R[k],b=q.girdle.L[k]
   assert(Math.abs(a[0]+b[0]-480)<1e-7&&Math.abs(a[1]-b[1])<1e-7)
 }
 return q.girdle.R
}
const folded=synthetic(0,67,0,-8),raised=synthetic(67,0,122,0)
assert(folded.elevation===0&&raised.elevation>8&&raised.rotation>20)
assert(synthetic(5,58,-62,10).protraction>5)
assert(synthetic(10,62,-30,68,1).protraction<0)
for(const [id,clip]of Object.entries(lib.actions)){
 let prior,velocity
 for(let i=0;i<=clip.duration*60;i++){
   const now=inspect(ctl.pose(id,i/60))
   if(prior){
     const v=now.map(([x,y],n)=>[x-prior[n][0],y-prior[n][1]])
     stats.step=Math.max(stats.step,maxDelta(now,prior))
     if(velocity)stats.acceleration=Math.max(stats.acceleration,maxDelta(velocity,v))
     velocity=v
   }
   prior=now
 }
}
function run(fps){
 const pl=ctl.player('idle'),trace=[]
 for(const id of ['wave','listen','think','bashful','bounce','conjure','idle']){
   const prev=inspect(pl.sample())
   pl.play(id)
   stats.cutJump=Math.max(stats.cutJump,maxDelta(prev,inspect(pl.sample())))
   stats.cuts++
   for(let i=0;i<34;i++){
     for(let j=0;j<fps/30;j++)pl.advance(1/fps)
     trace.push(...inspect(pl.sample()))
   }
 }
 return trace
}
const ref=run(30)
for(const fps of [60,120])stats.rateError=Math.max(stats.rateError,maxDelta(ref,run(fps)))
const held=inspect(ctl.pose('wave',1.31))
inspect(ctl.pose('think',1.5));assert.deepEqual(held,inspect(ctl.pose('wave',1.31)))
console.log(stats)
assert(stats.peak.every(v=>v>4)&&stats.cape.every(v=>v>3)&&stats.forward>4)
assert(stats.lengthError<1e-6&&stats.gripError<1e-6)
assert(stats.cutJump<1e-6&&stats.rateError<1e-6)
assert(stats.step<7&&stats.acceleration<3)
const dir=path.join(root,'Reports',version)
fs.mkdirSync(dir,{recursive:true})
fs.writeFileSync(path.join(dir,'shoulder-check.json'),JSON.stringify(stats,null,2))
