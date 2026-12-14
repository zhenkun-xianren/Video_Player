// Browser regression: node tests/motion.cjs 8779 (requires playwright-core and Chrome).
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
(async()=>{
  const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,args:['--mute-audio']});
  try{
    const p=await browser.newPage();
    await p.goto('http://127.0.0.1:'+(process.argv[2]||8779)+'/api/health');
    const result=await p.evaluate(async()=>{
      const {stage,previews,sample}=await import('/stage.js');
      const canvas=document.createElement('canvas');
      canvas.width=720;canvas.height=1080;
      document.body.replaceChildren(canvas);
      let now=0,n=0;
      let callbacks=new Map(),nextId=0;
      window.requestAnimationFrame=fn=>{callbacks.set(++nextId,fn);return nextId};
      window.cancelAnimationFrame=id=>callbacks.delete(id);
      function tick(time){
        const pending=[...callbacks.values()];callbacks.clear();
        for(const cb of pending)cb(time);
      }
      const actor=await stage(canvas);
      const advance=count=>{
        for(let i=0;i<count;i++){
          tick(now+=1000/60);n++;
          const state=actor.inspect();
          if(state.outfit==='normal'&&(state.blending||state.rendering!=='program5-v19'))
            throw Error('Daily costume was composited or replaced at '+n);
          if(!Number.isInteger(state.clip.frame)||state.clip.frame<1||state.clip.frame>30||
              (state.outfit!=='normal'&&(state.joints.left.some(x=>!Number.isFinite(x))||state.joints.right.some(x=>!Number.isFinite(x)))))
            throw Error('Invalid motion at '+n);
        }
      };
      const picks=previews.flatMap(([,list])=>list);
      for(let i=0;i<100;i++){
        actor.show({...sample(picks[(i*17)%picks.length]),restart:true});
        if(i%5===0)actor.camera(i%10?'half':'full');
        advance(1+i%9);
      }
      const act=(outfit,action)=>actor.show({outfit,action,background:'day',sky:'day',effect:'clear'});
      for(const a of ['wave','listen','think','laugh','shy','nodTwice','speakBoth','speakChest','speakPoint']){
        act('normal',a);advance(8);act('normal','think');advance(4);act('normal','idle');advance(165);
        if(actor.inspect().clip.base!=='idle'||actor.inspect().clip.frame!==1)throw Error('Did not reach idle after '+a);
      }
      for(const action of ['idle','stretch','eyes','comfort','yawn','drowsy','wind','snow','umbrella','tummy']){
        actor.show({outfit:'normal',background:'rain',sky:'day',effect:'rain',action});
        advance(12);
      }
      act('normal','idle');advance(150);
      actor.camera('full');
      actor.show({outfit:'normal',action:'speak',speaking:true,sky:'day',background:'day'});
      advance(40);
      const gesture=actor.inspect().clip.speechVariant;
      if(gesture!=='speak')throw Error('Not program 5 clip 4');
      for(let i=0;i<12;i++){
        advance(22);
        if(actor.inspect().clip.camera!==1||gesture!==actor.inspect().clip.speechVariant)throw Error('Changed gesture mid-turn');
      }
      act('winter','speak');advance(100);
      let largest=0;
      for(let i=0;i<210;i++){
        actor.audio(()=>i%90<16?.45:0);
        const prev=actor.inspect().joints.left[1];
        advance(1);
        largest=Math.max(largest,Math.abs(actor.inspect().joints.left[1]-prev));
        if(actor.inspect().pose!=='talk1')throw Error('Arm moved to idle during a pause');
      }
      act('pajamas','bed');advance(225);
      const slept=actor.inspect().pose==='warm7';
      act('summer','listen');advance(58);
      const end=actor.inspect();
      // Simulate delayed frame callbacks while speech, weather and UI are busy.
      act('pajamas','bed');
      for(let i=0;i<18;i++)tick(now+=200);
      const slow=actor.inspect();
      if(slow.pose!=='warm7'||slow.resolution!==1)throw Error('Slow frames held back sleep or adaptive rendering '+JSON.stringify(slow));
      act('normal','idle');advance(170);
      if(actor.inspect().resolution!==1.5)throw Error('Resolution did not recover');
      return {frames:n,largest,slept,action:end.action,blending:end.blending,slowSleep:slow.pose};
    });
    console.log(result);
    assert(result.slept&&result.action==='listen'&&!result.blending&&result.largest<2);
  }finally{await browser.close()}
})();
