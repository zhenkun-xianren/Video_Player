// Coverage for the shared B rig, measured in 480 x 720 model coordinates.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const {createCanvas}=require('@napi-rs/canvas')
const {read,root}=require('./b-local.cjs'),kit=require('./action-kit.js'),coord=require('./coordination.js')
const version=require('./package.json').version
const stats={frames:0,rendered:0,cuts:0,change:0,footDrift:0,rateError:0,gap:0,contacts:0,legacy:0,poses:{}}
const dist=([x,y],[a,b])=>Math.hypot(a-x,b-y)
const error=(p,q)=>Math.max(...p.map((v,i)=>dist(v,q[i])))
const pack=structuredClone(require('./spatial-examples.json'))
const postures=require('./posture-examples.json')
const contrasts=structuredClone(pack.actions)
for(const a of contrasts){
 a.id+='Off'
 for(const c of a.contacts)c.follow='off'
}
pack.actions.push(...postures.actions,...contrasts)
const viewer=structuredClone(pack.actions[0])
viewer.id='front';viewer.contacts[0].follow='viewer'
pack.actions.push(viewer)
for(const x of [-1,1])for(const y of [-1,1]){
 pack.actions.push({id:'side'+(1+x)+(1+y),title:'边界',duration:3.2,tracks:coord.tracks(3.2,x,y)})
}
pack.actions.push({id:'movingStep',title:'复用步伐',duration:3.6,
  clips:[{action:'turnBow',zones:['body'],at:0,span:3.6},{action:'wave',zones:['feet','armR'],at:0,span:3.6}]})
async function main(){
 const {meta,lib,ctl,rig,imgs}=await read()
 const {engine,model,ids}=kit.install(rig,meta,lib,pack)
 const j=model.joints
 const points=q=>[...q.points,...q.left,rig.xy(q.pelvis,j.hip),q.gaze,
   ...['L','R'].flatMap(side=>[rig.xy(q['knee'+side],j['knee'+side]),rig.xy(q['shoe'+side],j['toe'+side])])]
 const pose=(id,t,look)=>rig.solve(model,engine.decorate(engine.pose(id,t),t,{breath:false,look}))
 const canvas=createCanvas(480,720),g=canvas.getContext('2d')
 const rest=pose('idle',0)
 const measure=q=>({head:q.points[0],gaze:q.gaze,hip:rig.xy(q.pelvis,j.hip),
   knees:['R','L'].map(s=>rig.xy(q['knee'+s],j['knee'+s])),
   heel:[q.groundR.heel,q.groundL.heel],tilt:q.pose.tilt,drop:q.pose.drop})
 const check=(q,label)=>{
   assert(points(q).every(pt=>pt.every(Number.isFinite)),label)
   assert(Math.hypot(...q.gaze)<=1.000001&&Math.min(q.groundR.lift,q.groundL.lift)<1e-7,label)
   for(const s of ['R','L']){
     const ground=q['ground'+s]
     if(ground.lift>1e-7)continue
     const toe=rig.xy(q['shoe'+s],j['toe'+s]),base=j['toe'+s]
     stats.footDrift=Math.max(stats.footDrift,dist(toe,[base[0]+ground.dx,base[1]+ground.floor]))
   }
   for(const c of q.actionContacts)if(c.amount>.999999){
     stats.contacts++;stats.gap=Math.max(stats.gap,c.gap)
   }
   stats.frames++
 }
 for(const a of postures.actions)assert.deepEqual(a.tracks,coord.tracks(a.duration,a.tracks.orient[1][1],a.id==='turnBow' ? .92:0))
 for(const id of ids){
   const duration=pack.actions.find(a=>a.id===id).duration
   for(let i=0;i<=Math.round(60*duration);i++){
     const t=i/60,q=pose(id,t)
     check(q,id)
     if([0,1,2].some(k=>i===Math.round((.35+.15*k)*60*duration))){
       g.clearRect(0,0,480,720)
       const p=engine.decorate(engine.pose(id,t),t,{wind:1,breeze:.45})
       const draw=rig.draw(g,model,imgs,p)
       for(const [x,y]of [draw.points[3],draw.points[4],draw.left[1],draw.left[2]]){
         assert(g.getImageData(x|0,y|0,1,1).data[3]>100,id+' open joint '+i)
       }
       for(const edge of [[0,0,480,1],[0,719,480,1],[0,0,1,720],[479,0,1,720]]){
         const data=g.getImageData(...edge).data
         for(let k=3;k<data.length;k+=4)assert(data[k]<32,id+' crop '+edge+' at '+i)
       }
       stats.rendered++
     }
   }
   stats.poses[id]=measure(pose(id,1.6))
   assert(error(points(pose(id,0)),points(rest))<1e-6,id+' start')
   assert(error(points(pose(id,duration)),points(rest))<1e-6,id+' end')
 }
 for(const id of ['aimL','aimR']){
   const d=id==='aimL'?1:-1,early=pose(id,.25),at=pose(id,1.4),before=pose(id+'Off',1.4)
   assert(at.gaze[0]*d>.67&&at.pose.tilt*d>4)
   assert((at.points[0][0]-before.points[0][0])*d>5)
   assert(early.gaze[0]/at.gaze[0]>early.pose.tilt/at.pose.tilt)
   assert(early.pose.tilt/at.pose.tilt>Math.abs(early.pose.support.bias/at.pose.support.bias))
   assert(at['ground'+(d>0?'R':'L')].heel>.25)
   assert(at['ground'+(d>0?'L':'R')].heel===0)
   assert(dist(at.gaze,pose(id,1.4,[-d,0,1]).gaze)>1.4)
 }
 assert(Math.hypot(...pose('front',1.4).gaze)<1e-7)
 assert(Math.hypot(...pose('hairTouch',1.4).gaze)<1e-7)
 assert(pose('turnBow',1.5).points[0][1]>rest.points[0][1]+10)
 assert(pose('aimLow',1.4).points[0][1]>pose('aimLowOff',1.4).points[0][1]+3)
 assert(Math.abs(pose('movingStep',1.25).pose.stride)>.99)
 for(const id of Object.keys(lib.actions))for(const t of [0,.4,1.2]){
   const time=Math.min(t,lib.actions[id].duration)
   assert(error(points(rig.solve(meta,ctl.pose(id,time))),points(rig.solve(model,engine.pose(id,time))))<1e-8,id)
   stats.legacy++
 }
 function series(hz){
   const pl=engine.player('aimR'),frames=[]
   pl.seek(1.33)
   for(const id of ['aimL','front','turnBow','movingStep','aimLow','turnShow','listen','turnBow','idle']){
     const first=points(rig.solve(model,pl.sample()))
     pl.play(id);stats.cuts++
     stats.change=Math.max(stats.change,error(first,points(rig.solve(model,pl.sample()))))
     for(let i=0;i<42;i++){
       for(let k=0;k<hz/30;k++)pl.advance(1/hz)
       const q=rig.solve(model,pl.sample())
       check(q,id);frames.push(...points(q))
     }
   }
   return frames
 }
 const ref=series(30)
 for(const hz of [60,120])stats.rateError=Math.max(stats.rateError,error(ref,series(hz)))
 assert(stats.rateError<1e-6&&stats.change<1e-6&&stats.footDrift<1e-6&&stats.gap<.08,JSON.stringify({...stats,poses:undefined}))
 const invalid=structuredClone(pack)
 invalid.actions[0].contacts[0].follow='invalid'
 assert.throws(()=>kit.install(rig,meta,lib,invalid),/联动模式无效/)
 const dir=path.join(root,'Reports',version)
 fs.mkdirSync(dir,{recursive:true})
 fs.writeFileSync(path.join(dir,'coordination-check.json'),JSON.stringify(stats,null,2))
 console.log('PASS',JSON.stringify({...stats,poses:undefined}))
}
main().catch(e=>{console.error(e);process.exitCode=1})
