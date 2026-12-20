// Rebuild only when the Daily-B-v3 source layers or curl paths change.
// Read original coverage. Store material coordinates, never screen positions.
const fs=require('node:fs'),path=require('node:path')
const {createCanvas,loadImage}=require('@napi-rs/canvas')
const {dir}=require('./b-assets.cjs'),depth=require('./hair-depth.js')
const roots=[
 [142,114,-1,24],[132,148,0,22],[146,187,1,18],
 [98,151,0,20],[76,190,3,17],[91,228,4,14],[42,195,4,15],
 [322,121,-1,24],[312,158,7,22],[304,184,8,20],
 [329,209,9,17],[359,215,10,16],[377,176,7,20],
 [386,196,12,18],[388,242,11,15],[379,264,14,13]
]
async function profile(){
 const info=JSON.parse(fs.readFileSync(path.join(dir,'model.json')))
 const read=key=>loadImage(path.join(dir,key+'.png'))
 const head=await read('head')
 const {width:w,height:h}=head,g=createCanvas(w,h).getContext('2d')
 g.drawImage(head,0,0)
 const image=g.getImageData(0,0,w,h).data
 const field=depth.atlas(head).getContext('2d').getImageData(0,0,w,h).data
 const idx=(x,y)=>4*(2*(y+14)*w+2*x)
 const nodes=[]
 function add(x,y,parent,frequency,r,lock=-1){
   const i=idx(x,y)
   if(image[i+3]<215)throw Error('empty hair '+x+','+y)
   nodes.push([x,y,parent,frequency,r,field[i],field[i+3],lock])
 }
 roots.forEach(([x,y,p,f])=>add(x,y,p,f,9))
 // Fit points to visible pigment within each guide. Never bind to a
 // transparent space just because it is inside the curl's bounding box.
 for(const [id,[,,points]]of depth.locks.entries()){
   let prior=-1
   for(let k=1;k<points.length;k++){
     const [x,y,r]=points[k-1],[u,v,s]=points[k]
     const count=Math.ceil(Math.hypot(u-x,v-y)/22)
     for(let j=1;j<=count;j++){
       const a=(x+(u-x)*j/count)/2,b=(y+(v-y)*j/count)/2-14
       const radius=Math.max(3,Math.round((r+(s-r)*j/count)/2))
       let best=Infinity,found
       for(let dx=-4;dx<=4;dx++)for(let dy=-4;dy<=4;dy++){
         const X=Math.round(a)+dx,Y=Math.round(b)+dy,i=idx(X,Y)
         if(field[i+3]<180)continue
         let opacity=0
         for(let m=-2;m<=2;m++)for(let n=-2;n<=2;n++)opacity+=image[i+4*(m*w+n)+3]
         if(opacity<25*230)continue
         const score=(X-a)**2+(Y-b)**2+.023*field[i]
         if(score<best){best=score;found=[X,Y]}
       }
       if(!found)continue
       const [X,Y]=found
       if(prior>=0&&Math.hypot(X-nodes[prior][0],Y-nodes[prior][1])<10)continue
       if(prior<0){
         prior=roots.map(([x,y])=>(x-X)**2+(y-Y)**2).reduce((a,x,k,t)=>x<t[a]?k:a,0)
       }
       add(X,Y,prior,Math.round(23-8*k/(points.length-1)),radius,id)
       prior=nodes.length-1
     }
   }
 }
 // Subdivide exposed gaps until even a fingertip can reach the visible
 // centre line. Work on actual pigment, not the empty core of each loop.
 for(const [id,[,,line]]of depth.locks.entries()){
   for(let j=1;j<line.length;j++){
     const [a,b]=line[j-1],[c,d]=line[j]
     const n=Math.ceil(Math.hypot(c-a,d-b))
     for(let k=0;k<=n;k++){
       const x=Math.round(a+(c-a)*k/n),y=Math.round(b+(d-b)*k/n)
       const o=4*(y*w+x),z=field[o]
       if(field[o+3]<180)continue
       const gap=(row,X,Y)=>Math.hypot(X-row[0],Y-row[1])-row[4]
       const X=x/2,Y=y/2-14
       if(nodes.some(row=>Math.abs(row[5]-z)<36&&gap(row,X,Y)<.25))continue
       let best=Infinity,found
       for(let u=Math.round(X)-3;u<=Math.round(X)+3;u++)
         for(let v=Math.round(Y)-3;v<=Math.round(Y)+3;v++){
           const index=idx(u,v)
           if(field[index+3]<180||Math.abs(field[index]-z)>35)continue
           let alpha=0
           for(let m=-2;m<=2;m++)for(let p=-2;p<=2;p++)alpha+=image[index+4*(m*w+p)+3]
           const score=(u-X)**2+(v-Y)**2+.03*Math.abs(field[index]-z)
           if(alpha>25*225&&score<best){found=[u,v];best=score}
         }
       // At hairline tips a 5 x 5 neighborhood often spans both sides
       // of the silhouette. Bind only to the opaque centre pixel there.
       let radius=3
       if(!found){
         if(image[o+3]<=220)continue
         radius=1.5
         found=[X,Y]
       }
       const parent=nodes.map(row=>row[7]===id?Math.hypot(row[0]-X,row[1]-Y):Infinity)
         .reduce((a,x,k,t)=>x<t[a]?k:a,0)
       add(...found,parent,nodes[parent][3],radius,id)
     }
   }
 }
 const parts={}
 for(const key of ['underR','sleeveR','underL','sleeveL']){
   const [x,y,w,h]=info.layers[key].box
   const ctx=createCanvas(w,h).getContext('2d')
   ctx.drawImage(await read(key),0,0,w,h)
   const pix=ctx.getImageData(0,0,w,h).data
   const d=new Float32Array(w*h)
   for(let i=0;i<d.length;i++)d[i]=pix[i*4+3]>165?Infinity:0
   for(const sign of [1,-1])for(let j=1;j<h-1;j++)for(let i=1;i<w-1;i++){
     const k=sign===1?j*w+i:d.length-1-j*w-i
     d[k]=Math.min(d[k],1+d[k-sign],1+d[k-w*sign],
       Math.SQRT2+Math.min(d[k-(w-1)*sign],d[k-(w+1)*sign]))
   }
   // A covering of inscribed disks resolves both scalloped cuff edges
   // and the bulge of the fabric, including the upper sleeve.
   const disks=parts[key]=[]
   const candidates=[]
   for(let i=0;i<d.length;i++)if(d[i]>2.8)candidates.push([x+i%w+.5,y+Math.floor(i/w)+.5,Math.round(d[i]*.94)])
   candidates.sort((a,b)=>b[2]-a[2])
   for(const [a,b,r]of candidates){
     if(disks.some(([u,v,s])=>Math.hypot(a-u,b-v)<s*.83+1.6))continue
     const cuff=key==='sleeveR'?b<227:key==='sleeveL'?a+b>674:false
     disks.push([a,b,r,cuff?'cuff':key.startsWith('under')?'upper':'arm'])
   }
 }
 return {nodes,parts}
}
module.exports=profile
if(require.main===module)profile().then(data=>{
 const content=JSON.stringify(data,null,2).replace(/\[\n +([-0-9., "\na-z]+?)\n +\]/g,(_,v)=>'['+v.replace(/,\n +/g,', ')+']')
 fs.writeFileSync(path.join(__dirname,'curl-map.json'),content+'\n')
 console.log(data.nodes.length,Object.values(data.parts).map(a=>a.length))
})
