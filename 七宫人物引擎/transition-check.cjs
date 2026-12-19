const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {root}=require('./local.cjs'),version=require('./package.json').version
const transition=require('./transition.js')
const layers=require('./layer-examples.json'),examples=require('./action-examples.json')
const pack={...layers,actions:[...layers.actions,...examples.actions,
 {id:'chinLayer',title:'下颏',duration:3.4,clips:[{action:'think',at:0,zones:['armL','armR','body']}]},
 {id:'customAnchor',title:'领结复用',duration:2.4,clips:[{action:'sampleBow',at:0,zones:['armR']}]},
 {id:'postponed',title:'延后抬手',duration:4.4,clips:[{action:'listen',at:1.8,zones:['armL']}]},
 {id:'brief',title:'片段',duration:.33,tracks:{tilt:[[0,0],[.19,.8],[.33,0]]}}
]}
function setup(dir){
 const {meta,lib,rig}=require(path.join(dir,'b-local.cjs')).bind()
 return {...require(path.join(dir,'action-kit.js')).install(rig,meta,lib,pack),rig}
}
const current=setup(__dirname)
const {engine,model,rig}=current
const stats={cases:0,frames:0,cutJump:0,step:0,rateError:0,chainError:0,contactError:0,scrubError:0}
const cases=[['listen','mixListen','L'],['mixListen','chinLayer','L'],['think','mixListen','L'],
 ['mixListen','mixGuide','L'],['mixWaveNod','mixGuide','R'],['sampleTemple','mixListen','L'],
 ['both','mixGuide','R'],['sampleBow','customAnchor','R'],['wave','mixWaveNod','R']]
const distance=([x,y],[a,b])=>Math.hypot(x-a,y-b)
const points=q=>[...q.points,...q.left,...['R','L'].map(side=>rig.xy(q['shoe'+side],model.joints['toe'+side]))]
const error=(a,b)=>Math.max(...a.map((pt,i)=>distance(pt,b[i])))
function measure({rig,engine,model},verify){
 const routes={}
 for(const [from,to,side] of cases){
   const player=engine.player(from)
   player.seek(1.28)
   const start=rig.solve(model,player.sample())
   player.play(to)
   const wrist=q=>side==='L'?q.left[2]:q.points[4]
   let last=wrist(start),peak=0,travel=0
   for(let f=0;f<=78;f++){
     const q=rig.solve(model,player.sample())
     const step=distance(wrist(q),last)
     peak=Math.max(peak,step);travel+=step;last=wrist(q)
     if(verify){
       assert(Math.min(q.groundL.lift,q.groundR.lift)<1e-7)
       if(!f)stats.cutJump=Math.max(stats.cutJump,error(points(start),points(q)))
       if(to==='customAnchor'){
         const held=q.actionContacts.find(c=>c.target==='bow')
         assert(held&&held.amount>.999999)
         stats.contactError=Math.max(stats.contactError,held.gap)
       }
       stats.frames++
     }
     player.advance(1/60)
   }
   routes[from+'-'+to]={travel,peak,distance:distance(wrist(start),last)}
 }
 return routes
}
stats.routes=measure(current,true)
assert(stats.routes['listen-mixListen'].travel<35)
assert(stats.routes['mixListen-mixGuide'].travel<130)
assert(stats.routes['mixListen-chinLayer'].travel<85)
assert(stats.contactError<1e-5)
if(process.argv[2]){
 stats.previous=measure(setup(path.resolve(process.argv[2])),false)
 for(const k of Object.keys(stats.routes)){
   assert(stats.routes[k].travel<stats.previous[k].travel,k)
   assert(stats.routes[k].peak<stats.previous[k].peak,k)
 }
}
// Repeated interrupts, including a new intent before time advanced.
const solve=player=>points(rig.solve(model,player.sample()))
function chain(rate,extra){
 const pl=engine.player('mixWaveNod'),samples=[]
 pl.seek(1.24)
 for(const next of ['mixGuide','mixListen','chinLayer','mixListen','sampleTemple','both','mixWaveNod','lift','customAnchor','sampleBow','idle']){
   let last=solve(pl)
   if(extra){pl.play('idle');pl.play('nod')}
   pl.play(next)
   stats.cutJump=Math.max(stats.cutJump,error(solve(pl),last))
   stats.cases++
   for(let i=0;i<21;i++){
     for(let n=0;n<rate/30;n++)pl.advance(1/rate)
     const q=rig.solve(model,pl.sample()),now=points(q)
     assert(Math.min(q.groundL.lift,q.groundR.lift)<1e-7)
     stats.step=Math.max(stats.step,error(last,now));last=now
     stats.frames++;samples.push(...now)
   }
 }
 return samples
}
const ref=chain(30,false)
for(const hz of [60,120])stats.rateError=Math.max(stats.rateError,error(ref,chain(hz,false)))
stats.chainError=error(ref,chain(60,true))
assert(stats.cutJump<1e-6&&stats.chainError<1e-6&&stats.rateError<1e-6&&stats.step<24,JSON.stringify(stats))
// Check the editor's numerical seek against an independently advanced player.
for(const [from,to]of cases.slice(0,5)){
 const pl=engine.player(from)
 pl.seek(1.28);pl.play(to)
 const trial=transition.preview(engine,from,1.28,to)
 const one=t=>points(rig.solve(model,trial.sample(trial.lead+t)))
 const start=one(0)
 for(let i=0;i<10;i++){
   pl.advance(.125)
   stats.scrubError=Math.max(stats.scrubError,error(solve(pl),one((i+1)*.125)))
 }
 assert(error(start,one(0))<1e-6)
}
assert(stats.scrubError<1e-6)
// Renaming and retiming a two-arm gesture must retain the foreshortening
// used when transferring between head anchors.
const slower={id:'anotherPose',title:'新组合',duration:3.6,
 clips:[{action:'think',at:0,zones:['armL','armR','body'],span:3.6}]}
const extended=require('./action-kit.js').install(rig,model,current.lib,{...pack,actions:[slower]})
const passage=extended.engine.player('mixListen')
passage.seek(1.46);passage.play(slower.id)
const crossing=passage.sample(.48)
stats.clearance=crossing.reachDepthL
assert(stats.clearance>.37&&crossing.Bear+crossing.Bchin>.99)
assert(passage.sample(.87).upperL>47)
const delayed=engine.player('listen')
delayed.seek(1.28);delayed.play('postponed');delayed.advance(1.4)
assert(delayed.sample().Bear===0)
const short=engine.player('wave')
short.seek(1.38);short.play('brief');short.advance(.33)
assert(error(solve(short),points(rig.solve(model,engine.pose('brief',.33))))<1e-6)
const report=path.join(root,'Reports',version)
fs.mkdirSync(report,{recursive:true})
fs.writeFileSync(path.join(report,'transition-check.json'),JSON.stringify(stats,null,2))
console.log('PASS',stats)
