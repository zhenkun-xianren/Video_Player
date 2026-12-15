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
 if(lib.rig!==model.id||lib.schema!==1)throw Error('骨架或动作版本不匹配')
 for(const a of Object.values(lib.actions)){
   const spans={}
   for(const [start,id] of a.parts){
     const c=lib.curves[id]
     if(!c||!Number.isFinite(start)||start<0||c.keys.length<2||start+c.keys.at(-1)[0]>a.duration)throw Error('动作长度无效 '+id)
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
       const duration=.29+.41*Math.min(1,Math.abs(offset.fore)/96)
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
 return {pose,player,decorate}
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
 const upper=about(torso,j.shoulderR,p.upper),fore=about(upper,j.elbowR,p.fore),hand=about(fore,j.wristR,p.palm)
 return {root:translate(0,0),torso,head,upper,fore,hand,
  points:[xy(head,[243,101]),neck,xy(torso,j.shoulderR),xy(upper,j.elbowR),xy(fore,j.wristR),xy(hand,j.palmR)]}
}
function draw(g,model,images,p){
 const q=solve(model,p)
 function paint(name,m){
   g.save();g.transform(...m);g.drawImage(images[name],...model.layers[name].box);g.restore()
 }
 paint('legs',q.root)
 paint('head',q.head)
 if(p.eyes)paint('blink',q.head)
 if(p.mouth)paint('mouth'+p.mouth,q.head)
 paint('coat',q.torso)
 paint('upperR',q.upper)
 paint('capeR',q.torso)
 paint('foreR',q.fore)
 paint('handR',q.hand)
 return q
}
const api={create,solve,draw,xy,validate}
if(typeof module==='object')module.exports=api
else global.Qigong=api
})(globalThis)
