const {init,render,createCanvas,strip,dial,D}=require('./special.cjs');
const assert=require('node:assert/strict'),fs=require('node:fs');
function pixels(row,j){
 const mini=createCanvas(160,240),g=mini.getContext('2d')
 g.fillStyle='#261834'
 g.fillRect(0,0,160,240)
 g.drawImage(row.atlas,j%6*320,Math.floor(j/6)*480,320,480,0,0,160,240)
 return g.getImageData(0,0,160,240).data
}
function diff(a,b){
 let sum=0
 for(let k=0;k<a.length;k++)sum+=Math.abs(a[k]-b[k])
 return Math.round(100*sum/(.75*a.length))/100
}
async function check(){
 await init()
 const ref=createCanvas(480,800),actual=createCanvas(480,800)
 const project=ref.getContext('2d')
 project.imageSmoothingEnabled=true
 project.imageSmoothingQuality='medium'
 const list=[],seen=new Set()
 let prev=null,max=0,worst='',changes=0,previousMinutes=0
 for(let i=0;i<D*30;i++){
   const t=i/30, row=strip.find(r=>t*1000<r.end)
   const {atlas,j,id,key}=row
   const x=j%6*320,y=Math.floor(j/6)*480
   if(prev!==row){
     if(prev){
       const left=pixels(prev,prev.j)
       const right=pixels(row,j)
       const d=diff(left,right)
       if(d>max){max=d;worst=[prev.id,id].join('->')}
       if(key!==prev.key){
         changes++
         // The first and last common rest cells were intentionally deduplicated.
         let overlap=diff(left,pixels(row,0))
         let direct=diff(left,right)
         console.log('Cut',prev.id,'->',id, 'mean channel change',direct, 'shared cell',overlap)
         if(j===1)assert.equal(overlap,0)
         else assert(direct<4)
       }else assert.equal(j,prev.j+1)
     }
     list.push([i,Math.round(1000*t),id,key,j,row.ms].join(','))
     prev=row
   }
   project.clearRect(0,0,480,800)
   project.drawImage(atlas,x,y,320,480,0,0,480,720)
   assert.equal(render(actual,t,'actor'),id)
   assert.equal(Buffer.compare(actual.data(),ref.data()),0,'actor mismatch '+i)
   seen.add(id)
   const d=dial(t)
   assert(d.total>=previousMinutes && d.total<=450)
   previousMinutes=d.total
   if(d.confirm>0)assert.equal(d.total,450)
 }
 assert.equal(changes,4)
 assert.deepEqual([...seen],strip.map(f=>f.id))
 assert.equal(dial(8).total,450)
 assert.equal(dial(8).confirm,1)
 fs.writeFileSync(process.argv[2]||'frames.csv','output_frame,time_ms,board_id,atlas,cell,hold_ms\n'+list.join('\n')+'\n')
 console.log('Largest source-frame difference',max,worst)
 console.log('PASS',seen.size,'source cells,',Math.round(D*30),'actor layer frames matching native assets, 4 clip boundaries')
}
check().catch(e=>{console.error(e);process.exit(1)})
