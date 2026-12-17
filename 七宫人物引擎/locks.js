// Slim secondary locks. Each curve is a chain of fixed-length links in
// head space. They can swing through the negative space of the main curls.
// The cross-section twists independently of the projected centreline.
;(function(global){
'use strict'
const paths=[
 // side, width, cubic guide (segments share an endpoint)
 [0,4.2,[163,83,135,86,142,117,107,126,76,134,64,159,88,176]],
 [0,6.6,[148,110,125,157,78,149,80,193,81,212,103,223,121,203]],
 [0,4.6,[161,124,156,153,119,157,128,188,134,205,155,196,151,184]],
 [1,4.4,[316,82,352,82,341,111,365,119,386,126,393,146,376,161]],
 [1,4.9,[328,109,340,147,297,156,339,185,350,193,371,179,363,166]],
 [1,6.1,[320,166,346,193,413,150,404,199,400,224,368,224,372,207]],
 [1,3.6,[318,178,326,206,350,183,373,204,398,229,364,256,348,232]]
]
const per=18
function guide([side,width,points],id){
 const rest=[points.slice(0,2)],links=[]
 for(let j=0;j<points.length-2;j+=6){
   for(let i=1;i<=per;i++){
     const a=i/per,b=1-a
     const pt=[0,1].map(k=>b**3*points[j+k]+3*a*b*b*points[j+k+2]+3*a*a*b*points[j+k+4]+a**3*points[j+k+6])
     const [x,y]=rest.at(-1),dx=pt[0]-x,dy=pt[1]-y
     rest.push(pt)
     links.push([Math.atan2(dy,dx),Math.hypot(dx,dy)])
   }
 }
 return {side,width,links,origin:rest[0],id}
}
const guides=paths.map(guide)
const colors=['#a34f62','#c97480','#e39498']
const bands=[[-1,1],[-.77,.72],[-.48,-.18]]
function geometry(q,bind,weights){
 const p=q.pose,wind=p.wind??0,t=p.air||0
 return guides.map(({side,width,origin,links,id})=>{
   const [x,y]=origin
   const start=bind([x,y,Object.entries(weights('head',x,y))],q)
   const [a,b]=q.head
   const points=[start],normals=[]
   const r=(p.locks||[]).slice(side*8,side*8+8)
   const dir=side?1:-1,phase=t*(2.05+.08*id)+1.86*id
   const response=((r[2]||0)*.58+(r[6]||0)*.42)*.024
   const twist=(r[4]||0)*.019
   for(const [i,[angle,len]] of links.entries()){
     const f=i/(links.length-1)
     const gust=.154*Math.sin(phase-3.42*f)+.068*Math.sin(1.62*phase-4.7*f)
     const wave=wind===0?0:Math.tanh((wind*gust+response+dir*twist*f)*2.1)*.46
     const theta=angle+Math.atan2(b,a)+wave*(.46+f)
     const [u,v]=points.at(-1)
     points.push([u+Math.cos(theta)*len,v+Math.sin(theta)*len])
   }
   for(let i=0;i<points.length;i++){
     const f=i/links.length,prev=points[Math.max(0,i-1)],next=points[Math.min(i+1,links.length)]
     const dx=next[0]-prev[0],dy=next[1]-prev[1]
     const turn=f*6.6+id+(wind?Math.sin(phase-f*2.4)*.84+twist:0)
     const thick=.54*width*(.79+.21*Math.cos(turn))*(1-.84*f**1.85)
     const radius=Math.max(1.02,thick)*Math.min(1,(1-f)*10+.02)/Math.hypot(dx,dy)
     normals.push([-dy*radius,dx*radius])
   }
   return {points,normals}
 })
}
function edge(lock,i,k){
 const [x,y]=lock.points[i],[a,b]=lock.normals[i]
 return [x+k*a,y+k*b]
}
let buffer
function draw(destination,locks,strength){
 if(!strength)return
 // Match the sampling scale of the painted layer, including on close-ups.
 if(!buffer){
   buffer=typeof document==='object'?document.createElement('canvas'):require('@napi-rs/canvas').createCanvas(480,340)
   buffer.width=480;buffer.height=340
 }
 const g=buffer.getContext('2d')
 g.clearRect(0,0,buffer.width,buffer.height)
 for(const lock of locks){
   for(const [index,[a,b]] of bands.entries()){
     g.fillStyle=colors[index];g.beginPath()
     for(let i=0;i<lock.points.length;i++)g.lineTo(...edge(lock,i,a))
     for(let i=lock.points.length-1;i>=0;i--)g.lineTo(...edge(lock,i,b))
     g.closePath();g.fill()
   }
 }
 destination.save();destination.globalAlpha*=.86*Math.min(strength,1)
 destination.drawImage(buffer,0,0);destination.restore()
}
const api={geometry,draw,edge,colors,bands}
if(typeof module==='object')module.exports=api
else global.QigongLocks=api
})(globalThis)
