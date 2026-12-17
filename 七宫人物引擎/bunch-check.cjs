// Measure two neighbouring interior locks with the seven accent strands
// absent. Compare with the same UV points on the original continuous mesh.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const skin=require('./skin.js'),{parts}=require('./bunches.js'),{read,root}=require('./local.cjs')
const {createCanvas}=require('@napi-rs/canvas')
const area=([x,y],[a,b],[u,v])=>(a-x)*(v-y)-(b-y)*(u-x)
const span=a=>Math.max(...a)-Math.min(...a)
const distance=([x,y],[a,b])=>Math.hypot(a-x,b-y)
async function main(){
 const {ctl,meta,imgs,rig}=await read()
 const {model,images}=skin.bundle(meta,imgs)
 const anchors={arcR:[146,121],rollR:[160,124],cheekR:[187,124],arcL:[345,116],
   rollL:[331,119],cheekL:[306,114],coilR:[120,184],loopL:[388,178],coilL:[377,223]}
 const report={locks:parts.length,samples:0,triangles:0,minRatio:1,maxRatio:1,maxStep:0,pairs:{}}
 const pieces=parts.map(({id,box})=>{
   const pt=anchors[id],surface=images[id]
   const x=Math.round((pt[0]-box[0])*1.5),y=Math.round((pt[1]-box[1])*1.5)
   assert(surface.getContext('2d').getImageData(x,y,1,1).data[3]>190,'empty anchor '+id)
   const {verts,tri}=skin.mesh(model,id)
   report.triangles+=tri.length
   for(const [,,weights]of verts)assert(Math.abs(1-weights.reduce((s,[,w])=>s+w,0))<1e-7)
   const rest=tri.map(([a,b,c])=>area(verts[a],verts[b],verts[c]))
   return {id,verts,tri,rest,pin:skin.pin(model,id,pt),base:skin.pin(meta,'head',pt),trace:[],reference:[]}
 })
 function check(q,trace){
   report.samples++
   for(const layer of pieces){
     const {verts,tri,rest}=layer
     const pts=verts.map(v=>skin.bind(v,q))
     for(let j=0;j<tri.length;j++){
       const [i,k,n]=tri[j],ratio=area(pts[i],pts[k],pts[n])/rest[j]
       if(ratio<report.minRatio)report.minRatio=ratio
       if(ratio>report.maxRatio)report.maxRatio=ratio
       if(!Number.isFinite(ratio)||ratio<.045||ratio>3)throw Error(layer.id+' invalid triangle '+j+' area '+ratio)
     }
     if(trace){
       const point=layer.pin(q)
       if(layer.trace.length)report.maxStep=Math.max(report.maxStep,distance(point,layer.trace.at(-1)))
       layer.trace.push(point)
       layer.reference.push(layer.base(q))
     }
   }
 }
 for(const wind of [1,1.8]){
   for(let i=0;i<=960;i++){
     const t=i/60,p=ctl.decorate(ctl.pose('demo',t),t,{wind})
     check(rig.solve(meta,p),wind===1)
   }
 }
 for(const [a,b]of [['arcR','rollR'],['arcL','rollL'],['rollR','cheekR'],['rollL','cheekL'],['coilL','loopL']]){
   const first=pieces.find(p=>p.id===a),second=pieces.find(p=>p.id===b)
   const measure=field=>span(first[field].map((p,i)=>distance(p,second[field][i])))
   const before=measure('reference'),after=measure('trace')
   report.pairs[a+' / '+b]={before,after}
   assert(after>5&&after<25,'curl excursion '+a)
   if(a.startsWith('arc'))assert(after>before*3,'interior locks remain coupled')
 }
 // Confirm the UV coverage of the neutral paint after partitioning.
 const {width,height}=imgs.head
 const canvas=createCanvas(width,height),g=canvas.getContext('2d')
 g.drawImage(imgs.head,0,0)
 const ref=g.getImageData(0,0,width,height).data
 g.clearRect(0,0,width,height);g.scale(1.5,1.5);g.translate(-60,-12)
 g.drawImage(images.head,...model.layers.head.box)
 for(const part of parts)g.drawImage(images[part.id],...part.box)
 const rest=g.getImageData(0,0,width,height).data
 let missed=0,opaque=0
 for(let i=3;i<rest.length;i+=4)if(ref[i]>=110){
   opaque++;if(rest[i]<110)missed++
 }
 report.sourceCoverage=1-missed/opaque
 assert(report.sourceCoverage>.9995&&report.maxStep<4)
 console.log(report)
 const dir=path.join(root,'Reports',require('./package.json').version)
 fs.mkdirSync(dir,{recursive:true})
 fs.writeFileSync(path.join(dir,'bunch-check.json'),JSON.stringify(report,null,2)+'\n')
}
main().catch(e=>{console.error(e);process.exitCode=1})
