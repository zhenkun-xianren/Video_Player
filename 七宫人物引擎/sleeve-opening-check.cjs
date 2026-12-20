// Measure pigment on the two arm layers. Opaque hair and backgrounds
// must not hide a gap or count as visible blouse fabric.
const {createCanvas}=require('@napi-rs/canvas'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),skin=require('./skin.js')
const {read,root}=require('./b-local.cjs'),version=require('./package.json').version
async function check(){
 const {ctl,rig,meta,lib,imgs}=await read(),film=require('./gesture-pose.js').reel(ctl,lib)
 const bind=require('./cape-opening.js').prepare,parts=bind(meta,imgs)
 assert.equal(bind(meta,imgs),parts)
 assert(!meta.layers.capeLining&&parts.images.coat!==imgs.coat)
 assert.equal(skin.mesh(parts.model,'capeLining'),skin.mesh(parts.model,'coat'))
 const keys=parts.model.layersOrder.map(([key])=>key)
 for(const k of ['underR','underL']){
   assert(keys.indexOf('capeLining')<keys.indexOf(k)&&keys.indexOf(k)<keys.indexOf('coat'))
 }
 const w=480,h=259,y0=110,c=createCanvas(w,h).getContext('2d')
 c.translate(0,-y0)
 function draw(k,q,images=parts.images){
   c.clearRect(0,y0,w,h);skin.draw(c,parts.model,images[k],k,q)
   return c.getImageData(0,0,w,h).data
 }
 const stats={samples:0,armCoverage:255,visibleSpan:0,loose:0,maxGap:0,shoulderOverlap:Infinity,elbowOverlap:Infinity,clips:{},tested:[]}
 const belt=skin.pin(meta,'bodice',[177,316])
 function inspect(p,id,t){
   const q=rig.solve(meta,p),d=q.sleeveContact
   const covered={...q,sleeveContact:{...d,R:{...d.R,rise:0},L:{...d.L,rise:0}}}
   const base=draw('coat',covered),coat=draw('coat',q),body=draw('bodice',q)
   assert.deepEqual(belt(q),belt(covered))
   const solid=draw('coat',q,imgs),lining=draw('capeLining',q)
   const row={id,t}
   for(const side of ['R','L']){
     const upper=draw('under'+side,q),front=draw('sleeve'+side,q),old=draw('under'+side,covered)
     let before=0,after=0,under=0,over=0,inside=0,previous=0
     for(let i=3;i<upper.length;i+=4){
       if(upper[i]>160){
         if(coat[i]>160)under++
         if(front[i]>160)over++
       }
       if(front[i]>=80||side==='L'&&body[i]>=80)continue
       if(upper[i]>160&&solid[i]<80)previous++
       // Count pixels where the old lining hid opaque upper-arm cloth.
       // Require both the hidden rear material and a clear front opening.
       if(upper[i]>160&&solid[i]>230&&lining[i]>230&&coat[i]<80)inside++
       if(old[i]>160&&base[i]<80)before++
       if(upper[i]>160&&coat[i]<80)after++
     }
     const [a,b,wrist]=side==='R'?q.points.slice(2):q.left
     // Follow the material through the elbow independently of the cape.
     // Sample a band on both sides of the bone, not just the pivot.
     for(const [from,to,lo,hi] of [[a,b,.52,1],[b,wrist,0,.31]]){
       const dx=to[0]-from[0],dy=to[1]-from[1],len=Math.hypot(dx,dy)
       for(let u=lo;u<=hi;u+=.02)for(const sideOffset of [-2,0,2]){
         const x=Math.floor(from[0]+u*dx-sideOffset*dy/len)
         const y=Math.floor(from[1]+u*dy+sideOffset*dx/len)-y0
         if(y<0||y>=h)continue
         const k=4*(w*y+x)+3
         const alpha=255-(255-upper[k])*(255-front[k])/255
         stats.armCoverage=Math.min(stats.armCoverage,alpha)
       }
     }
     let gap=0,span=0,current=0
     for(let j=0;j<=80;j++){
       const [x,y]=a.map((v,i)=>Math.round(v+(b[i]-v)*j/80))
       const k=4*((y-y0)*w+x)+3
       if(Math.max(upper[k],front[k],coat[k])<120)gap++
       current=(upper[k]>160&&front[k]<115&&coat[k]<80&&(!body||body[k]<80))?current+1:0
       span=Math.max(span,current*Math.hypot(b[0]-a[0],b[1]-a[1])/80)
     }
     stats.maxGap=Math.max(gap,stats.maxGap)
     stats.shoulderOverlap=Math.min(under,stats.shoulderOverlap)
     stats.elbowOverlap=Math.min(over,stats.elbowOverlap)
     row[side]={before,after,previous,inside,span,rise:d[side].rise,gap,under,over}
   }
   stats.tested.push(row);stats.samples++
   return row
 }
 for(let i=0;i<=98;i++){
   const t=Math.min(i/5,film.duration),s=film.sample(t)
   const row=inspect(ctl.decorate(s.raw,t,{breeze:.5}),s.base,t)
   if(t===12.6)stats.reference=row
   for(const k of ['R','L'])if(row[k].after-row[k].before>60){
     stats.loose++
     const key=s.base+'_'+k
     stats.clips[key]=Math.max(stats.clips[key]||0,row[k].after-row[k].before)
   }
 }
 for(const id of ['idle','wave','listen','think','both'])for(const t of [.5,1.1,1.4,1.7,2.1]){
   inspect(ctl.decorate(ctl.pose(id,t),t),id,t)
 }
 const timing=film.sample(8.3)
 stats.palms=inspect(ctl.decorate(timing.raw,8.3,{breeze:.5}),timing.base,8.3)
 const raised=film.sample(12.9)
 stats.raised=inspect(ctl.decorate(raised.raw,12.9,{breeze:.5}),raised.base,12.9)
 stats.visibleSpan=stats.palms.R.span
 const folder=path.join(root,'Reports',version)
 fs.mkdirSync(folder,{recursive:true})
 fs.writeFileSync(path.join(folder,'sleeve-opening-check.json'),JSON.stringify(stats,null,2))
 const {tested,...summary}=stats
 console.log(summary)
 for(const r of [stats.raised,stats.palms])for(const k of ['R','L']){
   assert(r[k].inside>100&&r[k].after>=r[k].previous+r[k].inside)
   assert(r[k].under>100)
 }
 assert.equal(stats.maxGap,0)
 assert(stats.armCoverage>235)
 assert(stats.palms.id==='shrug'&&stats.palms.R.after>500&&stats.palms.L.after>300)
 assert(stats.palms.R.span>10)
 assert(stats.shoulderOverlap>40&&stats.elbowOverlap>40)
 assert(stats.reference.R.after>120&&stats.reference.R.after>stats.reference.R.before+100)
 for(const k of ['R','L'])assert(stats.clips['bounce_'+k]>100)
 assert(stats.tested.filter(r=>r.id==='idle').every(r=>r.R.rise===0&&r.L.rise===0))
 console.log('PASS projected sleeve coverage and body separation')
}
check().catch(err=>{console.error(err);process.exitCode=1})
