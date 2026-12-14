// Offline animation packer. Node 22, @napi-rs/canvas, Python with OpenCV and NumPy.
// From the desktop app folder: node tests/build-night.cjs <temporary vector folder>
// Only new supplemental strips are written. The original motion sheets stay intact.
const fs=require('node:fs'),path=require('node:path');
const {pathToFileURL}=require('node:url');
const {spawnSync}=require('node:child_process');
const canvas=require('@napi-rs/canvas');
const W=320,H=480,N=W*H,perSheet=30;
globalThis.window=globalThis;
async function build(){
  const root=path.join(__dirname,'..'), motion=path.join(root,'motion');
  const dir=path.resolve(process.argv[2]);
  fs.mkdirSync(dir,{recursive:true});
  const {nightIntervals}=await import(pathToFileURL(path.join(root,'sprite-avatar.js')));
  const plan=nightIntervals();
  fs.writeFileSync(path.join(dir,'plan.json'),JSON.stringify(plan));
  const total=plan.at(-1).start+plan.at(-1).steps-1;
  console.log(plan.length,'paths',total,'inbetweens');
  if(!process.argv.includes('--pack-only')){
    const result=spawnSync(process.env.PYTHON||'python',['-B',path.join(__dirname,'night-vectors.py'),dir],{cwd:motion,stdio:'inherit',windowsHide:true});
    if(result.status!==0)throw Error('Motion analysis failed');
  }
  if(process.argv.includes('--measure-only'))return;
  const sheets=new Map(), crop=canvas.createCanvas(W,H).getContext('2d');
  async function cell([name,x,y]){
    if(!sheets.has(name))sheets.set(name,await canvas.loadImage(path.join(motion,name)));
    crop.clearRect(0,0,W,H);
    crop.drawImage(sheets.get(name),x,y,W,H,0,0,W,H);
    const bytes=crop.getImageData(0,0,W,H).data;
    const a=new Float32Array(4*N);
    for(let i=0;i<bytes.length;i+=4){
      const alpha=bytes[i+3]/255;
      for(let j=0;j<3;j++)a[i+j]=bytes[i+j]*alpha;
      a[i+3]=bytes[i+3];
    }
    return a;
  }
  const output=canvas.createCanvas(6*W,5*H),out=output.getContext('2d');
  const tile=out.createImageData(W,H);
  for(const [i,p] of plan.entries()){
    const bytes=fs.readFileSync(path.join(dir,String(i).padStart(3,'0')+'.bin'));
    if(bytes.length!==N*8)throw Error('Invalid vector data');
    const vec=new Int16Array(bytes.buffer,bytes.byteOffset,N*4);
    const a=await cell(p.from),b=await cell(p.to);
    for(let k=1;k<p.steps;k++){
      const index=p.start+k-1, local=index%perSheet;
      const t=k/p.steps;
      between(a,b,vec,t,tile.data);
      out.putImageData(tile,(local%6)*W,Math.floor(local/6)*H);
      if(local===perSheet-1||index===total-1){
        const name='transition-night-'+String.fromCharCode(97+Math.floor(index/perSheet))+'.png';
        const png=await output.encode('png');
        fs.writeFileSync(path.join(motion,name),png);
        out.clearRect(0,0,6*W,5*H);
      }
    }
  }
  console.log('Finished',Math.ceil(total/perSheet),'atlases');
}

// Sample one moving surface, in premultiplied color so transparent hair and
// finger contours never inherit the matte. Use both directions of motion.
function read(a,x,y,v){
  x=Math.min(W-1.001,Math.max(0,x));
  y=Math.min(H-1.001,Math.max(0,y));
  const u=x|0,w=y|0,dx=x-u,dy=y-w,j=(w*W+u)*4;
  const tl=(1-dx)*(1-dy),tr=dx*(1-dy),bl=(1-dx)*dy,br=dx*dy;
  for(let c=0;c<4;c++){
    const i=j+c;
    v[c]=a[i]*tl+a[i+4]*tr+a[i+W*4]*bl+a[i+W*4+4]*br;
  }
}
function address(x,y){
  return 2*(Math.max(0,Math.min(H-1,(y+.5)|0))*W+Math.max(0,Math.min(W-1,(x+.5)|0)));
}
function between(a,b,flow,t,out){
  const l=new Float32Array(4),r=new Float32Array(4);
  const u=1-t;
  for(let k=0;k<N;k++){
    const x=k%W,y=(k/W)|0;
    const j=4*k;
    let i=2*k,h=i+2*N;
    let dx=(u*flow[i]-t*flow[h])/64,dy=(u*flow[i+1]-t*flow[h+1])/64;
    for(let pass=0;pass<3;pass++){
      i=address(x-t*dx,y-t*dy);
      h=address(x+u*dx,y+u*dy)+2*N;
      dx=dx*.35+.65*(u*flow[i]-t*flow[h])/64;
      dy=dy*.35+.65*(u*flow[i+1]-t*flow[h+1])/64;
    }
    read(a,x-t*dx,y-t*dy,l);
    read(b,x+u*dx,y+u*dy,r);
    // Forward/backward disagreement detects pixels hiding behind a hand
    // or appearing as the arm moves. Prefer a single visible contour there.
    const disagreement=Math.abs(flow[i]+flow[h])+Math.abs(flow[i+1]+flow[h+1]);
    const diff=Math.max(Math.abs(r[3]-l[3]),Math.abs(r[0]-l[0]),Math.abs(r[1]-l[1]),Math.abs(r[2]-l[2]));
    const occluded=Math.min(1,Math.max(0,(diff-22)/65+disagreement/480));
    const w=t+occluded*((t<.5?0:1)-t);
    const alpha=l[3]+w*(r[3]-l[3]);
    out[j+3]=alpha;
    const scale=alpha>0?255/alpha:0;
    for(let c=0;c<3;c++)out[j+c]=(l[c]+w*(r[c]-l[c]))*scale;
  }
}
build().catch(e=>{console.error(e);process.exitCode=1});
