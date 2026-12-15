const {init,render,createCanvas,strip,at,dial,D,FPS}=require('./special.cjs')
const assert=require('node:assert/strict'),fs=require('node:fs')
const {createHash}=require('node:crypto')
const sides=[211,218,226,236,274,277,290,293,241,244,247,262,267]
const hash=b=>createHash('sha256').update(b).digest('hex')
function band(c){
  const m=createCanvas(480,240),p=m.getContext('2d')
  p.fillStyle='#261834';p.fillRect(0,0,480,240)
  p.drawImage(c,0,-160)
  return m.data()
}
function diff(a,b){
 let sum=0
 for(let k=0;k<a.length;k++)sum+=Math.abs(a[k]-b[k])
 return sum/(.75*a.length)
}
const {solve,motion}=require('./motion.cjs')
function patch(b,x,y,w,h){
 const values=[]
 for(let j=y;j<y+h;j+=2)for(let i=x;i<x+w;i+=2)values.push(b[(j*480+i)*4])
 return values
}
function locate(ref,data,x,y,w,h){
 // Independent patch search on the actual composite. The neck model and
 // key times are not used to predict the offset of any of these regions.
 const base=patch(ref,x,y,w,h)
 let best=Infinity,match
 for(let dy=-4;dy<=16;dy++)for(let dx=-5;dx<=12;dx++){
    const now=patch(data,x+dx,y+dy,w,h)
    let err=0
    for(let j=0;j<base.length;j++)err+=Math.abs(base[j]-now[j])
    if(err<best){best=err;match=[dx,dy]}
 }
 return match
}
function verifyNod(frames){
 const ref=frames.get(231),bottom=frames.get(243)
 for(const [name,x,y,w,h] of [['forehead',212,61,56,32],['scarf',210,158,52,24],['shoulder',181,188,41,33]]){
   const [dx,dy]=locate(ref,bottom,x,y,w,h)
   const zone=b=>hash(Buffer.from(patch(b,x,y,w,h)))
   const firstAfter=i=>{
     for(let j=i+1;j<=253;j++)if(zone(frames.get(j))!==zone(frames.get(i)))return j
     return -1
   }
   const start=firstAfter(231),rise=firstAfter(245)
   console.log(name,'first motion',start,'return',rise,'drop',dy,'px','side',dx,'px')
   assert.equal(start,232)
   assert.equal(rise,246)
   assert(dy>=6&&dy<=14,'nod not carried by '+name)
 }
}
async function check(){
 await init()
 const ref=createCanvas(480,800),actual=createCanvas(480,800)
 const project=ref.getContext('2d')
 project.imageSmoothingEnabled=true
 project.imageSmoothingQuality='medium'
 const list=[],seen=new Set(),native=[],added=new Set(),all=new Set()
 const range=(a,b)=>Array.from({length:b-a+1},(_,i)=>a+i)
 const expected=[...range(210,239),...range(271,299),...range(241,262),266,267,268,'idle']
 let prev=null,previousMinutes=0,changes=0,section=null
 const stats=[],nod=new Map()
 const trace=['frame,t_seconds,cell,collar_x,collar_y,tilt_deg,projection,alpha_min']
 let worstAlpha=255,miss=-1,stalled=0,lastShirt

 const {expression,BASE}=require('./portrait.cjs')
 assert.equal(BASE,210)
 const actor=createCanvas(480,800),face=createCanvas(480,800)
 const facialStates=new Set()
 let start,still,prior=null,peak=0
 const masked=face.getContext('2d')
 for(let i=0;i<D*FPS;i++){
   const t=i/FPS,row=at(t),{atlas,j,id,key,method,from}=row
   assert.equal(render(actual,t,'body'),id)
   const h=hash(actual.data())
   if(!method){
     project.clearRect(0,0,480,800)
     project.drawImage(atlas,j%6*320,Math.floor(j/6)*480,320,480,0,0,480,720)
     assert.equal(Buffer.compare(actual.data(),ref.data()),0,'actor mismatch '+i)
     all.add(h)
   }
   if(prev!==row){
     assert.equal(i,row.frame)
     if(method){
       assert(!added.has(h),'duplicate joint pose at '+id)
       assert(row.u>0&&row.u<1&&section&&from===section.id)
       assert(Math.abs(row.ms-1000/FPS)<.0001)
       added.add(h)
     }else{
       native.push(id)
       if(prev&&key!==prev.key){
         changes++
         if(j===1){
           const cell=createCanvas(320,480),g=cell.getContext('2d')
           const nativeHash=(image,n)=>{
             g.clearRect(0,0,320,480)
             g.drawImage(image,n%6*320,Math.floor(n/6)*480,320,480,0,0,320,480)
             return hash(cell.data())
           }
           assert.equal(nativeHash(atlas,0),nativeHash(prev.atlas,prev.j))
         }else assert.equal(id,'idle')
       }
     }
     if(section){
       const b=band(actual)
       section.peak=Math.max(section.peak,diff(section.prev,b))
       section.prev=b
       if(method)section.count++
       else{
         const cut=diff(section.a,b)
         console.log(section.id+' -> '+id, '+'+section.count, 'direct',cut.toFixed(2),'peak',section.peak.toFixed(2),'reduction',Math.round(100*(1-section.peak/cut))+'%')
         stats.push(section.id)
         assert.equal(id,section.id===262?266:section.id+1)
         assert(section.peak<cut,'step too large at '+section.id)
         section=null
       }
     }
     if(sides.includes(id)){
       const a=band(actual)
       section={a,id,prev:a,count:0,peak:0}
     }
     list.push([i,Math.round(1000*t),id,key,j,method||'original',row.u?.toFixed(4)||'',row.ms.toFixed(1)].join(','))
     prev=row

   }
   seen.add(id)
   assert(!key.includes('laugh'))
   assert(![263,264,265].includes(id))
   render(actor,t,'actor')
   if(!i)start=hash(actor.data())
   if(i===D*FPS-1)assert.equal(hash(actor.data()),start,'idle mismatch')
   render(face,t,'pose')
   // No native head is visible in the upper portion of the composited image.
   assert.equal(Buffer.compare(actor.data().subarray(0,480*4*128),face.data().subarray(0,480*4*128)),0,'hair at '+i)
   const curl=face.getContext('2d').getImageData(240,138,60,60).data
   render(face,t,'identity')
   facialStates.add(hash(face.data()))
   // Test the full head without its rigid stage transform. Exclude only
   // the two eyelids and the mouth, including the sampling filter margin.
   masked.clearRect(205,105,32,31)
   masked.clearRect(242,92,33,31)
   masked.clearRect(229,123,32,25)
   const signature=hash(face.data())
   if(!i)still=signature
   assert.equal(signature,still,'head changed at '+i)
   const p=solve(row,i),[x,y,r]=motion(i)
   assert(Math.hypot(p.joint[0]-246-x,p.joint[1]-155-y)<1e-6)
   const raw=actor.data()
   // A translucent hair curl lies above the scarf on the right. Test the
   // entire neck seam below that curl, and the full central neck above it.
   let alpha=255
   for(let v=0;v<=34;v++)for(let u=-36;u<=35;u++){
     const j=Math.round(p.joint[1]+v),k=Math.round(p.joint[0]+u)
     if(u>21&&v<7){
       // Outside the neck, preserve the transparency of the source curl.
       const n=4*((j-138)*60+k-240)+3
       assert(raw[4*(j*480+k)+3]>=curl[n],'missing curl at '+i)
       continue
     }
     alpha=Math.min(alpha,raw[4*(j*480+k)+3])
   }
   if(alpha<worstAlpha){worstAlpha=alpha;miss=i}
   assert.equal(Buffer.compare(raw.subarray(4*480*570),actual.data().subarray(4*480*570)),0,'shoe motion '+i)
   if(i>=230&&i<=253)nod.set(i,Buffer.from(raw))
   const shirt=hash(Buffer.from(patch(raw,193,201,80,42)))
   if(prior&&Math.hypot(x-prior[0],y-prior[1])>.025&&shirt===lastShirt)stalled++
   lastShirt=shirt
   trace.push([i,t.toFixed(4),id,...p.joint.map(n=>n.toFixed(3)),r.toFixed(3),p.projection.toFixed(5),alpha].join(','))
   if(prior){
     const [a,b,q]=prior
     peak=Math.max(peak,Math.hypot(x-a,y-b))
     assert(Math.abs(r-q)<1.1,'roll discontinuity '+i)
   }
   prior=[x,y,r]
   if(i>=222&&i<=253)assert.equal(id,266)
   if(i===242)assert(expression(t).blink)
   if(i===260)assert(!expression(t).blink)
   const d=dial(t)
   assert(d.total>=previousMinutes && d.total<=450)
   previousMinutes=d.total
   if(d.confirm>0)assert.equal(d.total,450)
 }
 console.log('Fixed head verified on',D*FPS,'frames,',facialStates.size,'eye/mouth combinations. Max translation',peak.toFixed(2),'pixels per frame. Matched first and last actor.')
 console.log('Neck alpha min',worstAlpha,'at',miss,'torso stalls with moving head',stalled)
 fs.writeFileSync(process.argv[3]||'motion.csv',trace.join('\n')+'\n')
 verifyNod(nod)
 assert(worstAlpha>=240,'visible gap')
 assert.equal(stalled,0)
 assert(peak<3.6&&facialStates.size>=5)
 assert.deepEqual(stats,sides)
 assert.deepEqual(native,expected)
 assert.equal(changes,3)
 assert.deepEqual([...seen],strip.map(f=>f.id))
 assert.equal(added.size,99)
 for(const h of added)assert(!all.has(h))
 assert.equal(dial(8).total,450)
 assert.equal(dial(8).confirm,1)
 fs.writeFileSync(process.argv[2]||'frames.csv','output_frame,time_ms,pose,atlas,cell,mode,progress,hold_ms\n'+list.join('\n')+'\n')
 console.log('PASS',native.length,'original cells,',added.size,'unique extra poses,',Math.round(D*FPS),'output frames, 3 clip boundaries, alarm at 07:30')
}
check().catch(e=>{console.error(e);process.exit(1)})
