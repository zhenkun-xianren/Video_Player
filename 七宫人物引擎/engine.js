// Pure local-pose solver shared by the desktop player and offline renderer.
;(function(global){
'use strict'
const faceRig=typeof module==='object'?require('./facial.js'):global.QigongFacial
const prosody=typeof module==='object'?require('./prosody.js'):global.QigongProsody
const speech=typeof module==='object'?require('./speech.js'):global.QigongSpeech
const footwork=typeof module==='object'?require('./footwork.js'):global.QigongFootwork
const sustain=typeof module==='object'?require('./sustain.js'):global.QigongSustain
const anticipation=typeof module==='object'?require('./anticipation.js'):global.QigongAnticipation
const spine=typeof module==='object'?require('./spine.js'):global.QigongSpine
const posture=typeof module==='object'?require('./posture.js'):global.QigongPosture
const skin=typeof module==='object'?require('./skin.js'):global.QigongSkin
const handModel=typeof module==='object'?require('./hand.js'):global.QigongHand
const motion=typeof module==='object'?require('./kinematics.js'):global.QigongKinematics
const portrait=typeof module==='object'?require('./portrait.js'):global.QigongPortrait
const lockRig=typeof module==='object'?require('./locks.js'):global.QigongLocks
const cloth=typeof module==='object'?require('./cloth.js'):global.QigongCloth
const collision=typeof module==='object'?require('./collision.js'):global.QigongCollision
const spatial=typeof module==='object'?require('./spatial.js'):global.QigongSpatial
const rhythm=typeof module==='object'?require('./rhythm.js'):global.QigongRhythm
const transition=typeof module==='object'?require('./transition.js'):global.QigongTransition
const layers=typeof module==='object'?require('./action-layers.js'):global.QigongActionLayers
const hairContact=typeof module==='object'?require('./hair-contact.js'):global.QigongHairContact
const sight=typeof module==='object'?require('./sight.js'):global.QigongSight
const gaze=typeof module==='object'?require('./gaze.js'):global.QigongGaze
const rad=Math.PI/180
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v))
function interpolate(frames,t,k){
 let j=1
 while(j<frames.length-1&&frames[j][0]<t)j++
 const l=frames[j-1],r=frames[j],h=r[0]-l[0],u=clamp((t-l[0])/h,0,1),v=1-u
 function rate(i){
   const a=frames[i-1],b=frames[i],c=frames[i+1]
   if(!a||!c)return 0
   const p=(b[k]-a[k])/(b[0]-a[0]),q=(c[k]-b[k])/(c[0]-b[0])
   return p*q<=0?0:2*p*q/(p+q)
 }
 return l[k]+(r[k]-l[k])*u*u*(3-2*u)+h*u*v*(v*rate(j-1)-u*rate(j))
}
function validate(model,lib){
 speech.validate(lib.speechPattern)
 if(new Set(lib.channels).size!==lib.channels.length||lib.channels.length!==Object.keys(model.limits).length||lib.channels.some(k=>!Object.hasOwn(model.limits,k)))throw Error('关节通道不匹配')
 if(lib.rig!==model.id||lib.schema!==1)throw Error('骨架或动作版本不匹配')
 const c=model.contact
 if(!c||c.side!=='L'||!skin.has(c.layer)||!(c.far>c.near&&c.near>=0)||!(c.give>=0&&c.give<=1)||!c.fingers.length||new Set(c.fingers).size!==c.fingers.length||
    c.fingers.some(id=>!model.hand.fingers.some(f=>f.id===id))||lib.neutral[c.channel]!==1||
    Object.entries(c.rest).some(([k,v])=>!lib.handChannels.includes(k)||v!==(lib.neutral[k]??0)))throw Error('接触配置与待机姿势不匹配')
 for(const [k,[freq,gain]]of Object.entries(lib.response)){
   if(!model.limits[k]||!(freq>0&&freq<=60&&gain>=0&&gain<=1))throw Error('惯性参数无效 '+k)
 }
 for(const {values} of Object.values(lib.handPoses)){
   if(values.length!==lib.handChannels.length||values.some((v,i)=>{
     const bound=model.limits[lib.handChannels[i]]
     return !bound||!Number.isFinite(v)||v<bound[0]||v>bound[1]
   }))throw Error('手型参数无效')
 }
 for(const a of Object.values(lib.actions)){
   if(!Number.isFinite(a.duration)||a.duration<=0)throw Error('无效动作时长')
   const spans={}
   for(const [start,id] of a.parts){
     const c=lib.curves[id]
     if(!c||!Number.isFinite(start)||start<0||c.keys.length<2||start+c.keys.at(-1)[0]>a.duration+1e-9)throw Error('动作长度无效 '+id)
     if(c.keys[0][0]!==0||[c.keys[0],c.keys.at(-1)].some(f=>f.slice(1).some((v,i)=>v!==(lib.neutral[c.tracks[i]]??0))))throw Error('动作须从基准姿势起止 '+id)
     // An action can let the wrist trail the elbow without changing
     // the timing of that joint for other actions. Local time must advance.
     for(const [name,delay] of Object.entries(c.delays||{})){
       if(!c.tracks.includes(name)||!Number.isFinite(delay)||delay<0||4*delay>=c.keys.at(-1)[0])throw Error('动作延迟无效 '+id)
     }
     for(const [k,name] of c.tracks.entries()){
       const range=model.limits[name]
       if(!range||!lib.channels.includes(name))throw Error('未知关节 '+name)
       let prev=-1
       for(const f of c.keys){
         if(f.length!==c.tracks.length+1||!f.every(Number.isFinite)||f[0]<=prev||f[k+1]<range[0]||f[k+1]>range[1])throw Error('关键帧或角度超出范围 '+id)
         prev=f[0]
       }
       const end=start+c.keys.at(-1)[0]
       if((spans[name]||[]).some(([x,y])=>start<y-1e-9&&end>x+1e-9))throw Error('同一关节存在两个控制源 '+name)
       ;(spans[name]??=[]).push([start,end])
     }
   }
 }
}
function create(model,lib,sleeveSimulator=null,surface=null,armSimulator=null){
 validate(model,lib)
 const channels=lib.channels
 const zero=()=>Object.fromEntries(channels.map(k=>[k,0]))
 // Reserve a quiet window around an intentional eye closure. Compare the
 // centre of each automatic blink, so the entire blink is kept or skipped.
 const eyelids=new Map(Object.entries(lib.actions).map(([id,action])=>{
   const intervals=[...(action.blinks||[])]
   for(const [start,key]of action.parts){
     for(const [a,b]of lib.curves[key].blinks||[])intervals.push([a+start,b+start])
   }
   return [id,intervals]
 }))
 // Variable holds keep vowels legible and reserve a real rest at phrase boundaries.
 function lip(t,end=Infinity){
   const seq=lib.speechPattern,phase=t%seq.at(-1)[0]
   const shape=seq.findLast(([at])=>at<=phase)[1]
   // Avoid a last isolated frame just before a closed-mouth pause.
   if(end-t<.076)return 0
   return shape
 }
 function authored(id,t){
   const a=lib.actions[id]||lib.actions.idle,p={...zero(),...lib.neutral}
   p.eyes=false;p.mouth=0;p.lid=0;p.voice=[0,0,0]
   function face(layer,age){
      for(const [x,y]of layer.blinks||[])p.lid=Math.max(p.lid,portrait.blink(age,x,y))
      p.eyes=p.lid>.62
      const line=layer.speech?.find(([x,y])=>age>=x&&age<y)
      if(line){
        const t=age-line[0],end=line[1]-line[0]
        p.mouth=lip(t,end);p.voice=speech.sample(lib.speechPattern,t,end)
      }
   }
   for(const [start,key] of a.parts){
     const c=lib.curves[key],age=t-start
     if(age<0||t>=start+c.keys.at(-1)[0])continue
     const d=c.keys.at(-1)[0]
     c.tracks.forEach((k,n)=>{
       // Keep the endpoints exact. Elbows, wrists and fingers settle in sequence.
       const lag=c.delays?.[k]??lib.delays[k]??0
       const u=age/d,local=age-lag*4*u*(1-u)
       const timing=a.rhythm??c.rhythm
       p[k]=timing&&timing!=='original'?rhythm.sample(p,k,c.keys,n+1,local,timing,interpolate)
         :interpolate(c.keys,local,n+1)
     })
     if(!a.faceLayers)face(c,age)
   }
   if(a.faceLayers){
     const source=layers.faceAt(lib,id,t)
     for(const [at,key]of source.action.parts){
       const curve=lib.curves[key],age=source.t-at
       if(age>=0&&age<curve.keys.at(-1)[0])face(curve,age)
     }
     face(source.action,source.t)
   }else face(a,t)
   return p
 }
 // Cache a prefix of each fixed-clock track. Starting an action only needs
 // its first sample. Every seek integrates the same sequence exactly once.
 const continuous=!!model.scarfB?.stance?.sustain
 const reentry=continuous&&!!model.scarfB.stance.reentry
 const route=model.scarfB?.stance?.handovers?transition.index(model,lib,keyed):null
 const transfers=model.scarfB?.stance?.transfer
 const steps=new Map()
 if(transfers)for(const [name,action] of Object.entries(lib.actions))
   steps.set(name,transition.firstStep(lib,action))
 const inertia=new Map(),hz=120
 const response=Object.entries(lib.response)
 const dynamic=['hair','scarf','hem',...Object.keys(lib.response)]
 const tracks=['locks','fabric','pressure','hairLoad']
 if(sleeveSimulator)tracks.push('sleeveFlow')
 if(surface)tracks.push('hairFlow')
 const linked=surface&&sleeveSimulator&&model.scarfB?.stance?.footPlant
 if(linked)tracks.push('spineFlow','sightFlow')
 if(armSimulator)tracks.push('armFlow')
 const plans=new Map()
 function keyed(id,t){
   const p=authored(id,t)
   if(linked){
     const action=lib.actions[id]
     if(!plans.has(id))plans.set(id,anticipation.plan(action,time=>authored(id,time),lib.neutral))
     p.preparation=anticipation.at(plans.get(id),action,t)
   }
   return p
 }
 // Each sleeve mode stores relative displacement, velocity, and its
 // previous goal. Neutralize motion at loop boundaries, never the goal.
 function settleSleeves(p,amount){
   if(p.sleeveFlow)p.sleeveFlow=p.sleeveFlow.map((v,k)=>k%3===2?v:v*amount)
   return p
 }
 function secondary(seed){
   const sleeves=sleeveSimulator?.(model,hz,seed)
   const loose=armSimulator?.(hz,seed)
   const trunk=linked?spine.simulator(hz,seed):null
   const attention=linked?sight.simulator(hz,seed):null
   // The hair and cloth springs need the displacement of the solved
   // torso. Subtract the rest calibration, including on the first
   // sample after interruption, to keep the inertia continuous.
   function moving(p){
     if(!transfers)return p
     p=sight.apply(model,spatial.prepare(model,p))
     const load=posture.balance(model,p)
     let {weight,lean,roll,drop}=load
     const rest=model.scarfB.stance
     if(trunk&&p.spineFlow){
       const original=trunkMatrix(model,p,load)
       const {state,torso}=spine.project(model,p,load,original,translate,mul,about,xy)
       const neck=xy(torso,model.joints.neck),base=xy(original,model.joints.neck)
       weight+=state.dx;roll+=state.roll
       lean+=neck[0]-base[0]-state.dx
       drop+=neck[1]-base[1]
     }
     return {...p,weight:weight-rest.hip,lean:lean+rest.hip-rest.neck,roll,drop}
   }
   const bodySeed=seed&&transfers?{...seed,origin:moving(seed.origin),prev:moving(seed.prev)}:seed
   const hair=portrait.simulator(model.joints,hz,bodySeed),fabric=cloth.simulator(hz,bodySeed)
   const contact=collision.simulator(model,hz,seed),compression=(surface||hairContact).simulator(model,hz,seed)
   return p=>{
     if(trunk)p={...p,spineFlow:trunk.state,sightFlow:attention.state}
     const body=moving(p),locks=hair(body),angles=fabric(body)
     // Estimate contacts without the user-controlled breeze. The final
     // pass samples the real hair, collar and scarf positions again.
     const pose={...p,fabric:angles,locks,wind:1,breeze:0}
     const free=skeleton(model,pose,true)
     const pressure=contact(free)
     pose.pressure=pressure
     free.clothContact=collision.solve(model,free)
     const result={locks,fabric:angles,pressure}
     if(loose)result.armFlow=free.pose.armFlow=loose(free)
     if(surface){
       // B calibrates the head and fits both hands during the sleeve
       // step. Sample hair only after those final contact constraints.
       result.sleeveFlow=sleeves(free)
       if(trunk){
         result.spineFlow=trunk.step(free.girdle)
         const ray=free.eyeRay||p.focus?.slice(3,5)
         result.sightFlow=attention.step(...sight.target(p,ray))
       }
       result.hairLoad=compression(free)
       result.hairFlow=compression.flow()
     }else{
       portrait.solve(free,pose,translate,mul,about)
       result.hairLoad=compression(free)
       if(sleeves)result.sleeveFlow=sleeves(free)
     }
     return result
   }
 }
 function focusAt(source){
   if(!source.action.expression)return gaze.at(source.action,source.t)
   const keys=source.action.expression.keys
   return [0,0,0,interpolate(keys,source.t,5),interpolate(keys,source.t,6)]
 }
 function follow(id){
   const values=[],d=lib.actions[id].duration
   const modes=[[15,.61],[11,.66],[18,.74]]
   const x=[0,0,0],v=[0,0,0]
   const state=response.map(()=>[0,0]),simulate=secondary()
   function step(i){
     const t=i/hz,p=keyed(id,t)
     if(linked)p.focus=focusAt(layers.faceAt(lib,id,t))
     // Critically damped joint followers sampled at a fixed rate. Time
     // scrubbing and exported clips share the same precomputed corrections.
     const load=motion.balance(model,p)
     const end=clamp((d-t)/.24,0,1),fade=end*end*(3-2*end)
     const corrections=response.map(([k,[w,gain]],j)=>{
       const target=p[k]+(load[k]||0)
       const [position,speed]=state[j],z=position-target,h=speed+w*z,e=Math.exp(-w/hz)
       const next=target+(z+h/hz)*e
       state[j]=[next,(speed-w*h/hz)*e]
       const delta=(target-p[k]+(next-target)*gain)*fade
       p[k]+=delta
       return delta
     })
     const drive=[p.tilt*.9+(p.lean+p.weight)*.38,p.turn*.52+p.lean*.35+p.weight*.21,p.roll*.94+p.weight*.25]
     const joints=modes.map(([w,z],j)=>{
       v[j]+=((drive[j]-x[j])*w*w-2*z*w*v[j])/hz
       x[j]+=v[j]/hz
       return (x[j]-drive[j])*fade
     }).concat(corrections)
     const {locks,fabric,pressure,hairLoad,hairFlow,sleeveFlow,spineFlow,sightFlow,armFlow}=simulate({...p,scarf:p.scarf+joints[1],hem:p.hem+joints[2]})
     const tail=xs=>xs.map(x=>x*fade||0)
     const row={joints,locks:tail(locks),fabric:tail(fabric),pressure:tail(pressure),hairLoad:tail(hairLoad)}
     if(sleeveFlow)row.sleeveFlow=sleeveFlow
     if(hairFlow)row.hairFlow=tail(hairFlow)
     if(spineFlow)row.spineFlow=tail(spineFlow)
     if(sightFlow)row.sightFlow=tail(sightFlow)
     // The first entry is the measured socket, not an angular offset.
     if(armFlow)row.armFlow=armFlow.map((v,j)=>j?v*fade:v)
     values.push(settleSleeves(row,fade))
   }
   const last=Math.ceil(hz*d)
   function through(index){
     const end=Math.min(index,last)
     while(values.length<=end)step(values.length)
     return values
   }
   inertia.set(id,through)
   return through
 }
 function pose(id,t){
   if(!Object.hasOwn(lib.actions,id))id='idle'
   const p=keyed(id,t),through=inertia.get(id)||follow(id)
   const a=clamp(t*hz,0,Math.ceil(lib.actions[id].duration*hz)),i=Math.floor(a),u=a-i
   const rows=through(Math.ceil(a))
   const left=rows[i],right=rows[i+1]||left
   for(const [j,k] of dynamic.entries())p[k]=clamp(p[k]+(1-u)*left.joints[j]+u*right.joints[j],...model.limits[k])
   const source=layers.faceAt(lib,id,t)
   const duration=source.action.duration,phase=source.t%duration
   p.blinkGaps=eyelids.get(source.id).map(([start,end])=>{
     const mid=(start+end)*.5
     const gap=mid-phase
     return [(gap-duration*Math.round(gap/duration))*source.scale,.64+(end-start)*.5*source.scale]
   })
   // Defer spontaneous blinks until the salutation has passed. Test the
   // centre of the blink so a composite clip never truncates a closing lid.
   if(source.id==='wave'||source.id==='greet'){
     p.blinkGaps.push([0,1])
     p.openGreeting=true
   }
   else for(const [start,key]of source.action.parts){
     if(key!=='waveBody')continue
     const half=lib.curves[key].keys.at(-1)[0]/2
     p.blinkGaps.push([(start+half-phase)*source.scale,half*source.scale+.21])
     if(phase>=start&&phase<=start+2*half)p.openGreeting=true
   }
   if(source.id==='demo'&&phase<2.1)p.openGreeting=true
   p.face=source.id==='demo'&&phase<2.1?faceRig.welcome(phase,2.1):faceRig.at(source.action,source.t)
   p.feeling=portrait.expression(source.action,source.t,lib)
   p.focus=focusAt(source)
   if(source.action.expression){
     const {keys}=source.action.expression
     const m=p.feeling=Array.from({length:8},(_,i)=>interpolate(keys,source.t,i+1))
     p.face=[0,0,Math.max(0,m[0]*.8),Math.max(0,m[2]),Math.abs(m[1]),Math.max(0,m[7])]
     m[7]=0 // Catchlight is independent of deliberate eyelid closure.
   }
   for(const key of tracks)p[key]=left[key].map((x,k)=>(x*(1-u)+u*right[key][k])||0)
   return p
 }
 // Transitions carry joint displacement and velocity forward, never two pictures.
 function player(initial='idle'){
   let id=initial,age=0,elapsed=0,held=0,blend=null,trail=null,reference=null
   const clock=()=>age+(continuous?held:0)
   function body(t){
     const stop=lib.actions[id].hold
     const extra=continuous&&held>0&&stop?Math.max(0,t-stop):0
     const holdAge=age>stop?Math.min(extra,held):extra
     const exit=extra-holdAge
     // Carry the incoming tangent briefly, without playing the authored
     // release or resetting the support foot while speech is in progress.
     const coast=holdAge*(1-clamp(holdAge/.31,0,1))**3
     // When called back mid-release, reach directly for the held pose.
     // Ease the target clock back onto its authored tangent at the stop.
     // Replaying the initial lift here would dip the arm through neutral.
     const near=blend?.resume&&t<stop?clamp(1-(stop-t)/.16,0,1):0
     const local=holdAge?stop+exit:blend?.resume&&t<stop?stop+(t-stop)*near*near:t
     const p=pose(id,local)
     if(holdAge){
       const u=clamp(exit/.48,0,1),gain=1-u*u*(3-2*u)
       const poseAtStop=reference??=pose(id,stop)
       const goal=coast?pose(id,stop+coast):{...poseAtStop}
       posture.sustain(goal,id,holdAge)
       for(const k of channels){
         const change=goal[k]-poseAtStop[k]
         p[k]=clamp(p[k]+change*gain,...model.limits[k])
       }
       const alive=faceRig.at(lib.actions[id],local,holdAge)
       p.face=p.face.map((v,i)=>v+(alive[i]-v)*gain)
       sustain.adjust(p,id,holdAge,gain,model.limits)
     }else if(!continuous&&held>0){
       p.face=faceRig.at(lib.actions[id],t,held)
       posture.sustain(p,id,held)
     }
     // A planted foot needs the original step curve. Sampling the held
     // footprint here would skip take-off when the return has just ended.
     const stride=blend?.resume&&t<stop?keyed(id,t).stride:p.stride
     const targetHalo=p.halo
     const live=blend?.route&&t<blend.route.end?{...p}:null
     if(blend&&t<.52)faceRig.transition(p,blend,t)
     if(blend&&t<blend.end){
       const d=blend.duration,u=clamp(t/d,0,1),left=(1-u)**2
       portrait.transition(p,blend.origin,u)
       gaze.transition(p,blend,t)
       speech.transition(p,blend,t)
       const pin=model.contact.channel,incoming=p[pin],s=u*u*(3-2*u)
       if(u<1)for(const k of channels){
         if(k==='sightX'||k==='sightY')continue
         const start=lib.neutral[k]??0
         // Bring in an already moving destination without adding two
         // full arm swings. Carry the outgoing tangent through the cut.
         const enter=blend.resume?s:1-(1-u)**3
         const across=blend.crossing&&posture.isReach(k)?blend.crossing:0
         // For an opposite reach, aim first towards the hand's landing
         // pose. Ease back onto the live curve as it nears that pose.
         const towards=across?(blend.landing[k]-start)*(1-s)+(p[k]-start)*s:0
         const approach=(p[k]-start)*enter*(1-across)+across*towards*s
         p[k]=clamp(start+approach+left*((1+2*u)*blend.offset[k]+u*d*blend.speed[k]),...model.limits[k])
       }
       // Passing the hand between the ear and chin brings the elbow
       // forward. Shorten its projection only, with zero end velocities.
       if(blend.bridge){
         const x=clamp((t-.115)/.74,0,1)
         p.reachDepthL=clamp(p.reachDepthL+(.39-p.reachDepthL)*blend.bridge*(4*x*(1-x))**3,0,.44)
       }
       // On return the hand must first decelerate at the collar. Ramping
       // the constraint while it is still flying causes a last-frame snap.
       const v=clamp((t-d*.84)/(blend.end-d*.84),0,1)
       const arrive=1-blend.free*(1-v*v*(3-2*v))
       p[pin]=(1-s)*blend.pin+s*incoming*arrive
     }
     // Keep a raised hand aloft between the ear and chin. Transfer
     // authority directly, with the incoming tangent from the actual
     // interrupted sample. A cut out of this route carries both weights.
     if(blend?.relay&&t<blend.relay.length){
       const {length,strength,ear}=blend.relay
       const u=t/length,s=u*u*(3-2*u)
       for(const key of ['Bear','Bchin']){
         const initial=blend.origin[key],end=Number((key==='Bear')===ear)
         const slope=clamp(blend.speed[key]*length,-3*initial,3*(1-initial))
         const target=initial+(end-initial)*s+slope*u*(1-u)**2
         p[key]+=(target-p[key])*strength
       }
     }
     // A gesture cut close to full reach used to discard almost all
     // motion at once. Brake the remaining velocity over a short arc.
     if(blend?.brake)for(const {key,extra,time}of blend.brake){
       if(t<time)p[key]=clamp(p[key]+extra*t*(1-t/time)**3,0,1)
     }
     // Dissipate a departing spell at its current spin. A normal channel
     // blend would rewind the whole ring as the arms leave the spell.
     if(blend?.origin.halo>0&&t<blend.end){
       const u=clamp(t/.36,0,1),out=(1-u)**2*(1+2*u)
       p.halo=blend.origin.halo*out+targetHalo*(1-out)
       if(out>0)p.orbit=clamp(blend.origin.orbit+.12*blend.speed.orbit*(1-(1-u)**3),0,1)
     }
     if(blend)anticipation.transfer(p,blend,t)
     if(blend)rhythm.transfer(p,blend,t)
     if(live)transition.apply(blend.route,p,live,t,model.limits)
     if(blend)p.stride=footwork.advance(blend.stepTrack,continuous?t:t+held,stride)
     return p
   }
   // Re-integrate hair and fabric against the body path actually shown during
   // a cut. Cache only the short transition; scrubbing remains stateless.
   function integrated(t){
     const p=body(t)
     if(!blend||t>=blend.settle)return p
     const {history,step,settle,followUntil:duration}=blend
     const frame=t*hz,i=Math.floor(frame),u=frame-i
     while(history.length<=i+1){
       const at=history.length/hz
       history.push(step(body(at)))
     }
     const z=clamp((t-duration)/(settle-duration),0,1)
     const mix=z*z*z*(10+z*(-15+6*z))
     for(const key of tracks)p[key]=history[i][key].map((v,j)=>{
       const physical=v+u*(history[i+1][key][j]-v)
       return physical+mix*(p[key][j]-physical)
     })
     return p
   }
   function sample(t=clock()){
     if(continuous){
       const stop=lib.actions[id].hold
       // A short user clip may finish before the outgoing step or arm
       // has settled. Meet its actual end pose before playback can wrap.
       if(blend?.tail&&t>blend.tail.start){
         const {start,length}=blend.tail
         const u=clamp((t-start)/length,0,1),s=u*u*(3-2*u)
         const goal=pose(id,t)
         if(u>=1)return goal
         const p=integrated(t)
         if(p.preparation)p.preparation=p.preparation.map((v,i)=>v+(goal.preparation[i]-v)*s)
         for(const k of channels)p[k]+=(goal[k]-p[k])*s
         for(const k of tracks)p[k]=p[k].map((x,i)=>x+(goal[k][i]-x)*s)
         return p
       }
       if(!held||!stop||t<=stop)return integrated(t)
       if(!trail){
         const first=integrated(stop),prior=integrated(stop-1/hz)
         trail=sustain.follow(hz,tracks,first,prior,secondary,s=>body(stop+s))
       }
       const p=trail(body(t),t-stop)
       // If the controller releases the same clip, rejoin its authored
       // secondary tracks before the next loop. No change during a hold.
       if(age>stop&&t>stop+held+.45){
         const u=clamp((t-stop-held-.45)/(lib.actions[id].duration-stop-.45),0,1)
         const end=pose(id,t-held)
         for(const key of tracks)p[key]=p[key].map((v,j)=>v+u*u*(3-2*u)*(end[key][j]-v))
       }
       return p
     }
     const p=integrated(t)
     if(!held||!sleeveSimulator)return p
     // When listening is held, the pose clock stops before the cloth
     // has settled. Continue the release on the elapsed hold clock.
     const u=clamp(held/.32,0,1)
     return settleSleeves(p,1-u*u*(3-2*u))
   }
   return {
     get id(){return id},get age(){return age},get elapsed(){return elapsed},get held(){return held},
     get duration(){return lib.actions[id].duration},get changing(){return Boolean(blend&&(clock()<Math.max(blend.end,blend.followUntil)||(blend.stepTrack.from&&age+held<blend.stepTrack.span)))},
     snapshot(){
       const now=clock()
       return {raw:sample(),prior:now?sample(Math.max(0,now-1/hz)):blend?.prior||sample(),elapsed}
     },
     seek(t){age=clamp(t,0,this.duration);elapsed=age;held=0;blend=null;trail=null},
     advance(dt,repeat=false,hold=false){
       if(!Number.isFinite(dt)||dt<0)return
       // Do not clamp a lowering arm back to an earlier point in the
       // clip. Start a new transition with the visible pose and tangent.
       if(reentry&&hold&&lib.actions[id].hold&&age>lib.actions[id].hold)this.play(id)
       elapsed+=dt;age+=dt
       if(hold&&lib.actions[id].hold){
         const stop=lib.actions[id].hold
         held+=Math.max(0,age-stop)
         age=Math.min(age,stop)
       }
       if(age>=this.duration){
         if(repeat){age%=this.duration;blend=null;held=0;trail=null}
         else age=this.duration
       }
     },
     play(next,instant=false,releaseVoice=false,snapshot=null){
       // A scrubbed performance can hand off at any frame, including mid-gesture.
       // Copy both samples so releasing a vowel never edits playback history.
       const now=clock()
       const resume=reentry&&!snapshot&&next===id&&!!lib.actions[id].hold&&age>lib.actions[id].hold
       const chained=reentry&&!snapshot&&now===0&&blend
       const h=snapshot?1/hz:reentry&&now>0?Math.min(.001,now):.001
       const origin=snapshot?{...zero(),...snapshot.raw}:sample()
       const prior=snapshot?{...zero(),...snapshot.prior}:sample(Math.max(0,now-h))
       const prev=snapshot?prior:now>0?sample(Math.max(0,now-1/hz)):blend?.prior||origin
       const dt=snapshot?h:now>0?Math.min(now,1/hz):blend?.dt||1/hz
       if(snapshot)elapsed=snapshot.elapsed
       // When the preview overlay is already releasing the visible vowel,
       // the hidden scripted syllable must not emerge underneath it.
       if(releaseVoice){origin.voice=[0,0,0];prev.voice=[0,0,0]}
       id=Object.hasOwn(lib.actions,next)?next:'idle'
       const goal=pose(id,0),offset=zero(),speed=zero()
       for(const k of channels){offset[k]=origin[k]-goal[k];speed[k]=(origin[k]-prior[k])/h}
       // Multiple messages in one frame have no new motion sample.
       // Keep the incoming derivative instead of differentiating at t=0.
       if(chained)Object.assign(speed,chained.incoming)
       const incoming=reentry?{...speed}:null
       const travel=Math.max(Math.abs(offset.upperL)/80,Math.abs(offset.fore)/96,Math.abs(offset.foreL)/106,Math.abs(offset.palmL)/49)
       const fold=clamp(-offset.fore/135,0,1)
       // A short reply may interrupt the reach while it is accelerating.
       // Allow room to brake even though the arm has not travelled far.
       const braking=clamp(-speed.fore/150,0,1)*clamp(-offset.fore/12,0,1)
       // A folded elbow and a raised waving arm travel in opposite
       // directions. Budget the full arc rather than adding both speeds.
       const landingPose=keyed(id,.96),destination=landingPose.fore
       const path=!instant&&!resume&&route?route(id,origin,incoming||{...speed}):null
       const stepTrack=transfers?footwork.handoff(origin.stride,speed.stride,steps.get(id))
         :footwork.release(origin.stride,speed.stride,landingPose.stride)
       const crossing=clamp((-offset.fore*destination-1250)/5800,0,1)
       const remaining=resume?1-(id==='think'?Math.min(origin.Bchin,origin.Bbrace):origin.Bear):0
       const reachBack=Math.max(origin.armDepthR||0,origin.armDepthL||0)
       const originalDuration=resume ? .44+.56*remaining:.30+.44*Math.min(1,travel)+.28*fold*fold*(3-2*fold)+.19*braking*(1-fold)+.42*crossing
       // Return around the hip on interruption, including nested cuts.
       const duration=Math.max(originalDuration,1.86*reachBack,1.18*Math.max(origin.poseArmR||0,origin.poseArmL||0))
       // Constrain incoming tangent at rapid interruptions to avoid overshooting a joint stop.
       for(const k of channels){
         const [lo,hi]=model.limits[k]
         speed[k]=clamp(speed[k],3*(lo-origin[k])/duration,3*(hi-origin[k])/duration)
       }
       const pin=origin[model.contact.channel]
       const free=Math.max(1-pin,clamp((Math.abs(origin.foreL)-7)/15,0,1))
       // Projected depth belongs to the elbow-clearance solver. Use the
       // same clearance when a retimed layer aims for either head anchor.
       const arm=path?.arms.find(a=>a.side==='L')
       const across=arm?(arm.target.Bear-arm.target.Bchin)*origin.upperL:
         id==='think'?-origin.upperL:id==='listen'?origin.upperL:0
       const bridge=clamp((across-44)/32,0,1)
       if(arm)arm.clearance=bridge
       const followUntil=Math.max(duration,path?.end||0)
       if(path?.end)path.end=Math.max(path.end,duration+.12*free,bridge ? .86:0)
       const settle=Math.min(followUntil+.5,Math.max(.985,followUntil+.24))
       const ear=id==='listen'
       const high=model.scarfB?.stance?.handovers&&(ear||id==='think')?origin[ear?'Bchin':'Bear']:0
       const ramp=clamp((high-.30)/.55,0,1)
       const relay=!resume&&high>.30?{ear,strength:ramp*ramp*(3-2*ramp),length:Math.max(1,duration)}:null
       if(path?.end&&relay)path.end=Math.max(path.end,relay.length)
       const brake=[]
       if(model.scarfB?.stance?.handovers){
         for(const key of ['Bear','Bchin','Bshow','Bwave','Boffer','Bbrace','Bchat']){
           const raw=incoming?incoming[key]:(origin[key]-prior[key])/h
           const extra=raw-speed[key]
           const room=extra>0?1-origin[key]:origin[key]
           if(Math.abs(extra)>.01&&room>0){
             brake.push({key,extra,time:Math.min(.25,3.4*room/Math.abs(extra))})
           }
         }
       }
       const clip=lib.actions[id],length=clip.duration
       const unfinished=Math.max(settle,stepTrack.from?stepTrack.span:0)
       const tail=continuous&&clip.extension&&!clip.hold&&length<unfinished?
         {start:length*.32,length:length*.68}:null
       blend=instant?null:{tail,route:path,followUntil,resume,incoming,brake,relay,stepTrack,origin,offset,speed,duration,bridge,crossing,landing:crossing?keyed(id,duration):null,toFace:faceRig.incoming(lib.actions[id])||!!lib.actions[id].faceLayers?.some(w=>faceRig.incoming(lib.actions[w.source])),end:Math.max(duration+.12*free,bridge ? .86:0),free,pin,
         settle,prior:prev,dt,history:[Object.fromEntries(tracks.map(key=>[key,origin[key]]))],
         step:secondary({origin,prev,dt})}
       held=0;age=0;trail=null;reference=null
     },
     sample
   }
 }
 function decorate(raw,t,settings={}){
   const p={...raw}
   if(settings.breath!==false){
     cloth.breathe(p,t,model.limits)
     if(model.scarfB?.stance?.footPlant){
       // Quiet counterbalance on the same clock as breathing. Blend out
       // under a reach or a step, including when the user scrubs.
       const phase=t%16*Math.PI/8
       const quiet=1/(1+(p.weight/4)**2+(p.lean/7)**2+(p.stride*3)**2)
       p.stanceSway=quiet*(.74*Math.sin(2*phase)+.26*Math.sin(phase))
     }
   }
   if(p.armFlow)p.armGain=clamp(settings.armGain??Number(settings.armFollow!==false),0,1)
   p.collision=settings.collision!==false
   if(sleeveSimulator)p.sleeveMotion=settings.sleeveMotion!==false
   p.hairCollision=settings.hairCollision!==false
   if(settings.look)p.look=settings.look
   if(settings.tracking)p.tracking=settings.tracking

   const mix=settings.speechMix??Number(!!settings.speaking)
   if(settings.speaking)p.mouth=lip(t)
   if(mix>0){
     const released=settings.release
     const cycle=released?.voice||speech.sample(lib.speechPattern,t)
     const origin=released?.amount||1
     const weight=clamp(mix/(origin*origin*(3-2*origin)),0,1)
     p.voice=cycle.map((v,i)=>p.voice[i]+(v-p.voice[i])*weight)
   }
   // An explicit audio clock owns the lips, including silent intervals.
   if(settings.articulation){
     p.voice=settings.articulation
     const [a,r]=p.voice
     p.mouth=a<.05?0:r>.5?3:a>.65?2:1
   }
   prosody.apply(p,settings.delivery,model.limits,settings.deliveryGain)
   p.speechMix=settings.articulation?0:mix
   portrait.decorate(p,t,settings)
   return p
 }
 // The hand pose overlay has its own clock. Changing it never restarts an action.
 function hands(){
   let id='auto',from=null,age=0,duration=0,release=0,settle=0,shape=.28
   const pin=model.contact.channel,speed={}
   const ease=t=>t*t*(3-2*t)
   function sample(p,time=age){
     if(!from&&id==='auto')return p
     const u=clamp((time-release)/shape,0,1)
     const q={...p}
     if(model.scarfB)q.bManual=from?((from.bManual||0)*(1-ease(u))+(id==='auto'?0:ease(u))):1
     // Contact and finger curl have different clocks. Free a resting hand
     // before making a fist. Reconnect once the returning fingers are open.
     if(!from)q[pin]=0
     else if(time<=0)q[pin]=from[pin]
     else if(release&&time<release)q[pin]=from[pin]*(1-ease(time/release))
     else if(id==='auto'){
       const t=ease(clamp((time-shape)/settle,0,1))
       q[pin]=from[pin]+(p[pin]-from[pin])*t
     }else q[pin]=0
     lib.handChannels.forEach((k,i)=>{
       const target=id==='auto'?p[k]:lib.handPoses[id].values[i]
       const tangent=from?speed[k]*shape*u*(1-u)**2:0
       q[k]=from?clamp(from[k]+ease(u)*(target-from[k])+tangent,...model.limits[k]):target
     })
     return q
   }
   return {sample,get id(){return id},get moving(){return !!from},
     set(key,p,instant=false){
       if(key!=='auto'&&!Object.hasOwn(lib.handPoses,key))throw Error('未知手型 '+key)
       if(!instant&&key===id)return
       const current=sample(p),h=.001,prior=sample(p,Math.max(0,age-h))
       const dist=k=>{
         const target=key==='auto'?p[k]:lib.handPoses[key].values[lib.handChannels.indexOf(k)]
         return Math.abs(current[k]-target)
       }
       const turn=Math.max(dist('palmTurn'),dist('palmTurnL'))
       const curl=Math.max(...lib.handChannels.filter(k=>k.includes('Bend')).map(dist))
       shape=.27+Math.max(.31*clamp((turn-25)/135,0,1),.23*curl)
       release=key!=='auto' ? .18*current[pin] : 0
       settle=key==='auto' ? .18 : 0
       duration=release+shape+settle
       for(const k of lib.handChannels){
         const [lo,hi]=model.limits[k]
         speed[k]=release?0:clamp((current[k]-prior[k])/h,3*(lo-current[k])/shape,3*(hi-current[k])/shape)
       }
       from=instant?null:current
       age=0;id=key
     },
     advance(dt){if(from&&Number.isFinite(dt)&&dt>=0){age+=dt;if(age>=duration)from=null}}
   }
 }
 return {pose,player,decorate,hands,lip,expressions:portrait.override,
   expressionLabel:(id,t)=>{
     const source=layers.faceAt(lib,Object.hasOwn(lib.actions,id)?id:'idle',t)
     return source.action.expression?.title||portrait.expressionLabel(source.action,source.t)
   }}
}
const translate=(x,y)=>[1,0,0,1,x,y]
function mul(a,b){
 const [A,B,C,D,E,F]=a,[x,y,z,w,u,v]=b
 return [A*x+C*y,B*x+D*y,A*z+C*w,B*z+D*w,A*u+C*v+E,B*u+D*v+F]
}
function about(parent,[x,y],deg){
 const a=deg*rad,c=Math.cos(a),s=Math.sin(a)
 return mul(parent,[c,s,-s,c,x-c*x+s*y,y-s*x-c*y])
}
const xy=([a,b,c,d,e,f],[x,y])=>[a*x+c*y+e,b*x+d*y+f]
function trunkMatrix(model,p,{weight,lean,drop}){
 const [hx,hy]=model.joints.hip,len=hy-model.joints.neck[1]
 const angle=Math.atan2(lean,len-p.bow),length=Math.hypot(lean,len-p.bow)/len
 const c=Math.cos(angle),s=Math.sin(angle)
 return mul(mul(translate(hx+weight,hy+drop),[c,s,-s*length,c*length,0,0]),translate(-hx,-hy))
}
// The pressure predictor only needs the moving sleeve, legs and coat. The
// final pass also solves the opposite hand's contact with the bow.
function skeleton(model,raw,predict=false){
 let p=sight.apply(model,spatial.prepare(model,raw))
 const j=model.joints,[nx,ny]=j.neck
 const load=posture.balance(model,p),original=trunkMatrix(model,p,load)
 const link=p.spineFlow&&model.scarfB?.stance?.footPlant?
   spine.project(model,p,load,original,translate,mul,about,xy):null
 const pelvis=link?.pelvis||about(translate(load.weight,load.drop),j.hip,load.roll)
 const torso=link?.torso||original
 const neck=xy(torso,j.neck)
 const head=about(translate(neck[0]-nx,neck[1]-ny),j.neck,p.tilt)
 // The near shoulder opens towards the viewer while the opposite one recedes.
 function shoulder(sign,angle){
   const rise=sign*angle*1.32
   const mat=about(mul(torso,translate(0,rise)),j.collar,angle)
   const size=1+sign*p.turn*.004
   const [x,y]=j.collar
   return mul(mat,[size,0,0,size,x*(1-size),y*(1-size)])
 }
 const collarR=shoulder(-1,p.clavR),collarL=shoulder(1,p.clavL)
 const legs=link?{...load,weight:load.weight+link.state.dx,roll:load.roll+link.state.roll}:load
 const stance=posture.stance(model,p,original,translate,mul,about,legs)
 if(link){
   stance.waist=mul(link.lower,stance.waist)
   stance.spine=link.state
 }
 Object.assign(stance,footwork.solve(model,p,stance,translate,mul,about,pelvis))
 // Release the legacy collar pin as the new pose takes ownership.
 // Otherwise an approaching finger can reattach during a crossfade.
 if(p.poseArmL>0)p={...p,pinL:p.pinL*(1-p.poseArmL)**2}
 const grip=predict?null:motion.contact(model,p,{...stance,torso,pelvis,collarR,collarL,skirt:about(pelvis,j.hip,p.hem)})
 if(grip)p=grip.pose
 function project(matrix){
   const d=p.reachDepthL
   if(!d)return matrix
   const [x,y]=j.shoulderL
   return mul(matrix,[1-d,0,0,1-d,x*d,y*d])
 }
 function arm(side,collar,suffix){
   const elbow=j['elbow'+side],wrist=j['wrist'+side]
   const shoulder=j['shoulder'+side],flat=about(collar,shoulder,p['upper'+suffix])
   const upper=side==='L'?project(flat):flat
   const turn=p['fore'+suffix]
   // Keep the forearm and wrist at their own projected lengths.
   const offset=side==='L'&&p.reachDepthL?xy(upper,elbow).map((x,i)=>x-xy(flat,elbow)[i]):null
   const fore=about(offset?mul(translate(...offset),flat):flat,elbow,turn)
   const {delta}=motion.arms(model)[side].projection(turn*rad)
   const cuff=mul(fore,translate(...delta))
   const hand=about(cuff,wrist,p['palm'+suffix])
   return {upper,fore,cuff,hand,delta}
 }
 const {upper,fore,cuff,hand,delta}=arm('R',collarR,'')
 const {upper:upperL,fore:foreL,cuff:cuffL,hand:handL,delta:deltaL}=arm('L',collarL,'L')
 // The sleeve opening is offset in the source painting. Center only the
 // fabric at the cuff. The skeleton and fingertip paths remain untouched.
 const {axis,offset}=model.hand.wristR
 const rimR=mul(cuff,translate(offset*Math.cos(axis*rad),offset*Math.sin(axis*rad)))
 // Artwork corrections are in the arm's own frame. Bone lengths, wrist
 // attachment, and the resting sleeve stay identical to the source rig.
 const u=clamp((p.fore-22)/57,0,1),bend=u*u*(3-2*u)
 const dx=j.elbowR[0]-j.shoulderR[0],dy=j.elbowR[1]-j.shoulderR[1],armLength=Math.hypot(dx,dy)
 function fold(along,across){
   return mul(upper,translate((dx*along-dy*across)*bend/armLength,(dy*along+dx*across)*bend/armLength))
 }
 const elbowOuterR=fold(-2.6,6.4),elbowInnerR=fold(-2.8,-2.7)
 const elbowTipR=fold(-6,0),shoulderCapR=fold(-1.2,1.3)
 const q={pose:p,grip,rimR,elbowOuterR,elbowInnerR,elbowTipR,shoulderCapR,root:translate(0,0),torso,pelvis,head,collarR,collarL,upper,fore,cuff,hand,upperL,foreL,cuffL,handL,delta,deltaL,
  ...stance,
  strandR:about(head,j.strandR,p.hair),strandL:about(head,j.strandL,p.hair*.87),
  backRibbon:about(torso,j.backRibbon,p.scarf*.94),frontRibbon:about(torso,j.frontRibbon,p.scarf*.76),
  skirt:about(pelvis,j.hip,p.hem),
  points:[xy(head,[243,101]),neck,xy(collarR,j.shoulderR),xy(upper,j.elbowR),xy(cuff,j.wristR),xy(hand,j.palmR)],
  left:[xy(collarL,j.shoulderL),xy(upperL,j.elbowL),xy(cuffL,j.wristL),xy(handL,j.palmL)]}
 // The shoulder stays tucked beneath the cape as the elbow opens.
 const open=clamp(-p.upperL/29,0,1),lift=open*open*(3-2*open)
 // At large reaches the sleeve has to turn with the humerus. Limit
 // shear across the short strip under the cape, preserving ordinary poses.
 const extension=Math.max(0,Math.abs(p.upperL)-36)
 const tuck=lift*(1-(p.reachDepthL||0))
 const drag=(1-(p.reachDepthL||0))*Math.sign(p.upperL)*.47*(Math.min(36,Math.abs(p.upperL))+9*Math.tanh(extension/9))
 q.shoulderCapL=mul(project(about(collarL,j.shoulderL,p.upperL-drag)),translate(-6*tuck,2*tuck))
 q.sleeveBendL=mul(upperL,translate(-9*tuck,4*tuck))
 q.sleeveEdgeL=upperL
 // The painted sleeve starts under the cape, partway down the arm. For
 // high reaches span that hidden seam to the actual elbow with a separate
 // fabric bone. The joint and the cuff stay on the arm's original chain.
 const reach=clamp(p.upperL>0?(p.upperL-9)/34:(-p.upperL-32)/33,0,1)
 if(reach){
   const a=reach*reach*(3-2*reach),[ex,ey]=xy(project(about(translate(0,0),j.shoulderL,p.upperL)),j.elbowL)
   const [ax,ay]=p.upperL>0?[314,238-17*(p.reachDepthL||0)]:[317,223]
   const dx=(ex-ax)/29,dy=(ey-ay)/29,scale=.98/Math.hypot(dx,dy)
   const acrossX=dy*scale,acrossY=-dx*scale
   const alongX=dx-2*acrossX/29,alongY=dy-2*acrossY/29
   const seam=mul(collarL,[acrossX,acrossY,alongX,alongY,
     ax-318*acrossX-236*alongX,ay-318*acrossY-236*alongY])
   for(const bone of ['sleeveEdgeL','shoulderCapL','sleeveBendL'])
     q[bone]=q[bone].map((v,i)=>v+(seam[i]-v)*a)
 }
 // In the abbreviated projection the seam slides behind the cape.
 // Taper the compensation to zero at the elbow to keep the cuff aligned.
 if(p.reachDepthL){
   const spread=clamp((p.upperL+38)/36,0,1)
   const skew=p.reachDepthL*12/29*spread*spread*(3-2*spread)
   for(const name of ['sleeveEdgeL','shoulderCapL','sleeveBendL']){
     const m=q[name].slice()
     for(let i=0;i<2;i++){
       m[2+i]-=collarL[i]*skew
       m[4+i]+=collarL[i]*skew*j.elbowL[1]
     }
     q[name]=m
   }
 }
 q.capeLiftL=about(mul(collarL,translate(-4.2*lift,-4.8*lift)),[298,220],-5*lift)
 cloth.solve(q,p,about,model.scarfB?.stance)
 q.tuckTorso=torso;q.tuckPelvis=pelvis
 return q
}
function solve(model,raw){
 const q=skeleton(model,raw),{pose:p,grip,hand,handL}=q
 q.clothContact=collision.solve(model,q)
 q.rightHand=handModel.solve(model.hand,p,'R')
 q.leftHand=grip.digits
 q.points[5]=handModel.world(model,hand,q.rightHand.rotate([0,17,0]))
 q.left[3]=handModel.world(model,handL,q.leftHand.rotate([0,17,0]),'L')
 const index=q.leftHand.joints.find(j=>j.name==='index')
 const finger=v=>handModel.world(model,handL,v,'L')
 q.gaze=gaze.solve(q,finger(index.world.at(-1)),finger(index.world[0]))
 portrait.solve(q,p,translate,mul,about)
 if(!model.scarfB?.stance?.hairSurface)q.hairContact=hairContact.solve(model,q)
 return q
}
function draw(g,model,images,p){
 const q=solve(model,p)
 if(p.wind&&p.flyaways!==false)lockRig.draw(g,looseHair(q),p.wind)
 if(p.wind)({model,images}=skin.bundle(model,images))
 if(skin.gpu(g,model,images,p,q)){
   q.renderer='WebGL2';handModel.draw(g,model,p,q,images.handPaint);return q
 }
 q.renderer='CPU'
 for(const [name,link] of model.layersOrder){
   if(!skin.visible(name,p))continue
   if(skin.has(name)){skin.draw(g,model,name==='mouth1'?skin.mouthFrame(images,p):images[name],name,q);continue}
   g.save();g.transform(...q[link]);g.drawImage(images[name],...model.layers[name].box);g.restore()
 }
 handModel.draw(g,model,p,q,images.handPaint)
 return q
}
const hairAnchors=lockRig.attach(skin,portrait.bunches.parts)
function looseHair(q){return lockRig.geometry(q,hairAnchors)}
const api={shadows:footwork.shadows,looseHair,handModel,motion,create,solve,draw,xy,validate}
if(typeof module==='object')module.exports=api
else global.Qigong=api
})(globalThis)
