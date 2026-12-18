// Lip poses in sample time, shared by local conversation, the player and exports.
;(function(global){
'use strict'
const prosody=typeof module==='object'?require('./prosody.js'):global.QigongProsody
const clamp=x=>Math.max(0,Math.min(1,x))
const ease=x=>{x=clamp(x);return x*x*(3-2*x)}
const neutral=()=>[0,0,0]
const vowels={a:[.99,.02],i:[.41,0],e:[.69,.02],o:[.82,.90],u:[.48,.69],'ɯ':[.46,.53]}
const rest=new Set(['_','^','$','.',',','!','?','…','。','、','！','？','ʔ',' '])
const closed=new Set(['m','b','p'])
const sustain=new Set(['↑','↓','ː','#','ˈ','ˌ','ˑ'])
function valid(track,seconds){
 if(!track||!Number.isInteger(track.rate)||!Number.isInteger(track.size)||track.rate<1||
    Math.abs(track.size/track.rate-seconds)>.002||!Array.isArray(track.phones)||!track.phones.length)return false
 let last=0
 for(const item of track.phones){
   if(!Array.isArray(item)||!Number.isInteger(item[0])||item[0]<=last||typeof item[1]!=='string')return false
   last=item[0]
 }
 return last===track.size
}
// Final waveform, after the voice conversion. The gate only affects animation.
function create(pcm,rate,track){
 if(!pcm.length||!Number.isFinite(rate)||rate<8000)throw Error('无效的语音数据')
 const duration=pcm.length/rate,timed=valid(track,duration)
 const hz=120,n=Math.ceil(duration*hz)+1
 const rows=timed?track.phones:[]
 const energy=new Float32Array(n),a=new Float32Array(n),r=new Float32Array(n),seal=new Float32Array(n)
 const half=Math.round(rate*.011)
 for(let i=0;i<n;i++){
   const k=Math.round(i*rate/hz),lo=Math.max(0,k-half),hi=Math.min(pcm.length,k+half)
   let sum=0
   for(let j=lo;j<hi;j++)sum+=pcm[j]*pcm[j]
   energy[i]=Math.sqrt(sum/Math.max(1,hi-lo))
 }
 const loud=energy.filter(v=>v>.001).sort()
 const ref=Math.max(.003,loud[Math.floor(loud.length*.82)]||0)
 let k=0,prior=[0,0],shape=prior
 for(let i=0;i<n;i++){
   if(timed){
     while(k<rows.length-1&&rows[k][0]<=i/hz*track.rate)k++
     const symbol=rows[k][1]
     if(closed.has(symbol))seal[i]=1
     if(rest.has(symbol)||closed.has(symbol))shape=[0,0]
     else if(vowels[symbol])shape=vowels[symbol]
     else if(sustain.has(symbol))shape=prior
     else if(symbol==='ɴ'||symbol==='N')shape=[.13,.06]
     else if(symbol==='w'||symbol==='ɸ')shape=[.32,.53]
     else if(symbol==='j'||symbol==='ʲ')shape=[.32,.09]
     else shape=[.24,.07]
     prior=shape
   }
   const amp=energy[i]/ref
   const gate=ease((amp-.014)/.105)
   a[i]=gate*(timed?shape[0]*(.72+.28*ease(amp/.86)):.19+.69*ease(amp))
   r[i]=gate*(timed?shape[1]:.19*ease(amp))
 }
 // Average articulators over neighbouring sounds with a slight anticipation.
 // Keep bilabial closures distinct. The jaw has a longer, later response.
 function blur(values,i,radius){
   let total=0,weight=0
   for(let j=-radius;j<=radius;j++){
     const w=1+Math.cos(j*Math.PI/(radius+1))
     total+=(values[i+j]||0)*w;weight+=w
   }
   return total/weight
 }
 const frames=Array.from({length:n},(_,i)=>{
   const edge=ease(i/4)*ease((n-1-i)/4)
   const closure=1-blur(seal,i,4)
   const open=blur(a,i+1,7)*edge*closure
   const round=blur(r,i+1,7)*edge*closure
   return [open,round,blur(a,i-2,9)*edge]
 })
 function sample(seconds){
   if(!(seconds>0&&seconds<duration))return neutral()
   const x=seconds*hz,i=Math.floor(x),u=x-i
   return frames[i].map((v,j)=>clamp(v+((frames[i+1]?.[j]||0)-v)*u))
 }
 return {sample,timed,duration,...prosody.plan(pcm,rate,timed?track:null,energy,ref)}
}
// Read the mono PCM16 WAV emitted by japanese_demo.py without changing the rate.
function demo(bytes,track){
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
 const count=view.getUint32(40,true)/2,rate=view.getUint32(24,true)
 if(view.getUint16(20,true)!==1||view.getUint16(22,true)!==1||view.getUint16(34,true)!==16||
   bytes.length!==44+2*count||rate!==track.rate||count!==track.size)throw Error('日语音频与时序不匹配')
 const pcm=Float32Array.from({length:count},(_,i)=>view.getInt16(44+i*2,true)/32768)
 const driver=create(pcm,rate,track)
 if(!driver.timed)throw Error('日语音素时间无效')
 return {...driver,track,line:t=>track.lines.find(([begin,end])=>begin<=t*rate&&end>t*rate)}
}
const api={create,demo,valid,neutral}
if(typeof module==='object')module.exports=api
else global.QigongJapanese=api
})(globalThis)
