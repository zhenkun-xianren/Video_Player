const {read,root,model}=require('./local.cjs')
const fs=require('fs'),path=require('path'),assert=require('node:assert/strict')
const {createCanvas,loadImage}=require('@napi-rs/canvas')
const out=path.join(root,'Reports/0.7.11')
const verify=(v,msg)=>assert(v,msg)
async function test(){
 const {rig,meta,lib,imgs,ctl}=await read()
 const channels=lib.channels
 const j=meta.joints
 const stats={actions:Object.keys(lib.actions).length,poses:0,interrupted:0,peakSeam:0,peakInterruption:0,peakPalmStep:0,visibleFrames:0,maxDetached:0,peakTransitionStep:0,silhouettes:0}
 const stack=new Int32Array(480*720),vis=new Uint8Array(stack.length)
 // Flood fill the opaque silhouette to catch floating pieces left by the source sleeves.
 function detached(buf){
  const w=480,h=720
  const fill=seed=>{
    let top=0,n=0
    stack[top++]=seed;vis[seed]=1
    while(top){
     const i=stack[--top];n++
     for(let y=i-w;y<=i+w;y+=w)for(let j=y-1;j<=y+1;j++){
      if(!vis[j]&&buf[4*j+3]>=110){vis[j]=1;stack[top++]=j}
     }
    }
    return n
  }
  vis.fill(0)
  fill(240*w+245)
  let area=0,where
  for(let i=0;i<w*h;i++){
   if(vis[i]||buf[4*i+3]<110)continue
   const s=fill(i)
   if(s>area){area=s;where=[i%480,Math.floor(i/w)]}
  }
  return [area,where]
 }
 const canvas=createCanvas(480,720),g=canvas.getContext('2d')
 function check(p){
  const m=rig.solve(meta,p)
  for(const key of channels){
    const [lo,hi]=meta.limits[key]
    verify(p[key]>=lo-1e-7&&p[key]<=hi+1e-7,key+' out of range')
  }
  for(const [a,b,key] of [['torso','head','neck'],['collarR','upper','shoulderR'],['collarL','upperL','shoulderL'],['upperL','foreL','elbowL'],['cuffL','handL','wristL'],['upper','fore','elbowR'],['cuff','hand','wristR']]){
    const [x,y]=rig.xy(m[a],j[key]),[r,s]=rig.xy(m[b],j[key])
    stats.peakSeam=Math.max(stats.peakSeam,Math.hypot(x-r,y-s))
  }
  for(const [side,sign] of [['R',-1],['L',1]]){
    const at=rig.xy(m.torso,[j.collar[0],j.collar[1]+sign*p['clav'+side]*1.32])
    const actual=rig.xy(m['collar'+side],j.collar)
    stats.peakSeam=Math.max(stats.peakSeam,Math.hypot(at[0]-actual[0],at[1]-actual[1]))
  }
  stats.poses++
  return m
 }
 const legPins=[]
 for(const side of ['R','L'])for(let y=362;y<688;y+=2){
   const x=side==='R'?230-18*Math.max(0,(y-470)/215):266+17*Math.max(0,(y-470)/215)
   legPins.push(require('./skin.js').pin(meta,y<380?'coat':'leg'+side,[x,Math.max(y,365)]))
 }
 const names=Object.keys(lib.actions)
 for(const id of names){
   const a=lib.actions[id]
   let last
   for(let frame=0;frame<=Math.round(a.duration*60);frame++){
     const t=frame/60,p=ctl.decorate(ctl.pose(id,t),t),m=check(p)
     const [x,y]=m.points.at(-1),[lx,ly]=m.left.at(-1)
     if(last)stats.peakPalmStep=Math.max(stats.peakPalmStep,Math.hypot(x-last[0],y-last[1]),Math.hypot(lx-last[2],ly-last[3]))
     last=[x,y,lx,ly]
     if(frame%2===0){
       g.clearRect(0,0,480,720);rig.draw(g,meta,imgs,p);stats.visibleFrames++
       const raw=canvas.data()
       for(const [name,point] of [['首',m.points[0]],['颈',m.points[1]],['肘',m.points[3]],['腕',m.points[4]],['掌',m.points[5]],['左肩',m.left[0]],['左肘',m.left[1]],['左腕',m.left[2]],['左掌',m.left[3]]]){
         const [a,b]=point.map(Math.round)
         assert(raw[4*(480*b+a)+3]>100,'empty joint '+id+' '+name+' at '+t)
       }
       if(frame%6===0){
         stats.silhouettes++
         const [area,where]=detached(raw)
         if(area>stats.maxDetached){stats.maxDetached=area;stats.worstFragment=[id,t,where];console.log('fragment',area,id,t,where)}
       }
       // Trace each leg separately, from the skirt through the bow.
       for(const pin of legPins){
         const [u,v]=pin(m).map(Math.floor)
         assert(raw[(v*480+u)*4+3]>245,'stocking gap '+id+' '+t+' '+u+' '+v)
       }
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
     let before=rig.solve(meta,current)
     for(let i=0;i<48;i++){
       player.advance(1/60)
       const now=check(player.sample())
       for(const side of ['points','left']){
        const a=before[side].at(-1),b=now[side].at(-1)
        const dist=Math.hypot(a[0]-b[0],a[1]-b[1])
        if(dist>stats.peakTransitionStep){stats.peakTransitionStep=dist;stats.fastest=[id,next,u,i,side]}
       }
       before=now
     }
     stats.interrupted++
   }
 }
 assert(stats.silhouettes>0&&stats.maxDetached<4,'floating foreground patch')
 assert(stats.peakTransitionStep<12,'hand moves too far when interrupted')
 assert(stats.peakPalmStep<15)
 assert(stats.peakSeam<1e-8&&stats.peakInterruption<1e-8)
 const source=await loadImage(path.join(model,'reference.png'))
 g.clearRect(0,0,480,720);g.drawImage(source,0,0,480,720)
 const still=Buffer.from(canvas.data())
 g.clearRect(0,0,480,720);rig.draw(g,meta,imgs,ctl.pose('idle',0))
 const base=Buffer.from(canvas.data())
 // The undeformed reference includes only the source layers. The active
 // hairstyle (including independent flyaways) is checked for every clip.
 let sum=0,big=0,unchangedSum=0,unchangedBig=0
 for(let i=0;i<base.length;i+=4){
  const delta=(Math.abs(still[i]-base[i])+Math.abs(still[i+1]-base[i+1])+Math.abs(still[i+2]-base[i+2]))/3
  sum+=delta;if(delta>35)big++
  const x=(i/4)%480,y=Math.floor(i/(4*480))
  // The two arms and opened stance have new silhouettes. Compare all other regions.
  if((x<57||x>190||y<265||y>389)&&(x<267||x>345||y<163||y>277)&&(x<178||x>310||y<370)){
    unchangedSum+=delta;if(delta>35)unchangedBig++
  }
 }
 stats.meanIdleRgb=+(sum/(480*720)).toFixed(3)
 stats.changedIdlePixelsAbove35=big
 stats.changedOutsideArms=unchangedBig
 assert(unchangedSum/(480*720)<1&&unchangedBig<2000,'idle body differs from the original')
 // The original crossed reference is retained alongside the new leg bindings.
 const v1=path.join(root,'Models/Daily-v1/model.json')
 if(fs.existsSync(v1)){
   const old=JSON.parse(fs.readFileSync(v1))
   const unchanged=['head','legs','blink','mouth1','mouth2','mouth3']
   for(const key of unchanged)assert.equal(meta.layers[key].sha256,old.layers[key].sha256,key)
   stats.matchedBaselineLayers=unchanged
 }
 const hands=ctl.hands(),held=ctl.pose('both',1.3)
 for(const preset of Object.keys(lib.handPoses).concat('auto')){
   const prior=hands.sample(held)
   hands.set(preset,held)
   assert.deepEqual(prior,hands.sample(held))
   for(let i=0;i<48&&hands.moving;i++){hands.advance(1/60);check(hands.sample(held))}
   assert(!hands.moving)
   const out=hands.sample(held)
   g.clearRect(0,0,480,720);rig.draw(g,meta,imgs,out)
   assert(detached(canvas.data())[0]<4,'detached finger '+preset)
   if(preset==='auto')assert.deepEqual(out,held)
   else assert.deepEqual(lib.handChannels.map(k=>out[k]),lib.handPoses[preset].values)
 }
 let seed=45
 function random(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
 const stress=ctl.player('demo')
 stats.rapidChanges=0;stats.minSideMargin=480
 for(let n=0;n<500;n++){
   const id=names[Math.floor(random()*names.length)]
   const first=stress.sample();stress.play(id)
   for(const key of channels)assert(Math.abs(first[key]-stress.sample()[key])<1e-8)
   const hold=1+Math.floor(random()*80)
   for(let t=0;t<hold;t++){
     stress.advance(1/60,true)
     const q=rig.solve(meta,stress.sample())
     for(const finger of q.rightHand.joints){
       const [x,y]=rig.handModel.world(meta,q.hand,finger.world.at(-1))
       stats.minSideMargin=Math.min(stats.minSideMargin,480-x,x)
       assert(y>0&&y<720)
     }
     for(const finger of q.leftHand.joints){
       const [x,y]=rig.handModel.world(meta,q.handL,finger.world.at(-1),'L')
       stats.minSideMargin=Math.min(stats.minSideMargin,480-x,x)
       assert(y>0&&y<720)
     }
   }
   stats.rapidChanges++
 }
 assert(stats.minSideMargin>=8,'finger near horizontal crop')
 const a=ctl.player('wave')
 for(let i=0;i<100;i++){a.advance(.1);a.play(names[(i*5)%names.length]);check(a.sample())}
 a.play('missing');assert.equal(a.id,'idle')
 assert.throws(()=>rig.validate(meta,{...lib,rig:'unknown'}))
 const bad=structuredClone(lib);bad.actions.greet.parts.push([0,'wave'])
 assert.throws(()=>rig.validate(meta,bad))
 fs.mkdirSync(out,{recursive:true})
 fs.writeFileSync(path.join(out,'motion-check.json'),JSON.stringify(stats,null,2)+'\n')
 console.log('PASS',stats)
}
test().catch(e=>{console.error(e);process.exitCode=1})
