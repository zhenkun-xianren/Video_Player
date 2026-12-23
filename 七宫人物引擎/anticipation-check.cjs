// Model-space observations, including the actual handover and hold paths.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const {bind,root}=require('./b-local.cjs')
const {rig,lib,meta,ctl}=bind()
const pack=structuredClone(require('./anticipation-examples.json'))
const {engine,model}=require('./action-kit.js').install(rig,meta,lib,pack)
const plan=require('./anticipation.js')
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
const peak=(a,b)=>Math.max(...a.map((p,i)=>dist(p,b[i])))
const stats={samples:0,delta:{},cuts:0,jump:0,rateError:0,shoeDrift:0,ankleError:0}
const norm=v=>Math.hypot(...v)
const eq=(v,w)=>assert(Math.abs(v-w)<1e-7,v+' != '+w)
const still=engine.pose('idle',0)
const empty={...still,preparation:null}
const testAction={duration:2.4}
// A rest, a small conversational nod and a manual counter-bend.
const pulse=t=>t<.52?0:t<1.21?(t-.52)/.69:t<1.82?1:Math.max(0,1-(t-1.82)/.58)
const sample=(fn,t)=>plan.at(plan.plan(testAction,x=>({...empty,...fn(x)}),lib.neutral),testAction,t)
const arm=(s,t)=>sample(x=>({['B'+(s==='R'?'wave':'ear')]:pulse(x)}),t)
for(const time of [.33,.44,.52,1.24,1.34]){
 const mirror=a=>a.map((v,i)=>[1,5].includes(i)?v:-v)
 const right=arm('R',time),left=arm('L',time)
 mirror(right).forEach((v,i)=>eq(left[i],v))
 const turn=s=>sample(x=>({orient:s*pulse(x)}),time)
 const opposed=turn(-1)
 mirror(turn(1)).forEach((v,i)=>eq(opposed[i],v))
}
const bare=sample(t=>({incline:pulse(t)}),.46)
const authored=sample(t=>({incline:pulse(t),bow:-2*Math.max(0,1-Math.abs(t-.52)/.22)}),.46)
assert(norm(bare)>1&&norm(authored)<.2*norm(bare))
assert(norm(sample(t=>({bow:1.3*pulse(t)}),.46))===0)
assert(norm(sample(t=>({Bwave:pulse(t),Bear:pulse(t)}),.46).filter((_,i)=>i!==1&&i!==5))<1e-8)
function solve(raw){
 const q=rig.solve(model,raw)
 const off=rig.solve(model,{...raw,preparation:null})
 for(const s of ['R','L']){
   stats.shoeDrift=Math.max(stats.shoeDrift,dist(q.legs[s].toe,off.legs[s].toe))
   const j=model.joints['ankle'+s]
   stats.ankleError=Math.max(stats.ankleError,dist(rig.xy(q['shoe'+s],j),rig.xy(q['shin'+s],j)))
 }
 assert(Math.min(q.groundR.lift,q.groundL.lift)<1e-8)
 stats.samples++
 return {q,off,points:[q.spine.hip,q.spine.ribs,q.points[1],q.points[0],q.legs.R.knee,q.legs.L.knee,...q.left]}
}
for(const [index,{id,duration}]of pack.actions.entries()){
 const at=t=>engine.pose(id,t)
 const early=[.36,.46,.45][index],late=[1.20,1.34,1.28][index]
 const start=at(early)
 eq(start[['Bwave','orient','incline'][index]],0)
 const offset=t=>{
   const {q,off}=solve(at(t))
   return q.points[1].map((v,i)=>v-off.points[1][i])
 }
 const before=offset(early),after=offset(late),axis=index===2?1:0
 assert(Math.abs(before[axis])>1.3&&Math.abs(after[axis])>1&&before[axis]*after[axis]<0,id)
 stats.delta[id]={before,after}
 eq(norm(at(0).preparation),0)
 eq(norm(at(duration).preparation),0)
 const probe=at(early)
 for(let i=0;i<=duration*30;i++)solve(at(i/30))
 assert.deepEqual(at(early),probe)
}
function play(hz){
 const pl=engine.player('idle'),rows=[]
 for(const [id,n]of [['readyWave',11],['readyBow',15],['wave',4],['listen',65],['readyTurn',38],['think',19],['readyWave',0],['readyTurn',14],['readyBow',39],['idle',25]]){
   const now=()=>solve(pl.sample()).points
   const prev=now();pl.play(id)
   stats.jump=Math.max(stats.jump,peak(prev,now()));stats.cuts++
   for(let i=1;i<=n*hz/30;i++){
     pl.advance(1/hz,false,true)
     if(i%(hz/30)===0)rows.push(now())
   }
   if(id==='listen')eq(norm(pl.sample().preparation),0)
 }
 return rows
}
const initial=play(30)
for(const hz of [60,120])play(hz).forEach((x,i)=>stats.rateError=Math.max(stats.rateError,peak(x,initial[i])))
for(const id of Object.keys(lib.actions)){
 const a=lib.actions[id]
 eq(norm(ctl.pose(id,0).preparation),0)
 eq(norm(ctl.pose(id,a.duration).preparation),0)
 if(a.hold)eq(norm(ctl.pose(id,a.hold).preparation),0)
}
console.log(stats)
assert(stats.jump<1e-6&&stats.rateError<1e-6)
assert(stats.shoeDrift<1e-8&&stats.ankleError<1e-7)
const out=path.join(root,'Reports',require('./package.json').version)
fs.mkdirSync(out,{recursive:true})
fs.writeFileSync(path.join(out,'anticipation-check.json'),JSON.stringify(stats,null,2)+'\n')
