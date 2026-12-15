const {init,render,createCanvas,strip,at,dial,D,FPS}=require('./special.cjs')
const assert=require('node:assert/strict'),fs=require('node:fs')
const {createHash}=require('node:crypto')
const sides=[211,218,226,236,274,277,290,293,241,244,247,262]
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
async function check(){
 await init()
 const ref=createCanvas(480,800),actual=createCanvas(480,800)
 const project=ref.getContext('2d')
 project.imageSmoothingEnabled=true
 project.imageSmoothingQuality='medium'
 const list=[],seen=new Set(),native=[],added=new Set(),all=new Set()
 const range=(a,b)=>Array.from({length:b-a+1},(_,i)=>a+i)
 const expected=[...range(210,239),...range(271,299),...range(241,264),...range(375,383),...range(181,209)]
 let prev=null,previousMinutes=0,changes=0,section=null
 const stats=[]
 for(let i=0;i<D*FPS;i++){
   const t=i/FPS,row=at(t),{atlas,j,id,key,method,from}=row
   assert.equal(render(actual,t,'actor'),id)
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
         }else assert.equal(id,375)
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
         assert.equal(id,section.id+1)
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
   const d=dial(t)
   assert(d.total>=previousMinutes && d.total<=450)
   previousMinutes=d.total
   if(d.confirm>0)assert.equal(d.total,450)
 }
 assert.deepEqual(stats,sides)
 assert.deepEqual(native,expected)
 assert.equal(changes,4)
 assert.deepEqual([...seen],strip.map(f=>f.id))
 assert.equal(added.size,75)
 for(const h of added)assert(!all.has(h))
 assert.equal(dial(8).total,450)
 assert.equal(dial(8).confirm,1)
 fs.writeFileSync(process.argv[2]||'frames.csv','output_frame,time_ms,pose,atlas,cell,mode,progress,hold_ms\n'+list.join('\n')+'\n')
 console.log('PASS',native.length,'original cells,',added.size,'unique extra poses,',Math.round(D*FPS),'output frames, 4 clip boundaries, alarm at 07:30')
}
check().catch(e=>{console.error(e);process.exit(1)})