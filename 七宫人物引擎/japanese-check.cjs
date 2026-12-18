const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const japanese=require('./japanese.js'),{read,root}=require('./local.cjs'),{take}=require('./take.cjs')
async function run(){
 const {ctl}=await read(),d=take(),{rate,size,phones}=d.track
 assert(japanese.valid(d.track,size/rate))
 assert(!japanese.valid({...d.track,phones:[[10,'e'],[5,'a']]},size/rate))
 assert(!japanese.valid({...d.track,size:size+1000},size/rate))
 const silent=japanese.create(new Float32Array(rate*2),rate,null)
 assert(!silent.timed)
 for(let i=0;i<240;i++)assert.deepEqual(silent.sample(i/120),[0,0,0])
 const levels={},stats={intervals:phones.length,frames:0,rests:0,peakStep:[0,0,0],averages:{}}
 let start=0
 for(const [end,label] of phones){
   const t=(start+end)/rate/2
   if(label==='_'&&(end-start)/rate>.12){assert.deepEqual(d.sample(t),[0,0,0]);stats.rests++}
   if((end-start)/rate>.03)(levels[label]??=[]).push(d.sample(t))
   start=end
 }
 for(const symbol of ['a','i','e','o','ɯ','m']){
   const group=levels[symbol]
   assert(group?.length)
   stats.averages[symbol]=[0,1,2].map(j=>group.reduce((sum,v)=>sum+v[j],0)/group.length)
 }
 const {a,i,e,o,m}=stats.averages
 assert(a[0]>i[0]&&e[0]>i[0]&&o[1]>a[1]+.3&&m[0]<i[0])
 for(let k=0;k<=d.duration*60;k++){
   const t=k/60,raw=ctl.pose('demo',t)
   const v=d.sample(t),prev=d.sample(t-1/60)
   assert(v.every(x=>x>=0&&x<=1))
   const pose=ctl.decorate(raw,t,{articulation:v})
   assert.deepEqual(pose.voice,v)
   for(const key of ['tilt','lean','upper','fore','locks','fabric','focus','feeling','lid'])assert.deepEqual(pose[key],ctl.decorate(raw,t)[key])
   stats.peakStep=stats.peakStep.map((x,j)=>Math.max(x,Math.abs(v[j]-prev[j])))
   stats.frames++
 }
 assert(stats.peakStep.every(x=>x<.39),JSON.stringify(stats))
 assert.deepEqual(d.sample(d.duration),[0,0,0])
 const version=require('./package.json').version
 const folder=path.join(root,'Reports',version)
 fs.mkdirSync(folder,{recursive:true})
 fs.writeFileSync(path.join(folder,'japanese-check.json'),JSON.stringify(stats,null,2))
 console.log('PASS Japanese cues, rests, jaw, baseline animation, malformed input',stats)
}
run().catch(e=>{console.error(e);process.exitCode=1})
