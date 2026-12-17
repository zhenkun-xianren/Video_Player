// Measure the painted hand in screen coordinates and the eyelid in head
// space. All distances here refer to the 480 × 720 character coordinates.
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs')
const {createCanvas}=require('@napi-rs/canvas')
const {read,root}=require('./local.cjs'),skin=require('./skin.js')
const span=xs=>Math.max(...xs)-Math.min(...xs)
const delta=(a,b)=>a.map((x,i)=>x-b[i])
const len=a=>Math.hypot(...a)
function wave({ctl,rig,meta}){
 const series=[]
 for(let i=279;i<=375;i++){
   const t=i/60,q=rig.solve(meta,ctl.pose('demo',t))
   const tip=q.rightHand.joints.map(f=>rig.handModel.world(meta,q.hand,f.world[3]))
   series.push({t,roll:q.pose.palmTurn,elbow:q.points[3][0],wrist:q.points[4][0],middle:tip[2],
     width:len(delta(tip[0],tip[3])),hold:q.grip.weight})
 }
 const speed=series.slice(1).map((s,i)=>delta(s.middle,series[i].middle))
 const turns=key=>series.slice(1,-1).filter((s,i)=>(key(s)-key(series[i]))*(key(s)-key(series[i+2]))>0).map(s=>s.t)
 const elbow=turns(s=>s.elbow),wrist=turns(s=>s.wrist),tip=turns(s=>s.middle[0])
 return {rollSpan:span(series.map(s=>s.roll)),peakTipStep:Math.max(...speed.map(len)),
  peakStepChange:Math.max(...speed.slice(1).map((v,i)=>len(delta(v,speed[i])))),
  minWidth:Math.min(...series.map(s=>s.width)),minContact:Math.min(...series.map(s=>s.hold)),
  elbow,wrist,tip,firstSweep:span(series.filter(s=>s.t<5.4).map(s=>s.middle[0])),
  secondSweep:span(series.filter(s=>s.t>5.4).map(s=>s.middle[0]))}
}
async function main(){
 const session=await read(),{ctl,rig,meta,imgs,lib}=session
 const now=wave(session),stats={now}
 assert(now.rollSpan<26&&now.rollSpan>15&&now.minWidth>20)
 assert(now.minContact>.999&&now.peakTipStep<3.6&&now.peakStepChange<.64)
 assert(now.firstSweep>36&&now.secondSweep/now.firstSweep<.86&&now.secondSweep>25)
 for(let i=0;i<3;i++)assert(now.elbow[i]<now.wrist[i]&&now.wrist[i]<now.tip[i],'elbow must lead the wrist and fingers')
 if(process.argv[2]){
   const previous=await require(path.resolve(process.argv[2],'local.cjs')).read()
   const old=wave(previous)
   stats.previous=old
   assert.deepEqual(previous.lib.actions,lib.actions)
   assert.deepEqual(previous.lib.handPoses,lib.handPoses)
   assert(now.rollSpan<old.rollSpan*.5&&now.peakStepChange<old.peakStepChange*.8)
 }
 const {model,images}=skin.bundle(meta,imgs)
 const canvas=createCanvas(136,99),g=canvas.getContext('2d')
 let minAlpha=255,blinkFrames=0,last=0,peak=0,previous=0
 for(const [a,b]of [[12,12.55],[14.55,16]]){
   for(let i=Math.round(a*60);i<=Math.round(b*60);i++){
     const t=i/60,p=ctl.decorate(ctl.pose('demo',t),t),q=rig.solve(meta,p)
     if(p.eyes&&t>14)blinkFrames++
     if(t>15)assert.equal(p.lid,0,'last gaze should be open')
     if(p.lid)last=t
     peak=Math.max(peak,Math.abs(previous-p.lid));previous=p.lid
     const [c,s,h,k,x,y]=q.head
     g.resetTransform();g.clearRect(0,0,136,99)
     g.scale(1.5,1.5);g.translate(-196,-84);g.transform(c,-s,-h,k,-c*x-h*y,-s*x-k*y)
     skin.draw(g,model,images.head,'head',q)
     const pixels=g.getImageData(25,27,82,52).data
     for(let j=3;j<pixels.length;j+=4)minAlpha=Math.min(minAlpha,pixels[j])
   }
 }
 assert(minAlpha>230&&blinkFrames>=5&&blinkFrames<=10&&peak<.29)
 // At both eyes, the lash must travel monotonically over the iris.
 const pathY=[]
 for(let index=0;index<=skin.lidSteps;index++){
   const lid=skin.lidFrame(meta,imgs.blink,index)
   const data=lid.getContext('2d').getImageData(0,0,lid.width,lid.height).data
   const ys=[]
   for(const [cx,cy] of [[221.7,120.5],[259.6,109]]){
     let total=0,sum=0
     for(let j=0;j<lid.height;j++)for(let i=0;i<lid.width;i++){
       const dx=204+(i+.5)/3-cx,dy=90+(j+.5)/3-cy
       if(Math.abs(.956*dx-.294*dy)>2)continue
       const o=(j*lid.width+i)*4
       const ink=Math.max(0,125-data[o+1])*data[o+3]
       total+=ink;sum+=ink*(.294*dx+.956*dy)
     }
     if(index===0)assert.equal(total,0)
     else {assert(total>0);ys.push(sum/total)}
   }
   if(ys.length)pathY.push(ys)
 }
 for(let j=0;j<2;j++){
   assert(pathY.at(-1)[j]-pathY[0][j]>6)
   for(let i=1;i<pathY.length;i++)assert(pathY[i][j]>=pathY[i-1][j]-.03)
 }
 stats.blink={minAlpha,blinkFrames,last,peak,positions:pathY.length}
 console.log(stats)
 const dir=path.join(root,'Reports',require('./package.json').version)
 fs.mkdirSync(dir,{recursive:true})
 fs.writeFileSync(path.join(dir,'greeting-check.json'),JSON.stringify(stats,null,2)+'\n')
}
main().catch(e=>{console.error(e);process.exitCode=1})
