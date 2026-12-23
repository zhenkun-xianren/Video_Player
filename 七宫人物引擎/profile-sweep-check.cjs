// Sweep both directions through the same angles. Verify projection, side
// occlusion and continuity across neutral independently of clip timing.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const {root}=require('./local.cjs'),v=require('./package.json').version
const f=require('./face-turn.js'),dir=path.join(root,'Reports',v)
const keys=['sideLeft','sideRight','templeLeft','templeRight']
const uv=[[221.7,120.5],[259.6,109],[238,127],[246,137],[250,146],[204,106],[274,92],[264,124]]
// Use the inclined eye line, without the parent neck's translation
// or roll. The signed travel of the nose must lead the jaw on both sides.
const spots=[[-4,10],[0,41],[-23,9],[23,9],[-9,13],[0,13]].map(([u,v])=>
  f.bind(240.7+.956*u+.294*v,114.75-.294*u+.956*v))
function sample(k){
 const q={faceTurn:f.solve({faceYaw:k/600}),head:[1,0,0,1,0,0]}
 f.sidePanels(q)
 const weights=keys.map(id=>q[id]?.coverage||0)
 assert(weights.every(x=>x>=0&&x<=1))
 assert(weights[0]*weights[1]===0)
 assert(k>=0||weights[0]===0)
 assert(k<=0||weights[1]===0)
 if(k===0)assert.deepEqual(weights,[0,0,0,0])
 const p=uv.map(point=>f.local(q.faceTurn,point))
 const degrees=q.faceTurn?.degrees||0
 if(!k)assert.deepEqual(p,uv)
 const light=spots.map(point=>{
   const out=[NaN,NaN]
   f.material(point,q.faceTurn,out,0)
   assert.equal(out[1],0)
   assert(Math.abs(out[0])<.45)
   return out[0]
 })
 if(!k)assert(light.every(v=>v===0))
 const travel=spots.slice(0,2).map(point=>{
   const [x,y]=q.faceTurn?f.shift(point,q.faceTurn):[0,0]
   return .956*x-.294*y
 })
 const relief=(travel[0]-travel[1])*Math.sign(k)
 if(Math.abs(k)===600){
   const [nose,jaw,left,right,castLeft,castRight]=light
   assert(relief>6&&relief<18)
   assert(nose>0&&jaw<0)
   assert((left-right)*Math.sign(k)>.17)
   assert(nose-(k>0?castLeft:castRight)>.20)
 }
 return {degrees,p,weights,light,relief}
}
const stats={poses:0,maxShift:0,maxAlpha:0,zeroSlopeError:0,maxLightStep:0,relief:[]}
const samples=[]
for(let k=-600;k<=600;k++){
 const q=sample(k),last=samples.at(-1)
 if(last){
   assert(q.degrees>last.degrees)
   for(const [i,[x,y]]of q.p.entries()){
     stats.maxShift=Math.max(stats.maxShift,Math.hypot(x-last.p[i][0],y-last.p[i][1]))
   }
   stats.maxLightStep=Math.max(stats.maxLightStep,...q.light.map((v,i)=>Math.abs(v-last.light[i])))
   stats.maxAlpha=Math.max(stats.maxAlpha,...q.weights.map((w,i)=>Math.abs(w-last.weights[i])))
 }
 stats.poses++;samples.push(q)
}
for(let k=600;k>=-600;k--)assert.deepEqual(sample(k),samples[k+600])
for(let i=0;i<uv.length;i++)for(let j=0;j<2;j++){
 stats.zeroSlopeError=Math.max(stats.zeroSlopeError,Math.abs(samples[599].p[i][j]+samples[601].p[i][j]-2*uv[i][j]))
}
stats.relief=[samples[0].relief,samples.at(-1).relief]
assert(stats.maxLightStep<.0025&&stats.maxShift<.07&&stats.maxAlpha<.007&&stats.zeroSlopeError<.0001,JSON.stringify(stats))
fs.mkdirSync(dir,{recursive:true})
fs.writeFileSync(path.join(dir,'profile-sweep-check.json'),JSON.stringify(stats,null,2)+'\n')
console.log(stats)
