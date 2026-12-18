// Phrase motion is driven by the same samples as the lips. No wall clock,
// random gestures or changes to the action library.
;(function(global){
'use strict'
const portrait=typeof module==='object'?require('./portrait.js'):global.QigongPortrait
const cloth=typeof module==='object'?require('./cloth.js'):global.QigongCloth
const clamp=(x,a=0,b=1)=>Math.min(b,Math.max(a,x))
const smooth=x=>{x=clamp(x);return x*x*x*(10+x*(-15+6*x))}
const hz=120
const median=values=>values.sort((a,b)=>a-b)[Math.floor(values.length/2)]
const vowels=new Set(['a','i','e','o','ɯ','u'])
const endings=new Set(['$','.','!','?','。','！','？','_'])
// Normalized autocorrelation near a vowel nucleus. Only use a periodic
// peak as a relative pitch cue. Frication and silence get no pitch vote.
function pitch(pcm,rate,t){
 const stride=Math.max(1,Math.round(rate/8000)),sr=rate/stride
 const count=Math.round(sr*.041),offset=Math.round(t*rate)-Math.floor(count/2)*stride
 if(offset<0||offset+count*stride>pcm.length)return 0
 const x=new Float32Array(count)
 let dc=0
 for(let i=0;i<count;i++){
   let sum=0
   for(let j=0;j<stride;j++)sum+=pcm[offset+i*stride+j]
   x[i]=sum/stride;dc+=x[i]/count
 }
 for(let i=0;i<count;i++)x[i]-=dc
 const lo=Math.ceil(sr/540),hi=Math.ceil(sr/105),corr=new Float32Array(hi+2)
 for(let lag=lo-1;lag<=hi+1;lag++){
   let xy=0,xx=0,yy=0
   for(let i=lag;i<count;i++){
     const a=x[i],b=x[i-lag];xy+=a*b;xx+=a*a;yy+=b*b
   }
   corr[lag]=xy/Math.sqrt(xx*yy+1e-12)
 }
 let best=.55,at=0
 for(let i=lo;i<=hi;i++){
   if(corr[i]>=corr[i-1]&&corr[i]>corr[i+1]&&corr[i]>best){
     best=corr[i]+.085;at=i
   }
 }
 if(!at)return 0
 const y=corr[at-1],z=corr[at+1]
 return sr/(at+.5*(y-z)/(y-2*corr[at]+z))
}
function phrases(pcm,rate,track,energy,ref){
 let begin=0,group=null
 const parts=[]
 for(const [end,symbol] of track.phones){
   const start=begin,stop=end/track.rate
   begin=stop
   if(endings.has(symbol)){
     if(group)group.ask=symbol==='?'||symbol==='？'
     group=null
     continue
   }
   if(!vowels.has(symbol))continue
   let peak=0,stamp=0,total=0,weight=0
   for(let j=Math.ceil(start*hz);j<stop*hz;j++){
     const time=j/hz,v=energy[j]||0
     if(v>peak){peak=v;stamp=time}
     total+=v*time;weight+=v
   }
   if(peak<Math.max(.002,ref*.10))continue
   const center=total/weight,t=.68*center+.32*stamp
   const f=pitch(pcm,rate,t)
   if(!group||start-group.end>.46){
     group={start,end:stop,ask:false,syllables:[]}
     parts.push(group)
   }
   group.end=stop
   group.syllables.push({t,f,peak,symbol,length:stop-start})
 }
 // Resolve fast repetitions as a single accent. Only a long phrase gets
 // additional beats. Never put a nod on top of the questioning lift.
 const result=[]
 for(const part of parts){
   const {start,end,ask,syllables}=part
   const base=median(syllables.map(v=>v.f).filter(Boolean))
   const loudest=syllables.reduce((peak,v)=>Math.max(peak,v.peak),0)
   const prominence=clamp(loudest/ref,.35,1)
   if(end-start<.086&&syllables.length===1)continue
   const candidates=syllables.map(v=>{
     const height=v.f&&base?clamp(Math.log2(v.f/base)*2+.5):.32
     const score=.50*Math.sqrt(v.peak/loudest)+.23*clamp(v.length/.098)+.27*height
     return {t:v.t,score}
   }).sort((a,b)=>b.score-a.score)
   const accents=[]
   for(const c of candidates){
     if(ask&&end-c.t<.48||c.score<.47||accents.some(a=>Math.abs(a.t-c.t)<.94))continue
     accents.push({t:c.t,amount:c.score*prominence*(accents.length ? .76 : 1)})
     if(accents.length>=Math.max(1,Math.floor((end-start+.38)/1.20)))break
   }
   const previous=result.at(-1)
   const intake=!previous||start-previous.end>.72
   result.push({start,end,ask,intake,amount:prominence,accents:accents.sort((a,b)=>a.t-b.t)})
 }
 return result
}
// Broad, overlapping curves give the eyes, chest, neck and shoulders their
// own timing. A lift on a question resolves into the next listening pose.
function curves(parts,t,duration){
 let breath=0,beat=0,tip=0,raise=0,eyes=0,question=0,settle=0
 const pulse=(center,before,after)=>smooth(1-Math.abs(t-center)/(t<center?before:after))
 for(const part of parts){
   if(part.start>t+.5)break
   if(part.end<t-.75)continue
   const {start,end,amount}=part
   if(part.intake)breath+=amount*pulse(start-.065,.345,.47)
   raise+=amount*.29*pulse(start+.01,.24,.34)
   for(const a of part.accents){
     const s=a.amount
     beat+=s*(pulse(a.t+.087,.232,.37)-.40*pulse(a.t-.136,.23,.215))
     tip+=s*pulse(a.t+.122,.267,.42)
     raise+=s*.31*pulse(a.t-.06,.2,.245)
     eyes+=s*pulse(a.t+.144,.172,.35)
   }
   if(part.ask){
     question+=amount*pulse(end-.048,.51,.55)
     raise+=amount*.58*pulse(end-.108,.44,.51)
   }else settle+=amount*pulse(end+.08,.26,.5)
 }
 const gate=smooth(t/.20)*smooth((duration-t)/.24)
 const chest=1.93*breath
 return {
   bow:gate*(3.92*beat+.83*settle-1.98*question-chest),
   lean:gate*(1.68*tip-.44*breath+2.52*question),
   tilt:gate*(-1.46*tip+.35*breath+2.96*question),
   clavR:gate*(.60*breath-.41*beat+.24*question),
   clavL:gate*(-.57*breath+.39*beat-.42*question),
   brow:gate*(raise-.20*eyes),squeeze:gate*(.135*eyes-.15*question-.093*raise+.054*settle)
 }
}
const fields=['lean','bow','tilt','clavR','clavL','brow','squeeze']
function plan(pcm,rate,track,energy,ref){
 const duration=pcm.length/rate
 const parts=track?phrases(pcm,rate,track,energy,ref):[]
 // Run the same strand and fabric solvers on the additional displacement.
 // Only compute the portion needed for playback; repeated seeks reuse it.
 const cache=new WeakMap()
 function motion(t,joints){
   if(!(t>0&&t<duration)||!parts.length)return null
   if(!cache.has(joints))cache.set(joints,{samples:[],hair:portrait.simulator(joints,hz),cloth:cloth.simulator(hz)})
   const {samples,hair,cloth:simulate}=cache.get(joints)
   const frame=t*hz,idx=Math.floor(frame),u=frame-idx
   while(samples.length<=idx+1){
     const time=samples.length/hz
     const f=curves(parts,time,duration)
     const pose={...f,turn:0,weight:0,drop:0,roll:0}
     const fade=smooth((duration-time)/.24)
     f.locks=hair(pose).map(x=>fade*2.7*Math.tanh(x*.63/2.7))
     f.fabric=simulate(pose).map(x=>fade*.74*x)
     samples.push(f)
   }
   const a=samples[idx],b=samples[idx+1],out={}
   for(const k of fields)out[k]=a[k]+(b[k]-a[k])*u
   for(const k of ['locks','fabric'])out[k]=a[k].map((v,i)=>v+(b[k][i]-v)*u)
   return out
 }
 return {parts,motion}
}
// A single gain is shared by every affected attachment. It also allows an
// interrupted line to relax without sampling any of the unplayed syllables.
function apply(p,cue,limits,gain=1){
 if(!cue||!(gain>0))return
 const movement=Math.hypot(p.lean/14,p.bow/9,p.fore/100,p.foreL/127)
 const amount=gain*(.60+.40/(1+movement*movement))
 for(const k of ['lean','bow','tilt','clavR','clavL']){
   const [min,max]=limits[k],v=cue[k]*amount
   const room=v>0?max-p[k]:p[k]-min
   // Approach a stop with a continuous slope, even in a strongly
   // authored gesture. Saturation must never reverse the shoulder.
   const size=Math.abs(v)
   if(room>0&&size)p[k]+=room<2*size?Math.sign(v)*room*(1-room/(4*size)):v
 }
 p.feeling=p.feeling.slice()
 // An accent may lift the brow, but never squeeze a greeting smile.
 const squeeze=p.openGreeting?Math.min(0,cue.squeeze):cue.squeeze
 p.feeling[1]=clamp(p.feeling[1]+gain*squeeze,-.32,.8)
 p.feeling[2]=clamp(p.feeling[2]+gain*cue.brow,-1,1)
 for(const k of ['locks','fabric'])p[k]=p[k].map((v,i)=>v+amount*cue[k][i])
}
function release(seconds){return 1-smooth(seconds/.32)}
const api={plan,apply,release}
if(typeof module==='object')module.exports=api
else global.QigongProsody=api
})(globalThis)
