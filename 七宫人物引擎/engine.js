// Pure local-pose solver shared by the desktop player and offline renderer.
;(function(global){
'use strict'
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
     if(c.keys[0][0]!==0||[c.keys[0],c.keys.at(-1)].some(f=>f.slice(1).some(v=>v!==0)))throw Error('动作须从基准姿势起止 '+id)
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
 function pose(id,t){
   const a=lib.actions[id]||lib.actions.idle,p=zero()
   p.eyes=false;p.mouth=0
   function face(layer,age){
      if(layer.blinks?.some(([x,y])=>age>=x&&age<y))p.eyes=true
      const line=layer.speech?.find(([x,y])=>age>=x&&age<y)
      if(line)p.mouth=[1,2,2,1,0,1,3,1,1,0,1,2,2,1,0][Math.floor((age-line[0])*26)%15]
   }
   for(const [start,key] of a.parts){
     const c=lib.curves[key],age=t-start
     if(age<0||age>c.keys.at(-1)[0])continue
     c.tracks.forEach((k,n)=>p[k]=interpolate(c.keys,age,n+1))
     face(c,age)
   }
   face(a,t)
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
   if(settings.speaking)p.mouth=[1,2,2,1,0,1,3,1,0,1,2,1,0][Math.floor(t*22)%13]
   return p
 }
 // The hand pose overlay has its own clock. Changing it never restarts an action.
 function hands(){
   let id='auto',from=null,age=0
   const duration=.26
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
       age=0;id=key
     },
     advance(dt){if(from&&Number.isFinite(dt)&&dt>=0){age+=dt;if(age>=duration)from=null}}
   }
 }
 return {pose,player,decorate,hands}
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
 const torso=mul(mul(translate(hx,hy),[c,s,-s*length,c*length,0,0]),translate(-hx,-hy))
 const neck=xy(torso,j.neck)
 const head=about(translate(neck[0]-nx,neck[1]-ny),j.neck,p.tilt)
 const collarR=about(torso,j.collar,p.clavR??0),collarL=about(torso,j.collar,p.clavL??0)
 const upper=about(collarR,j.shoulderR,p.upper),fore=about(upper,j.elbowR,p.fore),hand=about(fore,j.wristR,p.palm)
 // The bent forearm is foreshortened in the reference. Restore length around
 // the elbow as it turns out, leaving the shoulder and the wrist joint welded.
 const reach=1+.115*clamp((p.foreL??0)/130,0,1)
 const [ex,ey]=j.elbowL
 const upperL=about(collarL,j.shoulderL,p.upperL??0)
 const foreL=mul(about(upperL,j.elbowL,p.foreL??0),[reach,0,0,reach,ex*(1-reach),ey*(1-reach)])
 const handL=about(foreL,j.wristL,p.palmL??0)
 const q={root:translate(0,0),torso,head,collarR,collarL,upper,fore,hand,upperL,foreL,handL,
  points:[xy(head,[243,101]),neck,xy(collarR,j.shoulderR),xy(upper,j.elbowR),xy(fore,j.wristR),xy(hand,j.palmR)],
  left:[xy(collarL,j.shoulderL),xy(upperL,j.elbowL),xy(foreL,j.wristL),xy(handL,j.palmL)]}
 // One rigid link per finger or group. Use local foreshortening for a curled pose.
 for(const [name,parent,pivot,drive,angle,depth] of model.digits){
   const value=p[drive]??0, [x,y]=pivot
   const s=1+depth*Math.min(0,value)
   const rot=about(q[parent],pivot,angle*(value<0?value*.45:value))
   const squash=name.endsWith('L')?[s,0,0,1,x*(1-s),0]:[1,0,0,s,0,y*(1-s)]
   q['digit_'+name]=mul(rot,squash)
 }
 return q
}
function draw(g,model,images,p){
 const q=solve(model,p)
 for(const [name,link] of model.layersOrder){
   if(name==='blink'&&!p.eyes||name.startsWith('mouth')&&name!=='mouth'+p.mouth)continue
   g.save();g.transform(...q[link]);g.drawImage(images[name],...model.layers[name].box);g.restore()
 }
 return q
}
const api={create,solve,draw,xy,validate}
if(typeof module==='object')module.exports=api
else global.Qigong=api
})(globalThis)
