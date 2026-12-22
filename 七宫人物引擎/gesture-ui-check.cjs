const {chromium}=require('playwright'),assert=require('node:assert/strict')
const fs=require('fs'),path=require('path'),{pathToFileURL}=require('url')
const {root}=require('./b-local.cjs'),version=require('./package.json').version
const folder=path.join(root,'Previews',version),pack=require('./gesture-pack.json')
;(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,args:['--enable-unsafe-swiftshader','--mute-audio']})
 const errors=[],results=[],elbows=[]
 try{
  const page=await browser.newPage({viewport:{width:1366,height:820}})
  page.on('pageerror',e=>{console.error(e.stack);errors.push(e.message)})
  const click=id=>page.click('#'+id)
  const seek=x=>page.evaluate(t=>{
    const a=document.getElementById('time');a.value=t;a.dispatchEvent(new Event('input'));return inspectPose()
  },x)
  for(const cpu of [false,true]){
   await page.goto(pathToFileURL(path.join(folder,'七宫动作工坊.html')).href+(cpu?'?cpu':''))
   await page.waitForFunction(()=>!!window.inspectPose)
   const state=()=>page.evaluate(()=>inspectPose())
   for(const a of pack.actions){
     await click('act-'+a.id)
     const s=await seek(a.id==='conjure'?4.12:1.73)
     assert.equal(s.id,a.id);assert.equal(s.expression,a.expression.title)
     assert.equal(s.raw.poseArmL,1);assert.equal(s.raw.poseArmR,1)
   }
   await click('reset')
   // Start both clocks at the same idle breath, independent of page speed.
   await seek(0)
   await click('showcase')
   const order=[]
   for(const t of [1.8,5.1,9.46,11.9,17.3]){
     const s=await seek(t)
     assert.equal(s.id,'showcase')
     const title=await page.textContent('#active')
     order.push(title)
     if(t===17.3){
       assert(s.raw.halo>.95)
       if(!cpu)await page.screenshot({path:path.join(folder,'五连播工坊.png')})
     }
   }
   assert.deepEqual(order,pack.actions.map(a=>a.title))
   for(const [t,neck]of [[8.3,false],[12.6,false],[12.9,false],[5.1,true],[12.9,true]]){
     await seek(t)
     const pixels=await page.evaluate(neck=>{
       const c=document.getElementById('stage'),h=c.height/720
       const x=Math.floor(c.width/2-(neck?63:158)*h),y=Math.floor((neck?104:208)*h)
       return Array.from(c.getContext('2d').getImageData(x,y,Math.floor((neck?126:316)*h),Math.floor((neck?84:121)*h)).data)
     },neck)
     if(!cpu)elbows.push(pixels)
     else{
       const prior=elbows.shift()
       assert.equal(pixels.length,prior.length)
       const difference=pixels.reduce((n,v,i)=>n+Math.abs(prior[i]-v),0)/pixels.length
       console.log(neck?'Neck':'Elbows',t,difference)
       assert(difference<5,'CPU/WebGL mismatch at '+t)
     }
   }
   await page.check('#bones')
   await seek(5.1)
   assert(await page.isVisible('#shoulderReadout'))
   const angles=()=>page.innerText('#scapulaAngles')
   const collected=await angles(),chest=await page.innerText('#chestAngles')
   await seek(17.3)
   assert.notEqual(await angles(),collected)
   assert.notEqual(await page.innerText('#chestAngles'),chest)
   assert.match(chest,/侧弯.*°.*px/)
   assert.match(await page.innerText('#hipAngles'),/腰.*°.*胯.*°/)
   assert.match(await page.innerText('#clavicleAngles'),/右.*°.*左.*°/)
   if(!cpu)await page.screenshot({path:path.join(folder,'肩胸腰胯骨骼.png')})
   await click('footView')
   const foot=await seek(1.65)
   assert(foot.footView&&foot.raw.spineFlow)
   const knee=await page.innerText('#kneeAngles')
   assert.match(knee,/右.*°.*左.*°/)
   const weights=async()=>Array.from((await page.innerText('#legLoads')).matchAll(/(\d+)%/g),m=>+m[1])
   const initial=await weights()
   assert.equal(initial[0]+initial[1],100)
   await seek(12.9)
   assert.notEqual(knee,await page.innerText('#kneeAngles'))
   assert.notDeepEqual(initial,await weights())
   if(!cpu)await page.screenshot({path:path.join(folder,'髋膝踝骨骼.png')})
   await click('footView')
   await page.uncheck('#bones')
   await seek(5.1)
   assert(!await page.isVisible('#shoulderReadout'))
   const first=await seek(5.1);await seek(1.1)
   assert.deepEqual((await seek(5.1)).raw,first.raw)
   await seek(17.3);await click('cut')
   assert.equal((await state()).id,'listen')
   await page.waitForFunction(()=>inspectPose().raw.halo<.001)
   await click('showcase');await seek(8);await click('act-bounce')
   assert.equal((await state()).id,'bounce')
   for(const width of [390,1024,1280,1366]){
     await page.setViewportSize({width,height:820})
     const box=await page.evaluate(()=>Array.from(document.querySelectorAll('#newGestures button'),b=>[b.getBoundingClientRect().right,b.clientWidth,b.scrollWidth]))
     assert(box.length===6&&box.every(([right,w,content])=>right<=width&&content<=w+1),JSON.stringify({width,box}))
   }
   results.push({renderer:(await state()).renderer,order})
  }
  assert.deepEqual(errors,[])
  assert.equal(results[1].renderer,'CPU')
  fs.writeFileSync(path.join(root,'Reports',version,'gesture-ui-check.json'),JSON.stringify(results,null,2))
  console.log('PASS',results)
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
