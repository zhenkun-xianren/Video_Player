// node tests/timing.cjs 8779. Requires playwright-core and Chrome. Samples visuals, not display FPS.
const {chromium}=require('playwright-core');
(async()=>{
 const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,args:['--mute-audio']});
 try{
 const p=await browser.newPage({viewport:{width:1380,height:865}});
 const w=ms=>p.waitForTimeout(ms);
 await p.goto('http://127.0.0.1:'+(process.argv[2]||8779)+'/');
 await p.waitForFunction(()=>window.companion?.inspect().frames>3);await w(1200);
 await p.click('#scene-tab');await p.getByRole('button',{name:'冬装',exact:true}).click();await w(1150);
 const results=await p.evaluate(async()=>{
 const el=document.querySelector('#canvas');const monitor=document.createElement("canvas");monitor.width=160;monitor.height=220;let g=monitor.getContext("2d",{willReadFrequently:true});let prev,steps=[],times=[],label,seg={},stat=[],last,meta;
 const watch=t=>{g.drawImage(el,120,78,480,638,0,0,160,220);
 let d=g.getImageData(0,0,160,220).data,delta=0;if(prev){for(let i=0;i<d.length;i+=4)delta+=Math.abs(d[i]-prev[i]);steps.push(delta/(d.length/4));times.push(t-last);seg[label]?.push(steps.at(-1))}last=t;prev=d};
 const frame=()=>new Promise(ok=>requestAnimationFrame(t=>{watch(t);ok()}));
 const pick=async(n,delay)=>{label=n;seg[n]=[];document.querySelectorAll('#choices button').forEach(b=>{if(b.textContent===n)b.click()});
 const end=performance.now()+delay;do{await frame()}while(performance.now()<end);stat.push(window.companion.inspect())};
 for(const n of ['抱紧双臂','搓手取暖','接雪花','冬装','夏装','扇风','喝水','睡衣','闭眼入睡','日常装','挥手','倾听','思考','点头','害羞','开心','摊手','指向','双手讲解','手放胸前'])await pick(n,680);
 const top=v=>Math.round(v*100)/100;
 return {fps:top(1000*times.length/times.reduce((s,v)=>s+v,0)),n:times.length,peaks:Object.fromEntries(Object.entries(seg).map(([k,l])=>[k,top(Math.max(...l))])),max:top(Math.max(...steps)),staticFrames:steps.filter(v=>v<.04).length,details:stat};
 });console.log(JSON.stringify({...results,details:undefined}));
 }finally{await browser.close()}
})();
