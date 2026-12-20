// Contacts in the moving B mesh. The map contains only atlas landmarks,
// radii and samples from the same depth texture used to draw the curls.
;(function(global){
'use strict'
const node=typeof module==='object'
const order=node?require('./curl-order.js'):global.QigongCurlOrder
const {nodes,parts}=node?require('./curl-map.json'):global.QG_CURL_MAP
const hand=node?require('./hand.js'):global.QigongHand
const skin=node?require('./skin.js'):global.QigongSkin
const clamp=x=>Math.max(0,Math.min(x,1))
const ease=x=>(x=clamp(x),x*x*(3-2*x))
const cloth=new WeakMap()
function bind(model){
 if(!cloth.has(model)){
   const layers={}
   for(const [key,disks]of Object.entries(parts))
     layers[key]=disks.map(([x,y,r,type])=>({pin:skin.pin(model,key,[x,y]),r,type}))
   cloth.set(model,layers)
 }
 return cloth.get(model)
}
function shapes(model,q){
 const bindings=bind(model),result=[]
 for(const side of ['R','L']){
   const right=side==='R',digits=right?q.rightHand:q.leftHand
   const [,elbow,wrist,palm]=right?q.points.slice(2):q.left
   const transform=right?q.hand:q.handL
   const world=v=>hand.world(model,transform,v,side)
   // Negative values deliberately bring the arm out of reach of even
   // the front tips. An arm behind the torso cannot pull the side hair.
   const depth=q.hairDepth[side]+.34*Math.min(0,q.pose['hairDepth'+side]||0)
   const reach=1-ease((q.armDepth[side]-.45)/.48)
   function add(type,a,b,r,digit,segment){
     result.push({type,side,a,b,r,depth,reach,digit,segment})
   }
   for(const key of ['under'+side,'sleeve'+side]){
     const [a,b,c,d]=q[key],scale=Math.sqrt(Math.abs(a*d-b*c))
     for(const disk of bindings[key]){
       const p=disk.pin(q)
       add(disk.type,p,p,disk.r*scale)
     }
   }
   // Fill the joint between the sleeve opening and the hand. The other
   // cuff contacts are pinned to the actual fluttering frill above.
   add('cuff',q.sleeveContact?.[side]?.ring||wrist,wrist,7)
   add('palm',wrist,palm,7.5)
   const knuckles=digits.joints.map(f=>world(f.world[0]))
   add('palm',knuckles[0],knuckles[3],4)
   for(let i=0;i<digits.joints.length;i++){
     const finger=digits.joints[i]
     let prev=knuckles[i]
     for(let j=1;j<finger.world.length;j++){
       const end=world(finger.world[j])
       add('finger',prev,end,model.hand.fingers[i].radius*(1.1-.07*j),finger.name,j-1)
       prev=end
     }
   }
 }
 return result
}
// Closest point on a moving capsule relative to a moving hair sample.
// Sample additional instants only on fast crossings. Interpolate depth
// at the same instant as XY, so a fast pass in front cannot catch a lock.
function contact(x,y,h,z,s,prior,dx,dy,id,guard){
 const a=s.a,b=s.b,r=s.r+h
 const ax0=prior?prior.a[0]+dx:a[0],ay0=prior?prior.a[1]+dy:a[1]
 const bx0=prior?prior.b[0]+dx:b[0],by0=prior?prior.b[1]+dy:b[1]
 if(x<Math.min(a[0],b[0],ax0,bx0)-r||x>Math.max(a[0],b[0],ax0,bx0)+r||
    y<Math.min(a[1],b[1],ay0,by0)-r||y>Math.max(a[1],b[1],ay0,by0)+r)return
 const ax=a[0]-ax0,ay=a[1]-ay0,bx=b[0]-bx0,by=b[1]-by0
 const dz=prior?s.depth-prior.depth:0
 const travel=Math.max(Math.abs(ax),Math.abs(ay),Math.abs(bx),Math.abs(by))
 const count=Math.min(24,Math.max(1,Math.ceil(travel/(r*.54)),Math.ceil(Math.abs(dz)/.11)))
 const band=s.type==='finger'?.23:s.type==='palm'?.28:.32
 let best
 for(let i=0;i<count;i++){
   const t=i/count,depth=order.limit(s.depth-dz*t,z,id,guard,s.side)
   const depthGap=Math.abs(depth-z)
   if(depthGap>=band)continue
   const reach=t?s.reach+(prior.reach-s.reach)*t:s.reach
   if(!reach)continue
   const u=a[0]-ax*t,v=a[1]-ay*t
   const ex=b[0]-bx*t-u,ey=b[1]-by*t-v
   const f=clamp(((x-u)*ex+(y-v)*ey)/(ex*ex+ey*ey+1e-9))
   const nx=x-u-ex*f,ny=y-v-ey*f,sq=nx*nx+ny*ny
   if(sq>=r*r)continue
   const load=reach*(1-ease((depthGap-.045)/(band-.045)))*(1-sq/(r*r))**1.35
   if(load<=.0001||best&&load<=best.load)continue
   const inv=1/Math.sqrt(sq+16)
   best={load,nx:nx*inv,ny:ny*inv,vx:ax+(bx-ax)*f,vy:ay+(by-ay)*f,
     depth,depthGap,gap:Math.sqrt(sq)-r,swept:t>0}
 }
 return best
}
// A uniform broad phase puts each moving shape in all cells it traverses.
// Both arms share the grid. An arm can reach the opposite ponytail.
function grid(shapes,prev){
 const bins=new Map()
 for(let i=0;i<shapes.length;i++){
   const s=shapes[i],old=prev?.[i]||s,r=s.r+22
   const x0=Math.floor((Math.min(s.a[0],s.b[0],old.a[0],old.b[0])-r)/48)
   const x1=Math.floor((Math.max(s.a[0],s.b[0],old.a[0],old.b[0])+r)/48)
   const y0=Math.floor((Math.min(s.a[1],s.b[1],old.a[1],old.b[1])-r)/48)
   const y1=Math.floor((Math.max(s.a[1],s.b[1],old.a[1],old.b[1])+r)/48)
   for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
     const cell=x+y*1024
     if(!bins.has(cell))bins.set(cell,[])
     bins.get(cell).push(i)
   }
 }
 return bins
}
function measure(model,q,hair,previous,report,route){
 const bodies=shapes(model,q),cells=grid(bodies,previous?.bodies)
 const points=hair.map(pin=>pin(q)),flow=[],load=[]
 const guard=route?order.advance(q,order.overlap(model,q,points,bodies,cells),route.current):q.curlOrder
 if(route)route.current=guard
 for(let i=0;i<points.length;i++){
   const [x,y]=points[i],uv=nodes[i],z=uv[5]/255
   const dx=previous?x-previous.points[i][0]:0,dy=previous?y-previous.points[i][1]:0
   const list=cells.get(Math.floor(x/48)+Math.floor(y/48)*1024)
   let sum=0,peak=0,hx=0,hy=0
   const hits=report&&new Map()
   if(list)for(const k of list){
     const shape=bodies[k]
     const hit=contact(x,y,uv[4],z,shape,previous?.bodies[k],dx,dy,i,guard)
     if(!hit)continue
     const w=hit.load*uv[6]/255
     const f=w*w,sign=uv[0]<240?-1:1
     // Slide along the object, drag in its direction of travel and
     // lift when a hand passes behind the curl. Do not move the hand.
     const lift=2.5+4.5*ease((hit.depth-z+.14)/.28)
     const drag=9/Math.sqrt(.74+hit.vx*hit.vx+hit.vy*hit.vy)
     hx+=f*(sign*3.4+hit.nx*11+hit.vx*drag)
     hy+=f*(-lift+hit.ny*8+hit.vy*drag)
     sum+=f;peak=Math.max(peak,w)
     if(hits&&w>.055){
       const name=shape.side+shape.type
       if(!hits.has(name)||hits.get(name).load<w)hits.set(name,{id:i,side:shape.side,
         type:shape.type,digit:shape.digit,segment:shape.segment,load:w,depth:hit.depth,
         strandDepth:z,depthGap:hit.depthGap,gap:hit.gap})
     }
   }
   if(hits)for(const item of hits.values())report.push(item)
   const k=peak/(sum+1e-7)
   flow.push(hx*k,hy*k)
   load.push(peak)
 }
 return {flow,load,bodies,points}
}
const api={bind,nodes,shapes,contact,measure}
if(node)module.exports=api
else global.QigongCurlContact=api
})(globalThis)
