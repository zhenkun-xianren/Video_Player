// Desktop-only browser check. Uses local text commands and never enables the microphone.
// Run node tests/goodnight.cjs 8779 with playwright-core and Chrome. Add --voice for local TTS.
const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
const base='http://127.0.0.1:'+(process.argv[2]||8779)+'/';
const voice=process.argv.includes('--voice');
(async()=>{
  const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,args:['--mute-audio']});
  try{
    const page=await browser.newPage({viewport:{width:1366,height:880}});
    const errors=[],supplemental=[];
    page.on('request',r=>{if(r.url().includes('/motion/transition-night-'))supplemental.push(r.url())});
    page.on('pageerror',e=>errors.push(e.message));
    const check=fn=>page.waitForFunction(fn,null,{timeout:voice?60000:13000});
    const state=()=>page.evaluate(()=>window.companion.inspect());
    const say=async s=>{
      await page.locator('#input').fill(s);
      await page.locator('#chat-form').evaluate(form=>form.requestSubmit());
    };
    await page.goto(base+'#outfit=normal&background=rain');
    await check(()=>window.companion&&companion.inspect().background==='rain');
    if(!voice)await page.locator('#voice').evaluate(el=>{el.checked=false;el.dispatchEvent(new Event('change'))});
    // Record every change of native source frame in the actual browser.
    await page.evaluate(()=>{
      const trace=window.farewellFrames=[];
      const watch=()=>{
        const s=window.companion.inspect().clip;
        if(s.night&&s.index!==trace.at(-1))trace.push(s.index);
        if(s.night!=='sleep')requestAnimationFrame(watch);
      };
      requestAnimationFrame(watch);
    });
    await page.locator('.prompts').getByText('晚安',{exact:true}).click();
    await check(()=>companion.inspect().clip.night==='wave');
    let s=await state();
    assert.equal(s.background,'bedroom');assert.equal(s.outfit,'normal');
    assert.equal(s.clip.clip,1);
    assert.deepEqual(supplemental,[]);
    assert.equal(s.manualBackground,'rain');assert.equal(s.blending,false);
    if(voice)assert.equal(s.playing,true,'Expected local speech');
    await page.locator('[data-camera="half"]').click();
    await check(()=>companion.inspect().clip.night==='hands');
    await page.locator('[data-camera="full"]').click();
    await check(()=>companion.inspect().clip.night==='bow');
    await check(()=>companion.inspect().sleeping&&!companion.inspect().busy);
    const trace=await page.evaluate(()=>window.farewellFrames);
    const handoff=trace.slice(trace.indexOf(15),trace.indexOf(150)+1);
    assert.deepEqual(handoff,[15,20,21,22,23,24,359,360,364,365,366,367,368,369,150]);
    console.log('Verified open palm and single inward return',handoff.join(' '));
    const refreshed=page.waitForResponse(r=>r.url().includes('/api/environment'));
    await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
    await refreshed;
    await page.waitForTimeout(600);
    s=await state();
    assert.equal(s.action,'sleep');assert.equal(s.clip.night,'sleep');
    assert.equal(s.background,'bedroom');assert.equal(s.outfit,'normal');
    assert.equal(s.clip.frame,13);
    await page.waitForTimeout(1100);
    assert.equal((await state()).clip.index,s.clip.index);
    assert.equal(s.clip.clip,6);assert.equal(s.playing,false);
    assert.match(await page.locator('#caption').innerText(),/晚安/);
    console.log('Wave, hands, bow, closed eyes, room lock, camera and caption passed. TTS',voice);
    if(voice)await page.locator('#voice').evaluate(el=>{el.checked=false;el.dispatchEvent(new Event('change'))});
    await say('现在几点了');
    await check(()=>!companion.inspect().sleeping&&companion.inspect().background==='rain'&&!companion.inspect().busy);
    await check(()=>companion.inspect().clip.waking);
    await check(()=>!companion.inspect().clip.waking);
    assert.equal((await state()).clip.night,null);
    assert.equal((await state()).clip.renderer,'program5-v22');
    await say('我要睡觉了');
    await check(()=>companion.inspect().clip.night==='wave');
    await page.locator('#interrupt').click();
    await page.waitForTimeout(4800);
    s=await state();
    assert.equal(s.sleeping,false);assert.equal(s.busy,false);assert.equal(s.background,'rain');
    assert.equal(s.clip.night,null);
    await page.locator('#scene-tab').click();
    await page.locator('#choices [data-pose=bed]').click();
    await check(()=>companion.inspect().clip.night==='sleep');
    await page.locator('#wake').click();
    await check(()=>companion.inspect().clip.waking&&companion.inspect().clip.frame>=15);
    assert.equal((await state()).clip.clip,6);
    await check(()=>companion.inspect().clip.clip===12);
    await check(()=>!companion.inspect().clip.waking);
    assert.equal((await state()).background,'rain');
    assert.equal((await state()).clip.base,'listen');
    assert.deepEqual(supplemental,[]);
    assert.deepEqual(errors,[]);
    console.log('Wake, previous scene, voice-off command and interruption passed');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
