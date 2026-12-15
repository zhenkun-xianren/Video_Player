// Pure local-pose solver shared by the desktop player and offline renderer.
;(function(global){
'use strict'
const skin=typeof module==='object'?require('./skin.js'):global.QigongSkin
const handModel=typeof module==='object'?require('./hand.js'):global.QigongHand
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
 if(new Set(lib.channels).size!==lib.channels.length||lib.channels.length!==Object.keys(model.limits).length||lib.channels.some(k=>!Object.hasOwn(model.limits,k)))throw Error('关节通道不匹配')
 if(lib.rig!==model.id||lib.schema!==1)throw Error('骨架或动作版本不匹配')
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
     if(!c||!Number.isFinite(start)||start<0||c.keys.length<2||start+c.keys.at(-1)[0]>a.duration)throw Error('动作长度无效 '+id)
     if(c.keys[0][0]!==0||[c.keys[0],c.keys.at(-1)].some(f=>f.slice(1).some((v,i)=>v!==(lib.neutral[c.tracks[i]]??0))))throw Error('动作须从基准姿势起止 '+id)
     for(const [k,name] of c.tracks.entries()){
       const range=model.limits[name]
       if(!range||!lib.channels.includes(name))throw Error('未知关节 '+name)
       let prev=-1
       for(const f of c.keys){
         if(f.length!==c.tracks.length+1||!f.every(Number.isFinite)||f[0]<=prev||f[k+1]<range[0]||f[k+1]>range[1])throw Error('关键帧或角度超出范围 '+id)
         prev=f[0]
       }
       const end=start+c.keys.at(-1)[0]
       if((spans[name]||[]).some(([x,y])=>start<y&&end>x))throw Error('同一关节存在两个控制源 '+name)
       ;(spans[name]??=[]).push([start,end])
     }
   }
 }
}
function create(model,lib){
 validate(model,lib)
 const channels=lib.channels
 const zero=()=>Object.fromEntries(channels.map(k=>[k,0]))
 // Variable holds keep vowels legible and reserve a real rest at phrase boundaries.
 function lip(t,end=Infinity){
   const seq=lib.speechPattern,phase=t%seq.at(-1)[0]
   const shape=seq.findLast(([at])=>at<=phase)[1]
   // Avoid a last isolated frame just before a closed-mouth pause.
   if(end-t<.076)return 0
   return shape
 }
 function keyed(id,t){
   const a=lib.actions[id]||lib.actions.idle,p={...zero(),...lib.neutral}
   p.eyes=false;p.mouth=0
   function face(layer,age){
      if(layer.blinks?.some(([x,y])=>age>=x&&age<y))p.eyes=true
      const line=layer.speech?.find(([x,y])=>age>=x&&age<y)
      if(line)p.mouth=lip(age-line[0],line[1]-line[0])
   }
   for(const [start,key] of a.parts){
     const c=lib.curves[key],age=t-start
     if(age<0||age>c.keys.at(-1)[0])continue
     const d=c.keys.at(-1)[0]
     c.tracks.forEach((k,n)=>{
       // Keep the endpoints exact. Elbows, wrists and fingers settle in sequence.
       const lag=lib.delays[k]||0
       const u=age/d,local=age-lag*4*u*(1-u)
       p[k]=interpolate(c.keys,local,n+1)
     })
     face(c,age)
   }
   face(a,t)
   return p
 }
 // Fixed-step damped secondary bones. Precompute per clip for deterministic seeking,
 // slow motion, animation export, and no state left behind after a cut.
 const inertia=new Map(),hz=120
 function follow(id){
   const values=[],d=lib.actions[id].duration
   const modes=[[15,.61],[11,.66],[18,.74]]
   const x=[0,0,0],v=[0,0,0]
   for(let i=0;i<=Math.ceil(hz*d);i++){
     const t=i/hz,p=keyed(id,t)
     const drive=[p.tilt*.9+(p.lean+p.weight)*.38,p.turn*.52+p.lean*.35+p.weight*.21,p.roll*.94+p.weight*.25]
     const end=clamp((d-t)/.24,0,1)
     values.push(modes.map(([w,z],j)=>{
       v[j]+=((drive[j]-x[j])*w*w-2*z*w*v[j])/hz
       x[j]+=v[j]/hz
       return (x[j]-drive[j])*end*end*(3-2*end)
     }))
   }
   inertia.set(id,values)
   return values
 }
 function pose(id,t){
   if(!Object.hasOwn(lib.actions,id))id='idle'
   const p=keyed(id,t),rows=inertia.get(id)||follow(id)
   const a=clamp(t*hz,0,rows.length-1),i=Math.floor(a),u=a-i
   const left=rows[i],right=rows[i+1]||left
   for(const [j,k] of ['hair','scarf','hem'].entries())p[k]=clamp((1-u)*left[j]+u*right[j],...model.limits[k])
   return p
 }
 // Transitions carry joint displacement and velocity forward, never two pictures.
 function player(initial='idle'){
   let id=initial,age=0,elapsed=0,blend=null
   function sample(t=age){
     const p=pose(id,t)
     if(blend&&t<blend.duration){
       const d=blend.duration,u=clamp(t/d,0,1),left=(1-u)**2
       for(const k of channels)p[k]=clamp(p[k]+left*((1+2*u)*blend.offset[k]+u*d*blend.speed[k]),...model.limits[k])
     }
     return p
   }
   return {
     get id(){return id},get age(){return age},get elapsed(){return elapsed},
     get duration(){return lib.actions[id].duration},get changing(){return Boolean(blend&&age<blend.duration)},
     seek(t){age=clamp(t,0,this.duration);elapsed=age;blend=null},
     advance(dt,repeat=false){
       if(!Number.isFinite(dt)||dt<0)return
       elapsed+=dt;age+=dt
       if(age>=this.duration){
         if(repeat){age%=this.duration;blend=null}
         else age=this.duration
       }
     },
     play(next,instant=false){
       const origin=sample(),h=.001,prior=sample(Math.max(0,age-h))
       id=Object.hasOwn(lib.actions,next)?next:'idle'
       const goal=pose(id,0),offset=zero(),speed=zero()
       for(const k of channels){offset[k]=origin[k]-goal[k];speed[k]=(origin[k]-prior[k])/h}
       const travel=Math.max(Math.abs(offset.fore)/96,Math.abs(offset.foreL)/106,Math.abs(offset.palmL)/49)
       const duration=.30+.44*Math.min(1,travel)
       // Constrain incoming tangent at rapid interruptions to avoid overshooting a joint stop.
       for(const k of channels){
         const [lo,hi]=model.limits[k]
         speed[k]=clamp(speed[k],3*(lo-origin[k])/duration,3*(hi-origin[k])/duration)
       }
       blend=instant?null:{offset,speed,duration}
       age=0
     },
     sample
   }
 }
 function decorate(raw,t,settings={}){
   const p={...raw}
   const breath=settings.breath===false?0:Math.sin(2*Math.PI*t/4)
   p.bow=clamp(p.bow+breath*1.48,...model.limits.bow)
   const auto=t%5.6
   p.eyes=!!(p.eyes||settings.blink!==false&&((auto>1.39&&auto<1.51)||(auto>4.45&&auto<4.57)))
   if(settings.speaking)p.mouth=lip(t)
   return p
 }
 // The hand pose overlay has its own clock. Changing it never restarts an action.
 function hands(){
   let id='auto',from=null,age=0,duration=.26
   function sample(p){
     if(!from&&id==='auto')return p
     const u=clamp(age/duration,0,1),mix=u*u*(3-2*u)
     const q={...p}
     lib.handChannels.forEach((k,i)=>{
       const target=id==='auto'?p[k]:lib.handPoses[id].values[i]
       q[k]=from?from[k]+mix*(target-from[k]):target
     })
     return q
   }
   return {sample,get id(){return id},get moving(){return !!from},
     set(key,p,instant=false){
       if(key!=='auto'&&!Object.hasOwn(lib.handPoses,key))throw Error('未知手型 '+key)
       from=instant?null:sample(p)
       // A palm-to-back roll needs more time than a small change of grip.
       const turns=['palmTurn','palmTurnL'].map(k=>{
         const target=key==='auto'?p[k]:lib.handPoses[key].values[lib.handChannels.indexOf(k)]
         return Math.abs((from||p)[k]-target)
       })
       duration=.26+.34*clamp((Math.max(...turns)-28)/132,0,1)
       age=0;id=key
     },
     advance(dt){if(from&&Number.isFinite(dt)&&dt>=0){age+=dt;if(age>=duration)from=null}}
   }
 }
 return {pose,player,decorate,hands,lip}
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
function solve(model,p){
 const j=model.joints,[hx,hy]=j.hip,[nx,ny]=j.neck
 const len=hy-ny,angle=Math.atan2(p.lean,len-p.bow),length=Math.hypot(p.lean,len-p.bow)/len
 const c=Math.cos(angle),s=Math.sin(angle)
 const base=translate(p.weight,p.drop)
 const pelvis=about(base,j.hip,p.roll)
 const torso=mul(mul(translate(hx+p.weight,hy+p.drop),[c,s,-s*length,c*length,0,0]),translate(-hx,-hy))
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
 // Same physical length on both sides. Only the projected distance changes.
 // A separate cuff transform carries the wrist without scaling the fingers.
 function arm(side,collar,suffix){
   const elbow=j['elbow'+side],wrist=j['wrist'+side]
   const upper=about(collar,j['shoulder'+side],p['upper'+suffix])
   const turn=p['fore'+suffix],fore=about(upper,elbow,turn)
   const [a,b]=model.arms['depth'+side]
   const t=clamp(turn/(side==='R'?65:82),0,1)
   const depth=a+(b-a)*t*t*(3-2*t)
   const dx=wrist[0]-elbow[0],dy=wrist[1]-elbow[1]
   const scale=model.arms.length*Math.cos(depth*rad)/Math.hypot(dx,dy)
   const delta=[dx*(scale-1),dy*(scale-1)]
   const cuff=mul(fore,translate(...delta))
   const hand=about(cuff,wrist,p['palm'+suffix])
   return {upper,fore,cuff,hand,delta}
 }
 const {upper,fore,cuff,hand,delta}=arm('R',collarR,'')
 const {upper:upperL,fore:foreL,cuff:cuffL,hand:handL,delta:deltaL}=arm('L',collarL,'L')
 const q={root:translate(0,0),torso,pelvis,head,collarR,collarL,upper,fore,cuff,hand,upperL,foreL,cuffL,handL,delta,deltaL,
  knees:translate(p.weight*.59-.28*p.drop,p.drop*.61),
  strandR:about(head,j.strandR,p.hair),strandL:about(head,j.strandL,p.hair*.87),
  backRibbon:about(torso,j.backRibbon,p.scarf*.94),frontRibbon:about(torso,j.frontRibbon,p.scarf*.76),
  skirt:about(pelvis,j.hip,p.hem),
  points:[xy(head,[243,101]),neck,xy(collarR,j.shoulderR),xy(upper,j.elbowR),xy(cuff,j.wristR),xy(hand,j.palmR)],
  left:[xy(collarL,j.shoulderL),xy(upperL,j.elbowL),xy(cuffL,j.wristL),xy(handL,j.palmL)]}
 q.rightHand=handModel.solve(model.hand,p,'R')
 q.leftHand=handModel.solve(model.hand,p,'L')
 q.points[5]=handModel.world(model,hand,q.rightHand.rotate([0,17,0]))
 q.left[3]=handModel.world(model,handL,q.leftHand.rotate([0,17,0]),'L')
 return q
}
function draw(g,model,images,p){
 const q=solve(model,p)
 if(skin.gpu(g,model,images,p,q)){
   q.renderer='WebGL2';handModel.draw(g,model,p,q,images.handPaint);return q
 }
 q.renderer='CPU'
 for(const [name,link] of model.layersOrder){
   if(name==='blink'&&!p.eyes||name.startsWith('mouth')&&name!=='mouth'+p.mouth)continue
   if(skin.has(name)){skin.draw(g,model,images[name],name,q);continue}
   g.save();g.transform(...q[link]);g.drawImage(images[name],...model.layers[name].box);g.restore()
 }
 handModel.draw(g,model,p,q,images.handPaint)
 return q
}
const api={handModel,create,solve,draw,xy,validate}
if(typeof module==='object')module.exports=api
else global.Qigong=api
})(globalThis)
