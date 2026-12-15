const {read,root,model}=require('./local.cjs')
const fs=require('fs'),path=require('path'),assert=require('node:assert/strict')
const {createCanvas,loadImage}=require('@napi-rs/canvas')
const out=path.join(root,'Reports/0.1.0')
const verify=(v,msg)=>assert(v,msg)
async function test(){
 const {rig,meta,lib,imgs,ctl}=await read()
 const channels=lib.channels
 const j=meta.joints
 const stats={actions:Object.keys(lib.actions).length,poses:0,interrupted:0,peakSeam:0,peakInterruption:0,peakPalmStep:0,visibleFrames:0}
 const canvas=createCanvas(480,720),g=canvas.getContext('2d')
 function check(p){
  const m=rig.solve(meta,p)
  for(const key of channels){
    const [lo,hi]=meta.limits[key]
    verify(p[key]>=lo-1e-7&&p[key]<=hi+1e-7,key+' out of range')
  }
  for(const [a,b,key] of [['torso','head','neck'],['torso','upper','shoulderR'],['upper','fore','elbowR'],['fore','hand','wristR']]){
    const [x,y]=rig.xy(m[a],j[key]),[r,s]=rig.xy(m[b],j[key])
    stats.peakSeam=Math.max(stats.peakSeam,Math.hypot(x-r,y-s))
  }
  stats.poses++
  return m
 }
 const names=Object.keys(lib.actions)
 for(const id of names){
   const a=lib.actions[id]
   let last
   for(let frame=0;frame<=Math.round(a.duration*60);frame++){
     const t=frame/60,p=ctl.decorate(ctl.pose(id,t),t),m=check(p)
     const [x,y]=m.points.at(-1)
     if(last)stats.peakPalmStep=Math.max(stats.peakPalmStep,Math.hypot(x-last[0],y-last[1]))
     last=[x,y]
     if(frame%2===0){
       g.clearRect(0,0,480,720);rig.draw(g,meta,imgs,p);stats.visibleFrames++
       const raw=canvas.data()
       for(const [name,point] of [['首',m.points[0]],['颈',m.points[1]],['肘',m.points[3]],['腕',m.points[4]],['掌',m.points[5]]]){
         const [a,b]=point.map(Math.round)
         assert(raw[4*(480*b+a)+3]>100,'empty joint '+id+' '+name+' at '+t)
       }
       // Shared opaque strip across the stocking joint, including the deepest bow.
       for(let y=437;y<=452;y++)for(let x=232;x<251;x++)assert(raw[(y*480+x)*4+3]>245,'stocking gap '+id+' '+t)
       const border=(x,y)=>raw[(y*480+x)*4+3]
       for(let k=0;k<720;k+=2){
         assert.equal(border(0,k)+border(479,k),0,'horizontal crop '+id)
         if(k<480)assert.equal(border(k,0)+border(k,719),0,'vertical crop '+id)
       }
     }
   }
   for(const next of names)for(const u of [.12,.4,.72,.93]){
     const player=ctl.player(id);player.seek(a.duration*u)
     const current=player.sample()
     player.play(next)
     const start=player.sample()
     for(const k of channels)stats.peakInterruption=Math.max(stats.peakInterruption,Math.abs(start[k]-current[k]))
     for(let i=0;i<48;i++){player.advance(1/60);check(player.sample())}
     stats.interrupted++
   }
 }
 assert(stats.peakPalmStep<15)
 assert(stats.peakSeam<1e-8&&stats.peakInterruption<1e-8)
 const source=await loadImage(path.join(model,'reference.png'))
 g.clearRect(0,0,480,720);g.drawImage(source,0,0,480,720)
 const still=Buffer.from(canvas.data())
 g.clearRect(0,0,480,720);rig.draw(g,meta,imgs,ctl.pose('idle',0))
 const base=Buffer.from(canvas.data())
 let sum=0,big=0
 for(let i=0;i<base.length;i+=4){
  const delta=(Math.abs(still[i]-base[i])+Math.abs(still[i+1]-base[i+1])+Math.abs(still[i+2]-base[i+2]))/3
  sum+=delta;if(delta>35)big++
 }
 stats.meanIdleRgb=+(sum/(480*720)).toFixed(3)
 stats.changedIdlePixelsAbove35=big
 const a=ctl.player('wave')
 for(let i=0;i<100;i++){a.advance(.1);a.play(names[(i*7)%names.length]);check(a.sample())}
 a.play('missing');assert.equal(a.id,'idle')
 assert.throws(()=>rig.validate(meta,{...lib,rig:'unknown'}))
 const bad=structuredClone(lib);bad.actions.greet.parts.push([0,'wave'])
 assert.throws(()=>rig.validate(meta,bad))
 fs.mkdirSync(out,{recursive:true})
 fs.writeFileSync(path.join(out,'motion-check.json'),JSON.stringify(stats,null,2)+'\n')
 console.log('PASS',stats)
}
test().catch(e=>{console.error(e);process.exitCode=1})
