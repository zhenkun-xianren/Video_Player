// Daily B: measure joint transforms and the rendered material points.
// The guide is the old knee path before solving the hip-to-shoe chain.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const {bind,root}=require('./b-local.cjs'),{meta,lib,ctl,rig}=bind()
const kit=require('./action-kit.js'),skin=require('./skin.js'),legs=require('./leg-chain.js')
const j=meta.joints,rest=legs.calibration(meta),xy=rig.xy,sides=['R','L']
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
const area=([x,y],[u,v],[a,b])=>(u-x)*(b-y)-(v-y)*(a-x)
const stats={clips:0,samples:0,meshSamples:0,minArea:Infinity,maxArea:0,anchorError:0,shoeError:0,
  jointGap:0,neutral:0,relativeError:0,before:0,after:0,minSpacing:Infinity,minFlex:Infinity,
  maxFlex:0,release:0,rateError:0}
const neutral=rig.solve(meta,ctl.pose('idle',0))
const mesh=sides.map(s=>{
 const k='leg'+s,{verts,tri}=skin.mesh(meta,k)
 const faces=tri.map(i=>[...i,area(...i.map(n=>verts[n]))])
 const anchors=['hip','knee','ankle','toe'].map(knot=>[knot,skin.pin(meta,k,j[knot+s])])
 const prior={...neutral,legs:null}
 for(const v of verts)stats.neutral=Math.max(stats.neutral,distance(skin.bind(v,neutral),skin.bind(v,prior)))
 return q=>{
   const pts=verts.map(v=>skin.bind(v,q))
   for(const [a,b,c,base]of faces){
     const ratio=area(pts[a],pts[b],pts[c])/base
     stats.minArea=Math.min(stats.minArea,ratio)
     stats.maxArea=Math.max(stats.maxArea,ratio)
   }
   for(const [key,probe]of anchors){
     const d=distance(probe(q),q.legs[s][key])
     stats.anchorError=Math.max(stats.anchorError,d)
     if(key==='toe')stats.shoeError=Math.max(stats.shoeError,d)
   }
 }
})
function check(q,paint=false){
 stats.samples++
 const {L,R}=q.legs
 assert(Math.abs(L.weight+R.weight-1)<1e-9&&L.weight>=0&&R.weight>=0)
 stats.minSpacing=Math.min(stats.minSpacing,L.knee[0]-R.knee[0])
 if(paint){stats.meshSamples++;for(const probe of mesh)probe(q)}
 for(const s of sides){
   const ref=rest[s],{hip,knee,ankle,guide,weight,flex,thigh,bend}=q.legs[s]
   if(q['ground'+s].lift>=2)assert(weight<1e-9)
   assert(ref.bend*bend>0)
   stats.jointGap=Math.max(stats.jointGap,distance(xy(thigh,ref.h),hip),distance(xy(thigh,ref.k),knee),
      distance(xy(q['shin'+s],j['knee'+s]),knee),distance(xy(q['shin'+s],j['ankle'+s]),ankle))
   const up=distance(hip,knee)/Math.sqrt(ref.upper),low=distance(ankle,knee)/Math.sqrt(ref.lower)
   stats.relativeError=Math.max(stats.relativeError,Math.abs(up-low))
   stats.minFlex=Math.min(stats.minFlex,flex);stats.maxFlex=Math.max(stats.maxFlex,flex)
   stats.before=Math.max(stats.before,distance(ankle,guide)-Math.sqrt(ref.lower))
   stats.after=Math.max(stats.after,distance(ankle,knee)-Math.sqrt(ref.lower))
 }
 return [R.hip,R.knee,R.ankle,R.toe,L.hip,L.knee,L.ankle,L.toe,[R.weight,L.weight]]
}
for(const [id,a]of Object.entries(lib.actions)){
 stats.clips++
 for(let i=0;i<=a.duration*30;i++){
   const t=i/30
   check(rig.solve(meta,ctl.decorate(ctl.pose(id,t),t)),i%2===0)
 }
}
assert(stats.after<stats.before*.7&&stats.after<11)
// Extra load from a user action that has no upper-body channels.
const id='alternateStep',pack={schema:1,rig:'daily-b',actions:[{id,title:'左右换脚',duration:5,
 tracks:{stride:[[0,0],[1,-1],[2.5,0],[4,1],[5,0]],drop:[[0,0],[1,2],[2.5,0],[4,2],[5,0]]}}]}
const {model,engine}=kit.install(rig,meta,lib,pack)
const pose=t=>rig.solve(model,engine.pose(id,t))
assert(pose(.5).legs.L.weight>.99&&pose(3.25).legs.R.weight>.99)
const delta=(a,b)=>Math.max(...a.map((u,i)=>distance(u,b[i])))
const held=check(pose(1.1))
for(let i=0;i<=150;i++)check(pose(i/30),true)
assert(delta(held,check(pose(1.1)))<1e-8)
function run(hz){
 const pl=engine.player('idle'),samples=[]
 const snap=()=>check(rig.solve(model,pl.sample()))
 for(const name of [id,'listen','wave','think',id,'idle']){
   const start=snap();pl.play(name)
   stats.release=Math.max(stats.release,delta(snap(),start))
   for(let n=0;n<22;n++){
     for(let i=0;i<hz/30;i++)pl.advance(1/hz)
     samples.push(snap())
   }
 }
 return samples
}
const at30=run(30)
for(const hz of [60,120])run(hz).forEach((pts,i)=>stats.rateError=Math.max(stats.rateError,delta(pts,at30[i])))
console.log(stats)
assert(stats.minArea>.05&&stats.maxArea<3&&stats.anchorError<.35&&stats.shoeError<1e-6)
assert(stats.minFlex>0&&stats.maxFlex<55&&stats.minSpacing>32)
assert(stats.neutral<1e-7&&stats.jointGap<1e-6&&stats.relativeError<1e-6)
assert(stats.rateError<1e-6&&stats.release<1e-6)
const dir=path.join(root,'Reports',require('./package.json').version)
fs.mkdirSync(dir,{recursive:true})
fs.writeFileSync(path.join(dir,'leg-chain-check.json'),JSON.stringify(stats,null,2))
