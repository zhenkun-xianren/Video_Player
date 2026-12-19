const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict')
const {createCanvas}=require('@napi-rs/canvas'),{read,root}=require('./b-local.cjs')
const version=require('./package.json').version,kit=require('./action-kit.js')
const examples=require('./spatial-examples.json')
const dist=([x,y],[a,b])=>Math.hypot(x-a,y-b)
const stats={points:0,frames:0,rendered:0,peakGap:0,peakWristGap:0,minClearance:Infinity,peakStep:0,peakChange:0,cutJump:0}
function arm(q,side){return side==='R'?q.points.slice(2):q.left}
function info(q,side){
 const [s,e,w]=arm(q,side),sign=side==='R'?-1:1
 return {shoulder:s,elbow:e,wrist:w,outward:(e[0]-s[0])*sign,
   forearm:Math.atan2(w[1]-e[1],sign*(w[0]-e[0]))*180/Math.PI,
   wristBend:(side==='R'?q.rightHand:q.leftHand).cuff,tip:q.actionContacts[0].tip}
}
async function main(){
 const {meta,lib,rig,imgs,ctl}=await read()
 // Exercise the same single-frame solver used for interactive dragging.
 const pose=ctl.pose('idle',0)
 for(const hand of ['R','L'])for(const point of ['index','palm']){
   const right=hand==='R',sign=right?-1:1
   const m=structuredClone(meta),b=m.scarfB
   b.spatial=true;b.bindings=[{hand,point,spatial:true,target:'test',channel:'reachTest'}]
   for(const dx of [78,86,94,102,110,118])for(const y of [300,310,320,330,340]){
     const at=[(right?199:288)+sign*dx,y]
     b.targets.test={bone:'stage',at}
     const q=rig.solve(m,{...pose,reachTest:1})
     const [s,e,w]=arm(q,hand)
     const clear=(e[0]-s[0])*sign
     const actual=kit.probe(m,right?q.hand:q.handL,right?q.rightHand:q.leftHand,hand,point)
     const gap=dist(actual,at)
     assert(clear>3&&gap<1e-5,[hand,point,at,clear,gap].join('/'))
     assert(dist(s,e)>=41.49&&dist(s,e)<=69.01&&dist(e,w)>=31.99&&dist(e,w)<=67.01)
     stats.minClearance=Math.min(stats.minClearance,clear)
     stats.peakGap=Math.max(stats.peakGap,gap)
     stats.points++
   }
 }
 const a=examples.actions.find(a=>a.id==='aimLow')
 const mirror=structuredClone(a)
 mirror.id='opposite';Object.assign(mirror.contacts[0],{hand:'L',target:'mirror'})
 const pack={...examples,anchors:{...examples.anchors,mirror:{bone:'stage',at:[377,331]}},actions:[a,mirror]}
 const {engine,model}=kit.install(rig,meta,lib,pack)
 const g=createCanvas(480,720).getContext('2d')
 for(const action of pack.actions){
   const side=action.contacts[0].hand,right=side==='R'
   let prior,v
   for(let i=0;i<=186;i++){
     const t=i/60
     const raw=engine.pose(action.id,t),p=engine.decorate(raw,t,{wind:1,breeze:.34,air:t})
     const q=rig.solve(model,p),row=arm(q,side),[s,e,w]=row
     const matrix=right?q.hand:q.handL
     const wrist=rig.xy(matrix,model.joints['wrist'+side])
     stats.peakWristGap=Math.max(stats.peakWristGap,dist(wrist,w))
     const tip=kit.probe(model,matrix,right?q.rightHand:q.leftHand,side,'index')
     const points=[s,e,w,tip]
     if(i===90)stats[side]=info(q,side)
     if(i>=69&&i<=115){
       const result=info(q,side)
       assert(result.outward>10&&result.forearm>22&&result.forearm<55)
       assert(Math.abs(result.wristBend)<=25&&tip[1]>w[1])
       stats.peakGap=Math.max(stats.peakGap,q.actionContacts[0].gap)
     }
     if(i%9===0){
       g.clearRect(0,0,480,720)
       rig.draw(g,model,imgs,p)
       for(const [x,y]of [e,w])assert(g.getImageData(x|0,y|0,1,1).data[3]>100,side+' open seam '+i)
       stats.rendered++
     }
     if(prior){
       const dv=points.map(([x,y],j)=>[x-prior[j][0],y-prior[j][1]])
       stats.peakStep=Math.max(stats.peakStep,...dv.map(d=>Math.hypot(...d)))
       if(v)stats.peakChange=Math.max(stats.peakChange,...dv.map((d,j)=>dist(d,v[j])))
       v=dv
     }
     prior=points;stats.frames++
   }
 }
 const player=engine.player(a.id);player.seek(1.45)
 for(const target of ['opposite','wave','aimLow','think','opposite','listen','idle']){
   const before=rig.solve(model,player.sample())
   player.play(target)
   const after=rig.solve(model,player.sample())
   for(const hand of ['R','L'])arm(before,hand).forEach((p,i)=>{
     stats.cutJump=Math.max(stats.cutJump,dist(p,arm(after,hand)[i]))
   })
   for(let i=0;i<34;i++){player.advance(1/60);assert(arm(rig.solve(model,player.sample()),'R').flat().every(Number.isFinite))}
 }
 assert(stats.cutJump<1e-6&&stats.peakGap<1e-5&&stats.peakWristGap<1e-6)
 assert(stats.peakStep<10&&stats.peakChange<1.5,JSON.stringify(stats))
 if(process.argv[2]){
   const dir=path.resolve(process.argv[2])
   const old=require(path.join(dir,'b-local.cjs')).bind()
   const base=require(path.join(dir,'action-kit.js')).install(old.rig,old.meta,old.lib,pack)
   stats.previous=info(old.rig.solve(base.model,base.engine.decorate(base.engine.pose(a.id,1.5),1.5,{wind:1,breeze:.34,air:1.5})),'R')
   assert(stats.previous.outward<0&&dist(stats.previous.tip,stats.R.tip)<1e-6)
 }
 const folder=path.join(root,'Reports',version);fs.mkdirSync(folder,{recursive:true})
 fs.writeFileSync(path.join(folder,'reach-plane-check.json'),JSON.stringify(stats,null,2))
 console.log('PASS',stats)
}
main().catch(e=>{console.error(e);process.exitCode=1})
