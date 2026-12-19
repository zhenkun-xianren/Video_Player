// The companion and the rehearsal use the same turn controller. No input
// audio is captured here. Only the existing application can start recording.
;(function(global){
'use strict'
const faceRig=typeof module==='object'?require('./facial.js'):global.QigongFacial
const portrait=typeof module==='object'?require('./portrait.js'):global.QigongPortrait
const cloth=typeof module==='object'?require('./cloth.js'):global.QigongCloth
const prosody=typeof module==='object'?require('./prosody.js'):global.QigongProsody
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x))
const smooth=x=>{x=clamp(x);return x*x*x*(10+x*(-15+6*x))}
const pulse=(age,center,rise,fall)=>smooth(1-Math.abs(age-center)/(age<center?rise:fall))
const hz=120
const labels={idle:'自然待机',waiting:'等待说话',hearing:'正在倾听',thinking:'思考中',
 ready:'准备回应',reply:'日语播报',finish:'说完收势',interrupt:'打断后倾听'}
const names={waiting:'自然',hearing:'专注',thinking:'思考',ready:'亲切',interrupt:'专注',finish:'浅笑'}
const actions={laugh:'both',shy:'tilt',explain:'both',speak:'talk',speakPoint:'guide',
 speakBoth:'both',speakChest:'nod',comfort:'listen',bye:'wave',doubleWave:'wave',nodTwice:'nod'}
// Neck translation, upper-body depth, roll, shoulder rise, smile, eyelid
// tension, brow elevation, asymmetry and the two local gaze coordinates.
function target(mode,t){
 const shift=Math.sin(1.29*t)*.55+Math.sin(.53*t)*.45
 if(mode==='waiting')return [1.05,.50,1.12,.07,.12,-.03,.14,.04,0,0]
 if(mode==='hearing'||mode==='interrupt'){
   const caught=mode==='interrupt',reach=1-smooth((t-1.25)/2.1)*.22
   const nod=caught?0:pulse(t,1.31,.24,.46)
   const lift=pulse(t,.21,.19,.44)
   const weight=caught?1-smooth((t-1.42)/1.05):1
   if(!caught)return [.75*shift,1.86*nod-.36*lift,.6*shift-.62*nod,-.14*nod,
      .05+.07*nod,-.02,.08+.14*lift,.04,0,.018]
   return [(5.35+.83*shift)*reach,(4.45+2.75*nod-.68*lift)*reach,
     (5.6+.76*shift-.86*nod)*reach,.29-.34*nod,.18+.09*nod,-.052+.08*nod,
     .31+(caught ? .29 : .14)*lift,.09,0,.026].map(x=>x*weight)
 }
 if(mode==='thinking'){
   const glance=smooth((t-1.24)/1.12)
   const first=pulse(t,.18,.18,.22)
   return [.64*shift,.27*shift,.49*shift,-.05,
     -.05,-.03,.13,.07,.45*first-.29*glance,-.35*first-.09+.24*glance]
 }
 if(mode==='ready'){
   const intake=pulse(t,.24,.24,.58)
   return [-1.33,-.65-1.72*intake,-1.10,.13+.42*intake,.33,-.052,.31,.09,0,0]
 }
 if(mode==='finish'){
   const rest=1-smooth((t-.31)/.75)
   return [1.22*rest,1.68*rest,1.8*rest,-.12*rest,.33*rest,.07*rest,.16*rest,0,0,0]
 }
 return Array(10).fill(0)
}
// Continuous position and tangent survive a new event. The eyes settle
// first. The neck and the shoulders then move together, with their own
// cloth and hair response computed at the same fixed clock as the main rig.
function attention(model){
 const rates=[10.7,12.6,10.2,12.8,13,15,15,13,25,24]
 const x=rates.map(()=>0),v=x.slice()
 const hair=portrait.simulator(model.joints,hz),fabric=cloth.simulator(hz)
 let locks,folds,prior=x.slice(),from=x.slice(),lastMode=null
 function step(mode,t){
   if(mode!==lastMode){from=prior;lastMode=mode}
   // A quick recognition result may cross two states within a blink.
   // Start each target from the last command actually integrated.
   const goal=target(mode,t).map((y,j)=>{
     const ramp=j>7 ? .065 : j>3 ? .12 : .19
     return from[j]+(y-from[j])*smooth(t/ramp)
   })
   prior=goal
   for(let j=0;j<x.length;j++){
     const w=rates[j],d=x[j]-goal[j],z=v[j]+w*d,e=Math.exp(-w/hz)
     x[j]=goal[j]+(d+z/hz)*e
     v[j]=(v[j]-w*z/hz)*e
   }
   const delta={lean:x[0],bow:x[1],tilt:x[2],clavR:x[3],clavL:-x[3],turn:0,weight:0,roll:0,drop:0}
   locks=hair(delta);folds=fabric(delta)
 }
 function apply(p){
   const move=(k,amount)=>{
     const [lo,hi]=model.limits[k],range=amount>0?hi-p[k]:p[k]-lo
     const s=Math.abs(amount)
     if(s&&range>0)p[k]+=range<2*s?Math.sign(amount)*range*(1-range/(4*s)):amount
   }
   move('lean',x[0]);move('bow',x[1]);move('tilt',x[2]);move('clavR',x[3]);move('clavL',-x[3])
   p.feeling=p.feeling.map((f,j)=>j<4?clamp(f+x[j+4]*(1-Math.abs(f)),-1,1):f)
   p.focus=p.focus.slice();p.focus[3]+=x[8];p.focus[4]+=x[9]
   if(locks)p.locks=p.locks.map((a,j)=>a+3.45*Math.tanh(locks[j]*.63/3.45))
   if(folds)p.fabric=p.fabric.map((a,j)=>a+folds[j]*.77)
   return p
 }
 return {step,apply}
}
function create(engine,model,lib){
 const player=engine.player()
 let layer=attention(model),mode='idle',since=0,carry=0,elapsed=0,phaseAge=0
 const sustained=!!model.scarfB?.stance?.sustain
 const reentry=!!model.scarfB?.stance?.reentry
 let releaseIn=0
 let speaking=false,reduced=false,voice=[0,0,0],closing=null,delivery=null,gain=0,tail=null
 let at=0,timed=false,onset=null
 function release(){
   if(!closing&&voice.some(x=>x>0))closing={from:voice,at:elapsed}
   if(delivery&&tail===null)tail={at:elapsed,gain}
 }
 function change(action,inSpeech=false,reduce=false,phase=''){
   const next=inSpeech?'reply':Object.hasOwn(labels,phase)?phase:'idle'
   if(next!==mode){since=0;phaseAge=0;mode=next}
   speaking=inSpeech
   if(!speaking)release()
   if(reduced!==reduce){layer=attention(model);carry=0}
   reduced=reduce
   // Recognition and microphone callbacks can pass through several
   // statuses before the next paint. Change the face and stop speech
   // immediately, but let a raised arm wait briefly for the next intent.
   if(reentry&&!reduce&&(next==='interrupt'||next==='waiting'||next==='ready')&&
      lib.actions[player.id].hold&&player.age<=lib.actions[player.id].hold){
     if(!releaseIn)releaseIn=.15
     return
   }
   releaseIn=0
   // Look up immediately. If recognition completes in a fraction of a
   // second, avoid starting and reversing an unnecessary arm gesture.
   if(next==='thinking'&&!reduce)return
   const target=actions[action]||action
   const id=next==='hearing'?'listen':next==='thinking'?'think':
      next!=='idle'&&!speaking?'idle':Object.hasOwn(lib.actions,target)?target:inSpeech?'talk':'idle'
   if(player.id!==id||player.age>=player.duration)player.play(id,reduce)
 }
 function advance(dt,sound=null){
   elapsed+=dt
   if(!reduced){
     carry+=dt*hz
     while(carry>=1-1e-8){since+=1/hz;layer.step(mode,since);carry-=1}
     // Split the frame at the recognition grace period. A slow display
     // must not donate the entire last listening frame to the next pose.
     let remaining=dt
     if(releaseIn){
       const step=Math.min(remaining,releaseIn)
       player.advance(step,false,true)
       releaseIn-=step;remaining-=step
       if(releaseIn<1e-9){releaseIn=0;player.play('idle')}
     }
     // A clip already on its way down may coast through recognition.
     // Only a confirmed request for that pose should call it back.
     const stop=lib.actions[player.id].hold
     const canWait=!reentry||!stop||player.age<=stop
     if(mode==='thinking'&&player.id!=='think'){
       const wait=sustained?Math.max(0,.16-phaseAge):since>=.16?0:Infinity
       if(remaining+1e-9>=wait){
         if(wait>0)player.advance(wait,false,canWait)
         player.play('think')
         remaining=Math.max(0,remaining-wait)
       }
     }
     phaseAge+=dt
     const holding=mode==='hearing'||(mode==='thinking'&&(player.id==='think'||canWait))
     player.advance(remaining,false,holding)
     // A gesture is a single intention. A long answer continues with the
     // sound-driven prosody rather than restarting a 3.4 s talk cycle.
     if(player.age>=player.duration&&player.id!=='idle')player.play('idle')
   }
   // A stale packet from the cancelled utterance must not reopen the lips.
   if(!speaking)sound=null
   if(sound){
     onset??=elapsed
     voice=sound.voice;closing=null;at=sound.time;timed=sound.timed
   }else{
     release();at=0;timed=false;onset=null
     if(closing){
       const u=clamp((elapsed-closing.at)/.124)
       voice=closing.from.map(x=>x*(1-u*u*(3-2*u)))
       if(u===1)closing=null
     }else voice=[0,0,0]
   }
   if(reduced){delivery=tail=null;gain=0}
   else if(sound?.motion){
     delivery=sound.motion(at,model.joints);gain=delivery?smooth((elapsed-onset)/.18):0;tail=null
   }else if(delivery){
     tail??={at:elapsed,gain}
     gain=tail.gain*prosody.release(elapsed-tail.at)
     if(!gain)delivery=tail=null
   }
 }
 function sample(){
   const raw=player.sample()
   if(!reduced)layer.apply(raw)
   if(speaking&&since<.9)raw.blinkGaps.push([.32-since,.32])
   if(mode==='hearing'&&since<1.1)raw.blinkGaps.push([.43-since,.43])
   return {raw,voice,delivery,gain,at,timed,phase:mode,base:player.id,age:player.age,held:player.held,
      speaking,reduced,elapsed:reduced?0:player.elapsed}
 }
 function reset(){
   layer=attention(model);mode='idle';phaseAge=since=elapsed=carry=0;reduced=speaking=false
   closing=delivery=tail=onset=null;releaseIn=at=gain=0;timed=false;voice=[0,0,0]
   player.play('idle',true);player.seek(0)
 }
 return {advance,sample,change,reset,endSpeech(){change('idle',false,reduced,'finish')}}
}
const lead=6
// A 6 s silent pre-roll demonstrates waiting, a long input and thinking.
// All four sentences below use the existing recording unchanged.
const events=[
 [0,'waiting','listen'],[.72,'hearing','listen'],[4.26,'thinking','think'],[6.12,'ready','think'],
 [6.61,'reply','speak'],[7.92,'finish','idle'],[8.40,'waiting','listen'],
 [8.60,'hearing','listen'],[9.32,'thinking','think'],[9.74,'ready','think'],
 [9.95,'reply','greet'],[11.86,'interrupt','idle'],[12.33,'waiting','listen'],
 [12.65,'hearing','listen'],[13.13,'thinking','think'],[13.49,'reply','speakPoint'],
 [15.43,'finish','idle'],[15.91,'waiting','listen'],[16.19,'thinking','think'],
 [16.73,'reply','speak'],[19.8,'finish','idle'],[20.28,'waiting','listen'],[21.16,'idle','idle']
]
function soundAt(driver,t){
 const time=t-lead
 if(!driver.line(time))return null
 return {time,voice:driver.sample(time),timed:driver.timed,motion:driver.motion}
}
// Replaying a fixed input log makes arbitrary scrub order and playback
// rate independent of the number of browser frames actually displayed.
const sustainedEvents=[
 [0,'waiting','idle'],[.25,'hearing','listen'],[5.75,'thinking','think'],
 [11,'reply','wave'],[12.5,'hearing','listen'],[14.5,'finish','idle'],[15.55,'idle','idle']
]
function rehearsal(engine,model,lib,driver){
 return timeline(create(engine,model,lib),events,lead+driver.duration,driver)
}
// This silent sequence also runs against an older controller for comparisons.
function holdPreview(engine,model,lib,controller=create){
 return timeline(controller(engine,model,lib),sustainedEvents,16,null)
}
// The reply action and the next live intention share a clip. In both
// examples recognition starts after the hand has already begun to drop.
const reentryEvents=[
 [0,'reply','comfort'],[2.25,'hearing','listen'],[3.86,'ready','think'],
 [4.12,'reply','think'],[7.02,'thinking','think'],[8.62,'ready','think'],
 [8.72,'hearing','listen'],[9.68,'reply','greet'],[10.35,'interrupt','idle'],
 [10.46,'hearing','listen'],[11.52,'finish','idle'],[12.8,'idle','idle']
]
function reentryPreview(engine,model,lib,controller=create){
 return timeline(controller(engine,model,lib),reentryEvents,13,null)
}
function reentryLabel(state){
 if(state.phase==='reply')return ({listen:'安慰 · 手臂回落',think:'回应 · 托腮',greet:'挥手问候'})[state.base]||'回应'
 return ({hearing:'再次倾听',thinking:'继续思考',ready:'准备回应',interrupt:'打断挥手',finish:'放下手臂'})[state.phase]||labels[state.phase]
}
function timeline(turn,events,duration,driver){
 const history=[]
 let next=0
 function sample(t){
   const index=Math.round(clamp(t,0,duration)*hz)
   while(history.length<=index){
     const i=history.length,time=i/hz
     const sound=driver?soundAt(driver,time):null
     turn.advance(i?1/hz:0,events[next-1]?.[1]==='reply'?sound:null)
     while(next<events.length&&events[next][0]<=time+1e-8){
       const [,phase,action]=events[next++]
       turn.change(action,phase==='reply',false,phase)
     }
     const pose=turn.sample()
     // The opening line of the Japanese take is a spoken welcome before
     // the wave. Apply the same eye treatment to both greetings.
     if(driver&&pose.speaking&&driver.line(time-lead)===driver.track.lines[0]){
       pose.raw.openGreeting=true
       const [start,end]=driver.track.lines[0],rate=driver.track.rate
       pose.raw.face=faceRig.welcome(time-lead-start/rate,(end-start)/rate)
     }
     history.push(pose)
   }
   return history[index]
 }
 return {duration,sample,events}
}
function pad(bytes){
 const source=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
 const silence=source.getUint32(28,true)*lead
 const result=new Uint8Array(bytes.length+silence),header=new DataView(result.buffer)
 result.set(bytes.subarray(0,44));result.set(bytes.subarray(44),44+silence)
 header.setUint32(4,result.length-8,true);header.setUint32(40,result.length-44,true)
 return result
}
const api={create,labels,names,lead,events,soundAt,rehearsal,holdPreview,reentryPreview,reentryLabel,pad}
if(typeof module==='object')module.exports=api
else global.QigongConversation=api
})(globalThis)
