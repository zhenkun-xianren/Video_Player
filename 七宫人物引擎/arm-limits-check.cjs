const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {root,bind}=require('./b-local.cjs'),{meta,lib,rig,ctl}=bind()
const limits=require('./arm-limits.js'),kit=require('./action-kit.js')
const sample=require('./arm-limits-examples.json'),version=require('./package.json').version
const folder=path.join(root,'Reports',version)
const stats={samples:0,authored:0,mirrored:0,peakChange:0,peakStep:0,peakWristGap:0,cuts:0,jump:0,rateError:0,adjustments:{}}
const distance=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]))
const points=q=>[...q.points,...q.left]
const error=(a,b)=>Math.max(...points(a).map((v,i)=>distance(v,points(b)[i])))
// Mirror the same 2D shoulder, elbow and palm angles on both chains.
// Check actual link rotation as well as the diagnostics.
const rad=Math.PI/180
const unit=(deg,d)=>[d*Math.cos(deg*rad),d*Math.sin(deg*rad)]
for(const side of ['R','L'])for(const lift of [-76,-35,30,98,153])for(const fold of [-23,17,85,126,187,232])for(const flex of [-76,-10,30,80]){
 const s=side==='R'?1:-1,o=[0,0],e=unit(90+s*lift,66)
 const f=90+s*(lift+fold),w=unit(f,61).map((x,i)=>x+e[i])
 const output=limits.solve(side,{Boffer:1,Bwave:0,Bshow:1},[],o,e,w,f+90+s*flex,0,side==='R'?f-360:f,null)
 const dir=(a,b)=>Math.atan2(b[1]-a[1],b[0]-a[0])/rad
 const norm=v=>v-360*Math.floor((v+180)/360)
 assert(Math.abs(distance(o,e)-66)<1e-7&&Math.abs(distance(e,w)-61)<1e-7)
 assert(Math.abs(norm(s*(dir(o,e)-90)-output.shoulder))<1e-6)
 assert(Math.abs(norm(s*(dir(e,w)-dir(o,e))-output.elbow))<1e-6)
 assert(Math.abs(norm(s*(output.angle-90-dir(e,w))-output.wrist))<1e-6)
 assert(output.shoulder>=-60&&output.shoulder<=144&&output.elbow>=0&&output.elbow<=148&&Math.abs(output.wrist)<=42)
 stats.mirrored++
}
// Retain the authored bends, including the projected elbow crossing in
// thought. No exceptions based on action names in the solver.
for(const [id,a]of Object.entries(lib.actions)){
 if(a.extension)continue
 for(let i=0;i<=a.duration*30;i++){
   const q=rig.solve(meta,ctl.pose(id,i/30))
   assert(!q.armLimits.L.changes.length&&!q.armLimits.R.changes.length,id+' '+i)
   stats.authored++
 }
}
const pack=structuredClone(sample)
const {model,engine,checks}=kit.install(rig,meta,lib,pack)
assert.deepEqual(pack,sample)
const solve=p=>rig.solve(model,p)
for(const {id,peak}of checks){
 assert(peak&&peak.side==='L')
 stats.adjustments[id]=peak
 let prior,velocity
 for(let i=0;i<=228;i++){
   const q=solve(engine.pose(id,i/60)),arm=q.armLimits.L
   const w=q.left[2]
   assert(arm.elbow>=0&&arm.elbow<=170&&Math.abs(arm.wrist)<=42)
   stats.peakWristGap=Math.max(stats.peakWristGap,distance(w,rig.xy(q.handL,model.joints.wristL)))
   const hand=q.left[3]
   if(prior){
     const v=hand.map((x,j)=>x-prior[j])
     stats.peakStep=Math.max(stats.peakStep,Math.hypot(...v))
     if(velocity)stats.peakChange=Math.max(stats.peakChange,distance(v,velocity))
     velocity=v
   }
   prior=hand;stats.samples++
 }
}
assert(stats.adjustments.guardFold.after===148&&stats.adjustments.guardWrist.after===42&&stats.adjustments.guardExtend.after===0)
assert(stats.peakChange<1.5&&stats.peakStep<7&&stats.peakWristGap<1e-6,JSON.stringify(stats))
for(const src of sample.actions)for(const dest of ['think','listen','wave','idle'])for(const t of [.86,1.63,2.77]){
 function run(fps){
   const player=engine.player(src.id)
   player.seek(t)
   const start=solve(player.sample())
   player.play(dest)
   stats.jump=Math.max(stats.jump,error(start,solve(player.sample())))
   for(let i=0;i<fps/5;i++)player.advance(1/fps)
   return solve(player.sample())
 }
 stats.rateError=Math.max(stats.rateError,error(run(30),run(120)))
 stats.cuts++
}
assert(stats.jump<1e-6&&stats.rateError<1e-6,JSON.stringify(stats))
// An impossible pin must not pass by reporting the pre-limit fingertip.
const target=structuredClone(require('./spatial-examples.json'))
target.actions=target.actions.slice(0,1)
target.anchors.leftStar.at=[120,54]
assert.throws(()=>kit.install(rig,meta,lib,target),/秒够不到 leftStar。右肩/)
assert(!Object.hasOwn(lib.actions,'aimR'))
fs.mkdirSync(folder,{recursive:true})
fs.writeFileSync(path.join(folder,'arm-limits-check.json'),JSON.stringify(stats,null,2))
console.log('PASS',JSON.stringify(stats))
