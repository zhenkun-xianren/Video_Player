// Check the visible seam on an isolated arm. Body, ribbons and background
// must never hide a hole in the join. Use the forearm as the reference frame.
const fs=require('fs'),path=require('path'),assert=require('assert/strict')
const {createCanvas}=require('@napi-rs/canvas')
const {read,root}=require('./local.cjs'),skin=require('./skin.js')
async function main(){
 const {ctl,meta,rig,lib,imgs}=await read()
 const w=128,h=128,s=4,c=createCanvas(w,h),g=c.getContext('2d')
 const j=meta.joints,hands=rig.handModel
 const axis=Math.atan2(j.wristR[0]-j.elbowR[0],j.elbowR[1]-j.wristR[1])
 assert(Math.abs(axis-meta.hand.wristR.axis*Math.PI/180)<1e-8)
 const stats={frames:0,marks:[],minAlpha:255,minWidth:Infinity,maxCenterOffset:0,maxJoinOffset:0,maxWidthStep:0,axisError:0,gaps:0}
 function check(p,id,t,mark=false){
   const q=rig.solve(meta,p)
   const {rimR,cuff}=q,offset=meta.hand.wristR.offset
   const seat=[j.wristR[0]-offset*Math.cos(axis),j.wristR[1]-offset*Math.sin(axis)]
   const a=rig.xy(rimR,seat),b=q.points[4]
   stats.axisError=Math.max(stats.axisError,Math.hypot(a[0]-b[0],a[1]-b[1]))
   g.setTransform(1,0,0,1,0,0);g.clearRect(0,0,w,h)
   g.translate(64,40);g.scale(s,s);g.rotate(-axis)
   g.translate(-j.wristR[0],-j.wristR[1]);const [xx,yx,xy,yy,tx,ty]=cuff,det=xx*yy-yx*xy
   g.transform(yy/det,-yx/det,-xy/det,xx/det,(xy*ty-yy*tx)/det,(yx*tx-xx*ty)/det)
   skin.draw(g,meta,imgs.foreR,'foreR',q)
   hands.draw(g,meta,p,q,imgs.handPaint,5,'R')
   const raw=c.data()
   let minAlpha=255
   for(let j=40-2*s;j<40+18*s;j++){
     for(let i=64-4*s;i<64+4*s;i++){
       const v=raw[(j*w+i)*4+3]
       minAlpha=Math.min(minAlpha,v)
       if(v<128)stats.gaps++
     }
   }
   if(minAlpha<stats.minAlpha){stats.minAlpha=minAlpha;stats.worst=[id,t]}
   g.save();g.resetTransform();g.clearRect(0,0,w,h);g.restore()
   hands.draw(g,meta,p,q,imgs.handPaint,5,'R')
   const dots=c.data()
   let prior,center=0,min=Infinity
   for(let j=40;j<40+12*s;j++){
     let l=64,r=64
     while(l>0&&dots[(j*w+l-1)*4+3]>=128)l--
     while(r<w&&dots[(j*w+r)*4+3]>=128)r++
     const width=(r-l)/s,shift=Math.abs((r+l-w)/(2*s))
     min=Math.min(min,width)
     center=Math.max(center,shift)
     if(prior)stats.maxWidthStep=Math.max(stats.maxWidthStep,Math.abs(width-prior))
     if(j>=40+8*s)stats.maxJoinOffset=Math.max(stats.maxJoinOffset,shift)
     prior=width
   }
   stats.minWidth=Math.min(stats.minWidth,min)
   stats.maxCenterOffset=Math.max(center,stats.maxCenterOffset)
   if(mark)stats.marks.push({t,minAlpha,width:min,offset:center})
   stats.frames++
 }
 const demo=t=>ctl.decorate(ctl.pose('demo',t),t)
 const times=[0,1.6,4.9,5.28,6.3,12.3]
 for(const t of times)check(demo(t),'demo',t,true)
 for(let frame=0;frame<=480;frame++)check(demo(frame/30),'demo',frame/30)
 const overlay=ctl.hands()
 for(const id of Object.keys(lib.handPoses)){
   const base=demo(4.9)
   overlay.set('auto',base,true);overlay.set(id,base)
   for(let i=0;i<=24;i++){check(overlay.sample(base),id,i/30);overlay.advance(1/30)}
 }
 console.log(stats)
 assert(stats.gaps===0&&stats.minAlpha>=230)
 assert(stats.minWidth>9&&stats.maxJoinOffset<.5&&stats.maxWidthStep<=1)
 assert(stats.axisError<1e-7)
 const dir=path.join(root,'Reports',require('./package.json').version)
 fs.mkdirSync(dir,{recursive:true})
 fs.writeFileSync(path.join(dir,'wrist-check.json'),JSON.stringify(stats,null,2)+'\n')
}
main().catch(e=>{console.error(e);process.exitCode=1})