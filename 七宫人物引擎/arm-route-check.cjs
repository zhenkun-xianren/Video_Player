// B: test projected wrists, elbow support and continuity at handovers.
// All distances are in the actor's own 480 x 720 coordinate system.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {bind,root}=require('./b-local.cjs'),{meta,rig,ctl,lib}=bind()
const hz=60
const summary={hz,cuts:0,samples:0,peaks:{},where:{},routes:{}}
const dist=([x,y],[a,b])=>Math.hypot(x-a,y-b)
function peak(key,value,label){
 assert(Number.isFinite(value),label+' '+key)
 if(!(summary.peaks[key]>=value)){
   summary.peaks[key]=value
   summary.where[key]=label
 }
}
function arm(p){
 const q=rig.solve(meta,p)
 const index=(matrix,digits,side)=>rig.handModel.world(meta,matrix,digits.joints.find(f=>f.name==='index').world.at(-1),side)
 return [q.points[3],q.points[4],index(q.hand,q.rightHand,'R'),q.left[1],q.left[2],index(q.handL,q.leftHand,'L')]
}
function series(name){
 let last,velocity
 return (pts,label)=>{
   summary.samples++
   if(last){
     const v=pts.map(([x,y],i)=>[x-last[i][0],y-last[i][1]])
     for(let i=0;i<pts.length;i++){
       const key=name+'.'+['elbow','wrist','index'][i%3]
       peak(key+'.step',Math.hypot(...v[i]),label)
       if(velocity)peak(key+'.change',dist(v[i],velocity[i]),label)
     }
     velocity=v
   }
   last=pts
 }
}
const dialogue=require('./conversation.js').rehearsal(ctl,meta,lib,require('./take.cjs').take())
const watch=series('dialogue')
function arc(name){
 const report=summary.routes[name]={distance:0,backtrack:0,forearmMin:Infinity,forearmMax:0}
 let start,last
 return points=>{
   const [,,,e,w]=points
   start??=w
   if(last)report.distance+=dist(w,last)
   last=w
   report.backtrack=report.distance-dist(start,w)
   report.forearmMin=Math.min(report.forearmMin,dist(e,w))
   report.forearmMax=Math.max(report.forearmMax,dist(e,w))
 }
}
const earToChin=arc('dialogue')
for(let f=0;f<=hz*dialogue.duration;f++){
 const s=dialogue.sample(f/hz)
 const p=ctl.decorate(s.raw,s.elapsed,{articulation:s.voice,delivery:s.delivery,deliveryGain:s.gain})
 const pts=arm(p)
 watch(pts,f)
 if(f>=265&&f<=328)earToChin(pts)
 if(p.Bchin===1&&p.Bbrace===1)peak('brace',dist(pts[2],[pts[3][0]-3,pts[3][1]-5]),f)
}
for(const [src,dest]of [['listen','think'],['think','listen'],['think','wave'],['wave','think'],['wave','listen'],['listen','wave']]){
 for(const t of [.3,.49,.62,.75,.9,1.24,1.5,1.97,2.25,2.84]){
   const player=ctl.player(src)
   player.seek(t)
   const first=arm(player.sample())
   const record=series('cut')
   const id=[src,dest,t].join('/')
   const pathCheck=t===1.24&&src!=='wave'&&dest!=='wave'?arc(id):null
   player.play(dest)
   for(let f=0;f<=90;f++){
     const pts=arm(player.sample())
     if(!f)first.forEach((p,i)=>peak('jump',dist(p,pts[i]),id))
     record(pts,[id,f])
     if(f<=60)pathCheck?.(pts)
     player.advance(1/hz,false,true)
   }
   summary.cuts++
 }
}
// Cut out of the middle of the new route, instead of always starting
// from a clip sampled in isolation. Do not change the current joint pose.
const player=ctl.player('listen')
player.seek(1.24)
for(let i=0;i<36;i++){
 const first=arm(player.sample()),id=['think','wave','listen','think','listen','idle'][i%6]
 player.play(id)
 const pts=arm(player.sample())
 first.forEach((p,k)=>peak('jump',dist(p,pts[k]),id))
 for(let f=0;f<10+(i*17)%27;f++)player.advance(1/hz,false,true)
}
console.log(summary.peaks,summary.routes)
for(const r of Object.values(summary.routes)){
 assert(r.distance<85&&r.backtrack<30)
 assert(r.forearmMin>54&&r.forearmMax<74)
}
const peaks=summary.peaks
assert(peaks.jump<1e-6&&peaks.brace<1e-6)
assert(peaks['cut.wrist.step']<9&&peaks['cut.wrist.change']<2)
assert(peaks['dialogue.wrist.change']<1.3&&peaks['dialogue.index.step']<11)
const out=path.join(root,'Reports',require('./package.json').version)
fs.mkdirSync(out,{recursive:true})
fs.writeFileSync(path.join(out,'arm-route-check.json'),JSON.stringify(summary,null,2)+'\n')
