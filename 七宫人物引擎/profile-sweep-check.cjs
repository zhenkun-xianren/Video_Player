// Sweep both directions through the same angles. Verify projection, side
// occlusion and continuity across neutral independently of clip timing.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const {root}=require('./local.cjs'),v=require('./package.json').version
const f=require('./face-turn.js'),dir=path.join(root,'Reports',v)
const keys=['sideLeft','sideRight','templeLeft','templeRight']
const uv=[[221.7,120.5],[259.6,109],[238,127],[246,137],[250,146],[204,106],[274,92],[264,124]]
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
 return {degrees,p,weights}
}
const stats={poses:0,maxShift:0,maxAlpha:0,zeroSlopeError:0}
const samples=[]
for(let k=-600;k<=600;k++){
 const q=sample(k),last=samples.at(-1)
 if(last){
   assert(q.degrees>last.degrees)
   for(const [i,[x,y]]of q.p.entries()){
     stats.maxShift=Math.max(stats.maxShift,Math.hypot(x-last.p[i][0],y-last.p[i][1]))
   }
   stats.maxAlpha=Math.max(stats.maxAlpha,...q.weights.map((w,i)=>Math.abs(w-last.weights[i])))
 }
 stats.poses++;samples.push(q)
}
for(let k=600;k>=-600;k--)assert.deepEqual(sample(k),samples[k+600])
for(let i=0;i<uv.length;i++)for(let j=0;j<2;j++){
 stats.zeroSlopeError=Math.max(stats.zeroSlopeError,Math.abs(samples[599].p[i][j]+samples[601].p[i][j]-2*uv[i][j]))
}
assert(stats.maxShift<.07&&stats.maxAlpha<.007&&stats.zeroSlopeError<.0001,JSON.stringify(stats))
fs.mkdirSync(dir,{recursive:true})
fs.writeFileSync(path.join(dir,'profile-sweep-check.json'),JSON.stringify(stats,null,2)+'\n')
console.log(stats)
