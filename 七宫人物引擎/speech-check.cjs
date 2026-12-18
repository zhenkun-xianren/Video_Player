// Tests for the continuous articulation track and the rendered lip surface.
const {read,root}=require('./local.cjs'),skin=require('./skin.js'),speech=require('./speech.js')
const {createCanvas}=require('@napi-rs/canvas')
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const maxDelta=(a,b)=>Math.max(...a.map((x,j)=>Math.abs(x-b[j])))
async function main(){
 const {lib,rig,meta,imgs,ctl}=await read(),seq=lib.speechPattern,period=seq.at(-1)[0]
 const result={samples:0,tiles:0,peakPer60HzFrame:[0,0,0],cuts:0,maxChinTravel:0}
 const sizes=new Set(),rest=[0,0,0],chin=skin.pin(meta,'head',[248,152])
 assert.throws(()=>speech.validate([[0,1],[0,2]]))
 assert.throws(()=>speech.validate([[0,1],[1,9]]))
 for(const [t]of seq)assert(maxDelta(speech.sample(seq,t-1e-7),speech.sample(seq,t+1e-7))<.00001)
 for(let j=0;j<200;j++){
   const t=j/100
   assert(maxDelta(speech.sample(seq,t),speech.sample(seq,t+period))<1e-10)
 }
 for(const [begin,end]of lib.actions.demo.speech){
   let prev
   for(let j=0;j<=Math.ceil((end-begin)*120);j++){
     const t=Math.min(end,begin+j/120),p=ctl.pose('demo',t),q=rig.solve(meta,p)
     const vector=p.voice
     assert(vector.every(x=>x>=0&&x<=1))
     assert(maxDelta(vector,speech.sample(seq,t-begin,end-begin))<1e-10)
     if(t===begin||t===end)assert.deepEqual(vector,rest)
     const pos=rig.xy(q.head,[248,152])
     const drop=Math.hypot(...chin(q).map((x,i)=>x-pos[i]))
     assert(Math.abs(drop-vector[2]*1.113*Math.hypot(.956,.294))<1e-6)
     result.maxChinTravel=Math.max(result.maxChinTravel,drop)
     const shown=['mouth1','mouth2','mouth3'].filter(k=>skin.visible(k,p))
     assert.deepEqual(shown,skin.mouthIndex(p)?['mouth1']:[])
     sizes.add(skin.mouthIndex(p))
     if(j%2===0){
       if(prev)vector.forEach((x,i)=>result.peakPer60HzFrame[i]=Math.max(result.peakPer60HzFrame[i],Math.abs(x-prev[i])))
       prev=vector
     }
     result.samples++
   }
 }
 result.tiles=sizes.size
 assert(result.tiles>60&&result.maxChinTravel>1.07)
 const [openStep,roundStep,jawStep]=result.peakPer60HzFrame
 assert(openStep<.19&&roundStep<.27,JSON.stringify(result))
 assert(jawStep*1.113*Math.hypot(.956,.294)<.20,'chin travels over 0.2 pixels per frame at 60 Hz')
 // A jaw delayed relative to the lip during attack must also trail its return.
 const opening=speech.sample(seq,.115,1.2),closing=speech.sample(seq,.253,1.2)
 assert(opening[2]<opening[0]&&closing[2]>closing[0])
 for(const t of [.987,1.068,1.14,1.285,1.56,2.1,5.28,9.43,12.28]){
   let baseline
   for(const fps of [30,60,120]){
     const player=ctl.player('demo');player.seek(t)
     const source=player.sample().voice
     player.play('listen')
     assert(maxDelta(player.sample().voice,source)<1e-12)
     const trace=[]
     for(let i=0;i<=fps/5;i++){
       const current=player.sample().voice
       if(i%(fps/30)===0)trace.push(current)
       if(i===fps/5)assert.deepEqual(current,rest)
       player.advance(1/fps)
     }
     if(baseline)assert(maxDelta(trace.flat(),baseline)<1e-10)
     baseline=trace.flat()
     result.cuts++
   }
   const player=ctl.player('demo')
   player.seek(t);player.play('listen');player.advance(.032)
   const held=player.sample().voice
   player.play('idle');assert(maxDelta(player.sample().voice,held)<1e-12)
   player.advance(.2);assert.deepEqual(player.sample().voice,rest)
 }
 // A continuous preview stopped on a closed phase must never expose
 // a scripted open vowel still playing behind it.
 for(const amount of [.2,1])for(const voice of [rest,[.8,.5,.7]]){
   const player=ctl.player('demo');player.seek(1.14);player.play('listen',false,true)
   const release={voice,amount}
   let last=voice
   for(let i=0;i<=20;i++){
     const u=amount*(1-i/20),speechMix=u*u*(3-2*u)
     const p=ctl.decorate(player.sample(),player.elapsed,{speechMix,release})
     assert(p.voice.every((v,j)=>v<=last[j]+1e-10))
     last=p.voice;player.advance(.008)
   }
   assert.deepEqual(last,rest)
 }
 // Measure the worst adjacent-frame change on an isolated mouth. Apply both
 // surfaces to the same painted face at the same size without camera motion.
 const c=createCanvas(96,72),g=c.getContext('2d')
 g.scale(4,4);g.translate(-234,-128)
 function render(p,legacy){
   g.drawImage(imgs.head,...meta.layers.head.box)
   if(legacy&&p.mouth)g.drawImage(imgs['mouth'+p.mouth],...meta.layers.mouth1.box)
   if(!legacy&&skin.visible('mouth1',p))g.drawImage(skin.mouthFrame(imgs,p),...meta.layers.mouth1.box)
   return g.getImageData(0,0,c.width,c.height).data
 }
 function peak(legacy){
   let prev,largest=0
   for(let i=54;i<135;i++){
     const img=render(ctl.pose('demo',i/60),legacy)
     if(prev){
       let diff=0
       for(let j=0;j<img.length;j+=4)diff+=Math.abs(img[j+1]-prev[j+1])
       largest=Math.max(largest,diff/(img.length/4))
     }
     prev=img
   }
   return largest
 }
 result.maxMouthGreenDelta={original:peak(true),continuous:peak(false)}
 assert(result.maxMouthGreenDelta.continuous<result.maxMouthGreenDelta.original*.55,JSON.stringify(result))
 assert.deepEqual(render(ctl.pose('idle',0),false),render(ctl.pose('idle',0),true))
 // Check the rendered lips in face space, including lateral smile pull.
 // Compare widths at the widest row and in the bottom quarter. A pointed
 // triangular opening loses most of its width before reaching this row.
 function contour(t){
   const p=ctl.decorate(ctl.pose('demo',t),t),q=rig.solve(meta,p)
   const scale=6,w=144,h=108,c=createCanvas(w,h),g=c.getContext('2d')
   const [a,b,d,e,x,y]=q.head
   g.translate(w/2,h/2);g.scale(scale,scale)
   g.transform(.956,.294,-.294,.956,0,0);g.translate(-246,-137)
   g.transform(a,-b,-d,e,-a*x-b*y,b*x-a*y)
   skin.draw(g,meta,imgs.head,'head',q)
   skin.draw(g,meta,skin.mouthFrame(imgs,p),'mouth1',q)
   const px=g.getImageData(0,0,w,h).data,rows=[]
   for(let j=0;j<h;j++){
     let n=0
     for(let i=0;i<w;i++){
       const at=(j*w+i)*4
       if(px[at+3]>245&&px[at+1]<180&&px[at]-px[at+1]>55)n++
     }
     if(n>4)rows.push(n)
   }
   const span=Math.max(...rows)
   const ratio=rows[Math.floor(rows.length*.76)]/span
   return {time:t,width:span/scale,height:rows.length/scale,ratio}
 }
 result.smiles=[1.14,4.9,8.34,11.4,12.3].map(contour)
 for(const mouth of result.smiles){
   assert(mouth.width>14&&mouth.width<19,JSON.stringify(mouth))
   assert(mouth.height>10&&mouth.height<14,JSON.stringify(mouth))
   assert(mouth.ratio>.71,JSON.stringify(mouth))
 }
 const folder=path.join(root,'Reports',require('./package.json').version)
 fs.mkdirSync(folder,{recursive:true})
 fs.writeFileSync(path.join(folder,'speech-check.json'),JSON.stringify(result,null,2))
 console.log(result,'PASS: vowels, chin, releases, repeat, interrupt, seek and rendered mouth')
}
main().catch(e=>{console.error(e);process.exitCode=1})
