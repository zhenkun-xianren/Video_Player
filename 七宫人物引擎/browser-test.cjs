const {chromium}=require('playwright')
const {pathToFileURL}=require('url'),fs=require('fs')
const folder=require('./local.cjs').root,assert=require('node:assert/strict')
;(async()=>{
 fs.mkdirSync(folder+'/Work/0.2.2',{recursive:true})
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,args:['--disable-gpu','--no-first-run','--mute-audio']})
 try{
 const page=await browser.newPage({viewport:{width:1366,height:820}})
 const errors=[],outgoing=[]
 page.on('pageerror',e=>errors.push(e.message))
 page.on('console',e=>{if(e.type()==='error')errors.push(e.text())})
 page.on('request',r=>{if(/^https?:/.test(r.url()))outgoing.push(r.url())})
 await page.goto(pathToFileURL(folder+'/Previews/0.2.2/七宫动作工坊.html').href)
 await page.waitForFunction(()=>!!window.inspectPose,null,{timeout:10000})
 const state=()=>page.evaluate(()=>window.inspectPose())
 const click=id=>page.locator('#'+id).click({timeout:6000})
 await page.evaluate(()=>{const time=document.getElementById('time');time.value=1.6;time.dispatchEvent(new Event('input'))})
 await page.screenshot({path:folder+'/Previews/0.2.2/工坊界面.png'})
 console.log(await state())
 for(const [w,h]of [[1366,820],[1280,720],[1024,768],[390,844]]){
    await page.setViewportSize({width:w,height:h});await page.waitForTimeout(120)
    console.log(w,await page.evaluate(()=>[document.documentElement.scrollWidth,document.documentElement.scrollHeight,Math.round(document.querySelector('canvas').getBoundingClientRect().width),Math.round(document.querySelector('canvas').getBoundingClientRect().height)]))
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1&&document.querySelector('canvas').clientHeight>=380))
    if(w>=1000)assert(await page.evaluate(()=>document.querySelector('.panel').getBoundingClientRect().bottom<=innerHeight+1))
    if(w===390)await page.screenshot({path:folder+'/Work/0.2.2/phone.png',fullPage:true})
 }
 await page.setViewportSize({width:1440,height:900})
 await click('play')
 for(const id of ['both','left','guide','idle','nod','tilt','lift','wave','talk','greet','confirm','listen']){
   await click('act-'+id);assert.equal((await state()).id,id)
 }
 await click('act-wave')
 const stopAt=async t=>page.evaluate(t=>{
   const bar=document.getElementById('time')
   bar.value=String(t);bar.dispatchEvent(new Event('input'))
 },t)
 await stopAt(1.16)
 const fixed=await state()
 await click('detail')
 assert((await state()).detail)
 assert.deepEqual((await state()).raw,fixed.raw)
 await page.screenshot({path:folder+'/Previews/0.2.2/挥手特写.png'})
 await stopAt(1.61);await click('bones')
 await page.screenshot({path:folder+'/Previews/0.2.2/指节控制.png'})
 await click('bones');await click('detail')
 assert(!(await state()).detail)
 assert.equal((await state()).age,1.61)
 await click('act-both')
 await page.evaluate(()=>{const time=document.getElementById('time');time.value=1.2;time.dispatchEvent(new Event('input'))})
 const held=await state()
 for(const id of ['open','gather','relax','guide','auto','open']){
    await click('hand-'+id)
    await page.waitForFunction(()=>!window.inspectPose().handMoving,null,{timeout:2500})
    const now=await state()
    assert.equal(now.hand,id);assert.equal(now.age,held.age)
    for(const k of ['fore','foreL','palmL','palm','lean','bow'])assert.equal(now.raw[k],held.raw[k])
    if(id==='auto')assert.deepEqual(now.raw,held.raw)
    if(id==='guide')assert.equal(now.raw.indexL,1)
 }
 await click('act-wave');await page.waitForTimeout(360);await click('cut')
 assert.equal((await state()).id,'listen');assert.equal((await state()).hand,'auto')
 await click('play');assert((await state()).paused)
 const pos=(await state()).age
 await page.locator('#views button').nth(1).click();assert.equal((await state()).age,pos)
 await click('bones');await click('speaking');await click('breath');await click('blink')
 assert((await state()).bones&&!(await state()).blink)
 await page.selectOption('#speed','.5');assert.equal((await state()).speed,.5)
 await click('reset');assert.equal((await state()).id,'demo')
 await click('repeat');assert(!(await state()).repeat)
 await click('restart')
 await page.keyboard.press('Escape');assert.equal((await state()).id,'listen')
 const primary=(await state()).renderer
 // Compare a held pose in both backends on the same decoded textures.
 const heldImage=async()=>{
   return page.evaluate(()=>{
     const slider=document.getElementById('time')
     slider.value=4.78;slider.dispatchEvent(new Event('input'))
     const target=document.createElement('canvas')
     target.width=270;target.height=360
     const ctx=target.getContext('2d')
     ctx.drawImage(document.querySelector('#stage'),0,0,270,360)
     return Array.from(ctx.getImageData(0,0,270,360).data)
   })
 }
 await click('reset')
 const a=await heldImage()
 await page.goto(pathToFileURL(folder+'/Previews/0.2.2/七宫动作工坊.html').href+'?cpu')
 await page.waitForFunction(()=>!!window.inspectPose,null,{timeout:15000})
 assert.equal((await state()).renderer,'CPU')
 const b=await heldImage()
 let difference=0
 for(let i=0;i<a.length;i++)difference+=Math.abs(a[i]-b[i])
 console.log('Backends',primary,'CPU, mean RGBA difference',difference/a.length)
 assert(difference/a.length<4,'renderer disagreement')
 assert.deepEqual(outgoing,[]);assert.deepEqual(errors,[]);console.log('PASS: controls, seek, interrupt, layers, viewport sizes, offline')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
