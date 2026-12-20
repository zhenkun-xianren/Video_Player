// Verify the drawn feet rather than only the stride control. Use actual
// pigment at the sole and measure the near-floor interval separately.
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs')
const {createCanvas}=require('@napi-rs/canvas')
const {read,root}=require('./b-local.cjs'),foot=require('./footwork.js'),skin=require('./skin.js')
const dist=([x,y],[a,b])=>Math.hypot(x-a,y-b)
const stats={samples:0,nearFloor:0,priorNearFloor:0,plant:0,soleDrift:0,ankleError:0,early:{},idle:{},seams:0}
async function test(){
 const {meta:m,rig,ctl,imgs}=await read(),j=m.joints
 const sides=['R','L'],base=ctl.pose('idle',0)
 const old={...m,scarfB:{...m.scarfB,stance:{...m.scarfB.stance,footPlant:false}}}
 const shoes={}
 for(const s of sides){
   const k='leg'+s,[x,y]=m.layers[k].box,img=imgs[k],w=img.width,h=img.height
   const c=createCanvas(w,h).getContext('2d');c.drawImage(img,0,0)
   const rgba=c.getImageData(0,0,w,h).data
   let bottom=0
   for(let n=3;n<rgba.length;n+=4)if(rgba[n]>=145)bottom=y+(Math.floor(n/4/w)+.5)/2
   const toe=j['toe'+s]
   assert.equal(toe[1],bottom)
   const samples=[toe,[toe[0]-4,toe[1]-1.5],[toe[0]+4,toe[1]-1.5]]
   for(const [u,v]of samples)assert(rgba[4*(Math.floor(2*(u-x))+w*Math.floor(2*(v-y)))+3]>140,s+' anchor off sole')
   shoes[s]=samples.map(uv=>skin.pin(m,k,uv))
   const deviation=(f,stance)=>Math.abs(f.dx-f.sign*stance.travel*(f.u<.5?0:1))
   for(let n=0;n<=1000;n++){
     const p={...base,stride:(s==='R'?-1:1)*n/1000}
     const f=foot.placement(m,p,s),v=foot.placement(old,p,s)
     if(f.lift<=2)stats.nearFloor=Math.max(stats.nearFloor,deviation(f,m.scarfB.stance[s]))
     if(v.lift<=2)stats.priorNearFloor=Math.max(stats.priorNearFloor,deviation(v,m.scarfB.stance[s]))
   }
 }
 assert(stats.priorNearFloor>.1&&stats.nearFloor<1e-8)
 const solve=(id,t)=>rig.solve(m,ctl.decorate(ctl.pose(id,t),t,{wind:1,breath:true}))
 const hip=q=>rig.xy(q.pelvis,j.hip)[0]
 const rest=solve('idle',0),x0=hip(rest),xs=[],ks=[]
 function validate(q){
   assert(Math.min(q.groundR.lift,q.groundL.lift)<1e-8)
   for(const s of sides){
     const foot=q['ground'+s],toe=j['toe'+s],ankle=j['ankle'+s]
     const link=rig.xy(q['shin'+s],ankle),tip=rig.xy(q['shoe'+s],ankle)
     stats.ankleError=Math.max(stats.ankleError,dist(link,tip))
     stats.seams++
     if(foot.lift>1e-8)continue
     const at=shoes[s][0](q),dx=m.scarfB.stance[s].ankle
     const travel=(s==='R'?-1:1)*m.scarfB.stance[s].travel
     const atHome=[toe[0]+dx,toe[1]],away=[atHome[0]+travel,toe[1]+(s==='R'?-5:6)]
     stats.plant=Math.max(stats.plant,Math.min(dist(at,atHome),dist(at,away)))
   }
   stats.samples++
 }
 for(let i=0;i<=16*30;i++){
   const q=solve('idle',i/30)
   validate(q);xs.push(hip(q));ks.push(rig.xy(q.kneeL,j.kneeL)[0])
   for(const s of sides)for(const pin of shoes[s])stats.soleDrift=Math.max(stats.soleDrift,dist(pin(q),pin(rest)))
 }
 const range=a=>Math.max(...a)-Math.min(...a)
 stats.idle={hip:range(xs),knee:range(ks)}
 assert(stats.idle.hip>3&&stats.idle.hip<7&&stats.idle.knee>3&&stats.soleDrift<1e-6)
 for(const [id,s,sign]of [['wave','R',1],['listen','L',-1]]){
   const q=solve(id,.17)
   stats.early[id]={supportShift:(hip(q)-x0)*sign,lift:q['ground'+s].lift}
   assert(stats.early[id].supportShift>.1&&stats.early[id].lift<.01,id+' missing preparation')
 }
 for(const id of ['listen','think','wave','guide','talk']){
   const pl=ctl.player(id)
   for(let i=0;i<=pl.duration*60;i++)validate(solve(id,i/60))
 }
 assert(stats.plant<1e-6&&stats.ankleError<1e-6)
 const dir=path.join(root,'Reports',require('./package.json').version)
 fs.mkdirSync(dir,{recursive:true})
 fs.writeFileSync(path.join(dir,'foot-plant-check.json'),JSON.stringify(stats,null,2))
 console.log('PASS',stats)
}
test().catch(e=>{console.error(e,stats);process.exitCode=1})
