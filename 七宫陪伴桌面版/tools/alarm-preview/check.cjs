const {init,render,createCanvas,strip,dial,D}=require('./special.cjs')
const assert=require('node:assert/strict')
const fs=require('fs')
async function check(){
 await init()
 const ref=createCanvas(720,1200),actual=createCanvas(720,1200),seen=new Set()
 const project=ref.getContext('2d')
 const list=[]
 let last=-1
 for(let i=0;i<D*30;i++){
   const t=i/30
   const selected=strip.find(cell=>t*1000<cell.end)||strip.at(-1)
   const {atlas,j,id}=selected
   const x=j%6*320, y=Math.floor(j/6)*480
   if(id!==last){
      list.push([i,Math.round(1000*t),id,selected.key,j,selected.ms].join(','))
      last=id
   }
   render(ref,t,'plate')
   project.imageSmoothingEnabled=true;project.imageSmoothingQuality='medium'
   project.drawImage(atlas,x,y,320,480,0,0,720,1080)
   assert.equal(render(actual,t),id)
   assert.equal(Buffer.compare(actual.data(),ref.data()),0,'Unexpected paint on actor, frame '+i)
   seen.add(id)
 }
 assert.deepEqual([...seen],strip.map(f=>f.id))
 assert.equal(dial(4.15).total,450)
 assert.equal(dial(4.15).confirm,1)
 fs.writeFileSync(process.argv[2]||'frames.csv','output_frame,time_ms,board_id,atlas,cell,original_ms\n'+list.join('\n')+'\n')
 console.log('PASS',seen.size,'unique source cells,',Math.round(D*30),'output frames, full RGBA match before encoding')
}
check().catch(e=>{console.error(e);process.exit(1)})
