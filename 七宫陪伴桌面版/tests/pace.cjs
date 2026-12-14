// Regenerate the timing table for sprite-avatar.js with Node and pngjs.
// Reads the atlas pixels only. Run from the desktop application directory.
const {PNG}=require('pngjs'),fs=require('node:fs');
global.window={};require(process.cwd()+'/motion/clips.js');
const c=window.motionClips, stats={};
for(const clip of [...Object.values(c.actions), ...Object.values(c.entries),
             ...c.shortcuts.map(x=>x.clip), ...Object.values(c.speech).map(s=>s.clip)]){
  const name=clip.file.split('/').pop();
  const {data,width}=PNG.sync.read(fs.readFileSync('motion/'+name));
  const src=n=>n%clip.columns*320+Math.floor(n/clip.columns)*480*width;
  const deltas=[];
  for(let i=1;i<clip.delays.length;i++){
    let sum=0;
    // Sample upper body, including alpha movement; ignore transparent RGB.
    for(let y=0;y<300;y+=2)for(let x=0;x<320;x+=2){
      const p=(src(i)+y*width+x)*4,q=(src(i-1)+y*width+x)*4;
      const a=data[p+3],b=data[q+3];
      sum+=Math.abs((data[p+1]-142)*a-(data[q+1]-142)*b)/255+.15*Math.abs(a-b);
    }
    deltas.push(Math.round(sum/2400));
  }
  stats[name.slice(0,-4)]=deltas;
}
console.log(JSON.stringify(stats,null,2));
