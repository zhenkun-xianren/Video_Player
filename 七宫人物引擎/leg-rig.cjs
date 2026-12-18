// Bind the two independent leg surfaces to the original program 5 atlas.
// Each station is [y, bind left, bind right, source u0, source u1].
// Where the far stocking was occluded, continue its UVs with a narrow
// strip of the same stocking. Shoes and bows use rigid 1:1 atlas regions.
const rows={
 R:[
 [370,204,261,205,259],[382,203,260,206,259],[400,206,256,211,259],
 [412,208,253,216,259],[425,210,251,220,260],[440,213,248,226,260.5],
 [457,216,246,230,261],[471,216,246,231,262],[488,214,246,230,264],
 [507,211,246,230,269],[524,210,245,232,273],[540,207,240,236,273],
 [550,207,238,241,274],[558,208,237,244,274],[570,208,234,249,275],
 [584,208,232,254,277],[598,208.5,230,259,280],[612,209,230,262,283]
 ],
 L:[
 [377,246,300,260,295],[395,246,296,261,293],[412,247,290,261,289],
 [427,248,287,262,284],[442,249,283,262,279],[459,250,281,263,275],
 [473,250,280,263,269],[488,248,281,228,263],[508,248,283,218,255],
 [524,249,284,214,250],[539,254,287,213,240],[550,257,287,211,240],
 [558,259,287,211,239],[568,262,287,210,235],[580,264,287,207,230],
 [594,265,287,204,226],[610,264,286,197,221]
 ]}
function section(table,y){
 let i=1
 while(i<table.length-1&&table[i][0]<y)i++
 const a=table[i-1],b=table[i],t=Math.max(0,Math.min(1,(y-a[0])/(b[0]-a[0])))
 return a.map((v,j)=>v+(b[j]-v)*t)
}
const smooth=x=>(x=Math.max(0,Math.min(1,x)),x*x*(3-2*x))
function bindLegs(layer,atlas,K){
 const {createCanvas}=require('@napi-rs/canvas')
 const src=createCanvas(480*K,720*K),g=src.getContext('2d')
 g.imageSmoothingQuality='high'
 g.drawImage(atlas,0,0,320,480,0,0,480*K,720*K)
 const pixels=g.getImageData(0,0,src.width,src.height).data
 for(const side of ['L','R']){
   const front=side==='R',ox=front?168:224,oy=364,w=112,h=352
   const shift=front?-54:66
   layer('leg'+side,[ox,oy,w,h],(_,p)=>{
     const data=p.createImageData(w*K,h*K)
     for(let j=0;j<data.height;j++){
       const y=oy+(j+.5)/K
       if(y<rows[side][0][0])continue
       const [,a,b,u,v]=section(rows[side],y)
       for(let i=0;i<data.width;i++){
         const x=ox+(i+.5)/K,f=(x-a)/(b-a)
         const shoe=front?smooth((y-606)/12):smooth((y-599)/15)
         const limit=y<564?241.5:242.7
         const mid=u+(v-u)*(.07+.86*Math.max(0,Math.min(1,f)))
         const sample=mid+(x-shift-mid)*shoe
         if(shoe>.1&&(front?sample<limit:sample>limit))continue
         const edge=Math.min(x-a,b-x)
         const coverage=shoe>.99?1:smooth((edge+1.05+shoe*shoe*2)/2.1)
         if(!coverage)continue
         const sx=Math.floor(sample*K-.5),frac=sample*K-.5-sx
         const sy=Math.max(Math.floor((front?383:392)*K),j+oy*K)
         const off=4*(sy*src.width+sx),idx=4*(j*data.width+i)
         const hidden=front?0:smooth((y-438)/22)*(1-smooth((y-546)/13))
         const nearX=237+Math.max(0,Math.min(1,f))*19+Math.max(y-495,0)*.13
         const near=4*(sy*src.width+Math.floor(nearX*K))
         const shade=(1-.19*(1-smooth(edge/2.4))*(1-shoe))*(1-.042*hidden)
         for(let k=0;k<4;k++){
           const value=pixels[off+k]*(1-frac)+pixels[off+k+4]*frac
           data.data[idx+k]=(value+(pixels[near+k]-value)*hidden)*(k===3?coverage:shade)
         }
       }
     }
     p.putImageData(data,0,0)
   })
 }
}
module.exports={bindLegs}
