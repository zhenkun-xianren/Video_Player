const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const {root,bind}=require('./b-local.cjs'),{rig,meta,lib}=bind()
const kit=require('./action-kit.js'),space=require('./spatial-examples.json')
const motion=require('./posture-examples.json'),rhythm=require('./rhythm.js')
const out=path.join(root,'Reports',require('./package.json').version)
const actions=[],profiles=['natural','soft','brisk']
const report={profiles,locks:0,maxGap:0,cuts:0,cutJump:0,rateError:0,curves:0,phase:{},legacy:0}
const points=q=>[...q.points,...q.left]
const gap=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
const error=(a,b)=>Math.max(...points(a).map((p,i)=>gap(p,points(b)[i])))
for(const a of [...space.actions,...motion.actions]){
 for(const profile of profiles)actions.push({...a,id:a.id+profile,rhythm:profile})
}
const low=space.actions.find(a=>a.id==='aimLow')
actions.push({id:'scan',title:'连续转向',duration:4,rhythm:'soft',
 tracks:{orient:[[0,0],[1,-.8],[2,0],[3,.8],[4,0]]}},low,{...low,id:'old',rhythm:'original'},
 {id:'carry',title:'继承',duration:3.1,clips:[{action:'aimLownatural',at:0}]},
 {id:'outer',title:'分区变速',duration:4,clips:[{action:'carry',at:.2,zones:['armR'],span:3.6}]},
 {id:'reset',title:'恢复',duration:3.1,clips:[{action:'carry',at:0,zones:['armR']}],rhythm:'original'},
 {id:'speechWave',title:'复用',duration:lib.actions.wave.duration,rhythm:'natural',clips:[{action:'wave',at:0}]})
for(const value of ['fast','__proto__',null,{},['natural']])
 assert.throws(()=>kit.install(rig,meta,lib,{...space,actions:[{...low,rhythm:value}]}),/动作节奏无效/)
const {model,engine}=kit.install(rig,meta,lib,{...space,actions})
const solve=p=>rig.solve(model,p)
const at=(id,t)=>solve(engine.pose(id,t))
// A monotone segment must never run backwards, even next to very
// short intervals and through keys that have a non-zero tangent.
for(const id of profiles)for(const d of [.06,.3,.64,1,2,10]){
 const keys=[[0,0],[d,.7],[d*2,1],[d*3,1],[d*4,.6],[d*5,0]]
 const linear=(keys,t)=>{
   const j=keys.findIndex(([at])=>at>=t),a=keys[j-1],b=keys[j]
   return a[1]+(b[1]-a[1])*(t-a[0])/(b[0]-a[0])
 }
 let last=0
 for(let k=0;k<=500;k++){
   const t=k*d/100,x=rhythm.sample({},'upper',keys,1,t,id,linear)
   assert(k<=300?x>=last-1e-9:x<=last+1e-9)
   if(k%100===0)assert(Math.abs(x-keys[k/100][1])<1e-8)
   last=x
 }
 report.curves++
}
// Preserve body load at the exact neutral sample between two turns.
report.neutralStep=Math.max(...[-1,1].map(sign=>error(at('scan',2),at('scan',2+sign*1e-5))))
assert(report.neutralStep<.001,JSON.stringify(report))
for(const profile of profiles){
 for(const a of space.actions){
   const id=a.id+profile
   for(let i=0;i<=77;i++){
     const q=at(id,1.15+i/100)
     assert.equal(q.actionContacts.length,a.contacts.length)
     for(const c of q.actionContacts){
       assert(Math.abs(c.amount-1)<1e-9)
       report.maxGap=Math.max(report.maxGap,c.gap);report.locks++
     }
     assert(Math.min(q.groundL.lift,q.groundR.lift)<1e-6)
   }
 }
 const id='aimLow'+profile
 const rise=engine.pose(id,.575),fall=engine.pose(id,2.51)
 const [channel,flow]=Object.entries(rise.flow)[0],back=fall.flow[channel]
 const amount=rise[channel]
 assert(flow[0]>0&&flow[1]<0&&flow[2]<0)
 assert(back[0]<0&&back[1]>0&&back[2]>0)
 const settle=gap(at(id,1.15).points[2],at(id,1.45).points[2])
 assert(settle>.025&&settle<1)
 report.phase[profile]={amount,shoulder:amount+flow[0],fingers:amount+flow[1],settle}
 assert(error(at(id,1.45),at('old',1.45))<1e-7)
 assert(error(at(id,3.1),at('old',3.1))<1e-7)
 for(const a of motion.actions){
   const q=at(a.id+profile,1.7)
   assert(Math.min(q.groundL.lift,q.groundR.lift)<1e-6)
 }
}
assert(report.phase.brisk.amount>report.phase.natural.amount&&report.phase.natural.amount>report.phase.soft.amount)
assert(report.maxGap<1e-6)
for(let k=0;k<=31;k++){
 const t=k/10
 assert(error(at('old',t),at('aimLow',t))<1e-8)
 assert(error(at('reset',t),at('aimLow',t))<1e-8)
 assert(error(at('carry',t),at('aimLownatural',t))<1e-8)
 const channel=Object.keys(engine.pose('aimLownatural',.5).flow)[0]
 assert(Math.abs(engine.pose('outer',.2+t*3.6/3.1)[channel]-engine.pose('carry',t)[channel])<1e-8)
 const time=t*lib.actions.wave.duration/3.1
 const a=engine.pose('wave',time),b=engine.pose('speechWave',time)
 for(const key of ['voice','mouth','lid','stride','heelR','heelL'])assert.deepEqual(a[key],b[key])
 report.legacy++
}
for(const [from,to] of [['aimLownatural','wave'],['aimLsoft','turnBowbrisk'],['turnShownatural','aimRsoft'],['offerStagebrisk','aimLownatural']]){
 for(const t of [.19,.59,1.15,1.22,2.44]){
   function play(rate){
     const player=engine.player(from)
     player.seek(t)
     const before=solve(player.sample())
     player.play(to)
     const diff=error(before,solve(player.sample()))
     report.cutJump=Math.max(report.cutJump,diff)
     for(let i=0;i<rate/5;i++)player.advance(1/rate)
     return solve(player.sample())
   }
   report.rateError=Math.max(report.rateError,error(play(30),play(120)))
   report.cuts++
 }
}
assert(report.cutJump<1e-6&&report.rateError<1e-6,JSON.stringify(report))
fs.mkdirSync(out,{recursive:true})
fs.writeFileSync(path.join(out,'rhythm-check.json'),JSON.stringify(report,null,2))
console.log(JSON.stringify(report))
