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
    const errors=[];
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
    await page.locator('.prompts').getByText('晚安',{exact:true}).click();
    await check(()=>companion.inspect().clip.night==='wave');
    let s=await state();
    assert.equal(s.background,'bedroom');assert.equal(s.outfit,'normal');
    assert.equal(s.manualBackground,'rain');assert.equal(s.blending,false);
    if(voice)assert.equal(s.playing,true,'Expected local speech');
    await page.locator('[data-camera="half"]').click();
    await check(()=>companion.inspect().clip.night==='hands');
    await page.locator('[data-camera="full"]').click();
    await check(()=>companion.inspect().clip.night==='bow');
    await check(()=>companion.inspect().sleeping&&!companion.inspect().busy);
    const refreshed=page.waitForResponse(r=>r.url().includes('/api/environment'));
    await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
    await refreshed;
    await page.waitForTimeout(600);
    s=await state();
    assert.equal(s.action,'sleep');assert.equal(s.clip.night,'sleep');
    assert.equal(s.background,'bedroom');assert.equal(s.outfit,'normal');
    assert.ok(s.clip.frame>=10&&s.clip.frame<=13);
    assert.equal(s.clip.clip,6);assert.equal(s.playing,false);
    assert.match(await page.locator('#caption').innerText(),/晚安/);
    console.log('Wave, hands, bow, closed eyes, room lock, camera and caption passed. TTS',voice);
    if(voice)await page.locator('#voice').evaluate(el=>{el.checked=false;el.dispatchEvent(new Event('change'))});
    await say('现在几点了');
    await check(()=>!companion.inspect().sleeping&&companion.inspect().background==='rain'&&!companion.inspect().busy);
    await page.waitForTimeout(850);
    assert.equal((await state()).clip.night,null);
    assert.equal((await state()).clip.waking,false);
    await say('我要睡觉了');
    await check(()=>companion.inspect().clip.night==='wave');
    await page.locator('#interrupt').click();
    await page.waitForTimeout(4800);
    s=await state();
    assert.equal(s.sleeping,false);assert.equal(s.busy,false);assert.equal(s.background,'rain');
    assert.equal(s.clip.night,null);
    assert.deepEqual(errors,[]);
    console.log('Wake, previous scene, voice-off command and interruption passed');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
