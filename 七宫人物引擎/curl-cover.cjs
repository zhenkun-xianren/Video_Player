// Conservative material-space bounds for every visible texel. Keep
// secondary strands even where two strokes share the same simulation pin.
const {dir}=require('./b-assets.cjs'),{loadImage}=require('@napi-rs/canvas')
const {nodes}=require('./curl-map.json'),depth=require('./hair-depth.js')
const path=require('node:path'),fs=require('node:fs')
async function build(){
 const img=await loadImage(path.join(dir,'head.png'))
 const {owner,a}=depth.partition(img)
 const {width:w,height:h}=img
 const pins=nodes.map(([x,y])=>[x,y]),shapes=pins.map(()=>({}))
 const labels=nodes.map(([x,y])=>owner[Math.floor((y+14)*h/340)*w+Math.floor(x*w/464)])
 for(let i=0;i<owner.length;i++){
   if(a[i*4+3]<15)continue
   const u=(i%w+.5)*464/w,v=(Math.floor(i/w)+.5)*340/h-14
   let pin=-1,min=100
   for(let j=0;j<pins.length;j++){
     const x=pins[j][0]-u,y=pins[j][1]-v,d=x*x+y*y
     if(d<min){min=d;pin=j}
   }
   if(pin<0){
     pin=pins.length;pins.push([u,v]);shapes.push({});min=0
   }
   const k=owner[i],r=1+Math.ceil(Math.sqrt(min))
   shapes[pin][k]=Math.max(r,shapes[pin][k]||0)
 }
 const bounds=shapes.map(r=>Object.entries(r).flatMap(([id,d])=>[1<<Number(id),d]))
 return {labels,extra:pins.slice(nodes.length),bounds}
}
module.exports=build
if(require.main===module)build().then(data=>{
 fs.writeFileSync(path.join(__dirname,'curl-cover.json'),JSON.stringify(data)+'\n')
 console.log(data.labels.length,data.extra.length,data.bounds.length)
})