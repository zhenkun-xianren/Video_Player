// Simulate UI events without requesting a microphone, a model or TTS.
const assert=require('node:assert/strict');
const fs=require('node:fs');
globalThis.window=globalThis;
globalThis.location=new URL('http://127.0.0.1:8779/#outfit=normal');
globalThis.history={replaceState(){}};
globalThis.addEventListener=()=>{};
globalThis.getComputedStyle=()=>({fontSize:'14px'});
globalThis.setInterval=()=>0;const timeouts=[];globalThis.setTimeout=(fn,t)=>{timeouts.push({fn,t});return timeouts.length};
globalThis.fetch=async()=>({ok:true,json:async()=>({scene:{background:'day',outfit:'normal'},now:new Date().toISOString(),state:'offline'})});
function el(){
  return {hidden:false,clientWidth:420,style:{},dataset:{},classList:{toggle(){},remove(){},add(){}},textContent:'',setAttribute(k,v){this[k]=v},append(){},replaceChildren(){},querySelector:()=>el()};
}
const cameras=['full','half'].map(camera=>({...el(),dataset:{camera}}));
const elements={};
globalThis.document={createElement:el,getElementById:id=>elements[id]??=el(),addEventListener(){},querySelectorAll:key=>key==='[data-camera]'?cameras:[]};
globalThis.AudioContext=class {
  resume(){return Promise.resolve()}
  createAnalyser(){return {connect(){}}}
};
const app=fs.readFileSync('app.js','utf8').replace(/^import .+$/gm,'');
const calls=[],lenses=[];
let stops=0;
const mock={show:s=>calls.push(s),endSpeech(){stops++},audio(){},camera:mode=>lenses.push(mode)};
const simulate=`
  voice.checked=true;prepare();
  for (const [first,expected] of [['speak','speak'],['speakPoint','speak'],['speakChest','speak'],['speakBoth','speak'],['wave','greet'],['laugh','laugh'],['nodTwice','nod']]){
    const ctx=turn={user:'七宫你好',voice:true,controller:new AbortController(),id:'1'};
    const start=calls.length;
    process(ctx,{event:'transcript',text:ctx.user});
    for(const a of [first,'wave','speak','shy','snow','speakBoth']){
      const motion={...real,action:a};
      process(ctx,{event:'text',text:a,motion});
      await playback.onStart(a,1,motion);
      for(let i=0;i<3;i++)await playback.onStart('',.2,motion);
      assert.equal($('caption').textContent,a);
      await refresh();
    }
    ctx.hadAudio=true;process(ctx,{event:'done',text:'回答完成'});
    assert.deepEqual(calls.slice(start).map(x=>x.action),['think',expected]);
    assert.equal(calls.slice(start).filter(x=>x.speaking).length,1);
    assert.equal(timers.at(-1).t,480);timers.at(-1).fn();
    assert.equal(calls.at(-1).action,'idle');
  }
  assert.deepEqual(lenses,['full']);
  cameras[1].onclick();
  showActor({...dressed(),outfit:'winter',action:'rub'});
  showActor(dressed());
  assert.deepEqual(lenses.slice(-3),['half','full','half']);
  const ctx2=turn={user:'哈哈',voice:false,id:'2'};
  showActor(dressed('think'));
  process(ctx2,{event:'text',text:'哈哈',motion:{...real,action:'laugh'}});
  process(ctx2,{event:'done',text:'哈哈'});
  assert.equal(calls.at(-1).action,'laugh');
  console.log('Passed 7 x 24 packets, captions, timers, weather refresh, text, camera',lenses);
`;
const AsyncFunction=Object.getPrototypeOf(async()=>{}).constructor;
new AsyncFunction("stage","previews","asleep","Microphone","assert","calls","lenses","timers",app+simulate)(async()=>mock,[['scenes',[]]],{},class {},assert,calls,lenses,timeouts).then(()=>assert.equal(stops,7)).catch(e=>{console.error(e);process.exitCode=1});
