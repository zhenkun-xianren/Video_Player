// Curve-local timing. The authored clock still owns contact beats,
// speech, blinks, footsteps and the length of a combined clip.
;(function(global){
'use strict'
const profiles={
 // ease into/out of rest, forward bias, joint lead, load settling time
 natural:[.25,.105,.058,.165],
 soft:[.43,.018,.083,.215],
 brisk:[.12,.18,.039,.115]
}
const smooth=x=>x<=0?0:x>=1?1:x*x*(3-2*x)
const valid=id=>id==='original'||Object.hasOwn(profiles,id)
const fixed=new Set(['stride','heelL','heelR','pinL','reachDepthL','hair','scarf','hem'])
function sample(p,name,keys,col,time,id,interpolate){
 const profile=profiles[id]
 if(!profile||fixed.has(name))return interpolate(keys,time,col)
 const [ease,advance,lead,settle]=profile
 const duration=keys.at(-1)[0]
 // Leave the slope at every through-key unchanged. Only a key where
 // the Hermite tangent is zero can be given a gentler start or stop.
 function value(t){
   if(t<=0)return keys[0][col]
   if(t>=duration)return keys.at(-1)[col]
   let j=1
   while(keys[j][0]<t)j++
   const l=keys[j-1],r=keys[j],delta=r[col]-l[col]
   if(!delta)return l[col]
   const d=r[0]-l[0],u=(t-l[0])/d,v=1-u
   const start=j===1||(l[col]-keys[j-2][col])*delta<=0
   const end=j===keys.length-1||(keys[j+1][col]-r[col])*delta<=0
   const strength=smooth(d/.76)
   const out=Math.abs(l[col])>Math.abs(r[col])
   const bias=advance*(out ? .33 : 1)
   const dt=d*strength*u*v*(ease*((end?u:0)-(start?v:0))+4*bias*u*v)
   return interpolate(keys,t+dt,col)
 }
 const x=value(time)
 if(name==='orient'||name==='incline'||name.startsWith('kitContact')){
   // Look ahead only within the current key interval. The wrist stays
   // behind the forearm, but reaches exactly the same lock on time.
   let j=1
   while(j<keys.length-1&&keys[j][0]<time)j++
   const a=keys[j-1][0],b=keys[j][0],u=(time-a)/(b-a)
   const shift=Math.min(lead,(b-a)*.115)*16*u*u*(1-u)*(1-u)
   // A short, causal load follower. It keeps moving into the hold
   // while IK holds the fingertip. Taper back before the clip ends.
   // A contact can be released early and rest at zero before the
   // clip ends. Stop the load with the hand on that earlier beat.
   const released=name.startsWith('kitContact')&&keys[j][col]===0&&b<duration
   const end=released?b:duration
   const load=(.6*value(time-settle*.5)+.4*value(time-settle)-x)
     *smooth((end-time)/settle)*smooth(duration/.85)
   ;(p.flow??={})[name]=[value(time+shift)-x,value(time-shift)-x,load]
 }
 return x
}
// Carry residual joint offsets and their velocity across an interruption.
// No mutable frame history: seeking and offline playback agree.
function transfer(p,blend,t){
 const d=Math.min(.22,blend.duration)
 if(t>=d||(!p.flow&&!blend.origin.flow))return
 const u=t/d,s=smooth(u),out={},prior=blend.prior.flow
 const from=blend.origin.flow||{},to=p.flow||{}
 for(const name of new Set([...Object.keys(from),...Object.keys(to)])){
   out[name]=[0,1,2].map(i=>{
     const a=from[name]?.[i]||0,b=to[name]?.[i]||0
     const dv=(a-(prior?.[name]?.[i]||0))/blend.dt
     return a+(b-a)*s+Math.max(-1.5,Math.min(1.5,dv))*t*(1-u)**2
   })
 }
 p.flow=out
}
const api={valid,sample,transfer}
if(typeof module==='object')module.exports=api
else global.QigongRhythm=api
})(globalThis)
