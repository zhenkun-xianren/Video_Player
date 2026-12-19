const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const {pathToFileURL}=require('node:url'),{root}=require('./local.cjs'),version=require('./package.json').version
const out=path.join(root,'Previews',version),report=path.join(root,'Reports',version)
async function main(){
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',args:['--enable-unsafe-swiftshader','--mute-audio']})
 try{
   const errors=[],network=[],dimensions=[]
   const page=await browser.newPage({viewport:{width:1366,height:820}})
   page.on('pageerror',e=>errors.push(e.message))
   page.on('request',r=>{if(/^https?:/.test(r.url()))network.push(r.url())})
   await page.goto(pathToFileURL(path.join(out,'七宫动作工坊.html')).href)
   const click=id=>page.click('#'+id)
   const open=async()=>{await page.waitForFunction(()=>window.inspectPose);await click('extensions');await click('packMix')}
   const seek=t=>page.evaluate(t=>{
     const input=document.getElementById('mixTime')
     input.value=t;input.dispatchEvent(new Event('input'))
     const mirror=document.createElement('canvas')
     mirror.width=480;mirror.height=720
     const ctx=mirror.getContext('2d',{willReadFrequently:true})
     ctx.drawImage(document.getElementById('mixStage'),0,0)
     const data=ctx.getImageData(0,0,480,720).data
     let hash=0,sum=0
     for(let i=0;i<data.length;i+=100){hash=(Math.imul(hash,33)+data[i])|0;sum+=data[i+3]}
     return {hash,sum}
   },t)
   const pass=async()=>assert.equal(await page.getAttribute('#mixResult','data-error'),'false',await page.locator('#mixResult').innerText())
   await page.waitForFunction(()=>window.inspectPose)
   await click('act-listen')
   await page.evaluate(()=>{
     const s=document.getElementById('time')
     s.value=1.28;s.dispatchEvent(new Event('input'))
   })
   await open();await pass()
   const first=await seek(.05),mid=await seek(1.31)
   assert(first.sum>3000000&&mid.sum>3000000&&first.hash!==mid.hash)
   assert.deepEqual(await seek(.05),first)
   await seek(1.31)
   for(const [width,height]of [[1366,820],[1280,720],[810,730],[390,820],[350,720]]){
     await page.setViewportSize({width,height})
     const size=await page.evaluate(()=>{
       const pane=document.getElementById('packDialog'),rect=document.getElementById('mixStage').getBoundingClientRect()
       return [rect.width,rect.height,pane.scrollWidth-pane.clientWidth]
     })
     assert(size[0]>120&&size[1]>200&&size[2]<=1,width+' '+size)
     dimensions.push({width,size})
     if(width===1366)await page.screenshot({path:path.join(out,'分区组合.png')})
   }
   await page.setViewportSize({width:1366,height:820})
   for(const index of [1,2]){
     await page.locator('#mixPresets button').nth(index).click()
     await pass()
     await seek(1.4)
   }
   await page.locator('#mixPresets button').nth(1).click()
   await page.selectOption('#mixFrom','listen')
   await pass()
   const leadIn=await seek(.25)
   assert.match(await page.locator('#mixClock').innerText(),/-0.40/)
   const joined=await seek(1.08)
   assert.match(await page.locator('#mixClock').innerText(),/0.43/)
   assert(leadIn.hash!==joined.hash)
   await page.screenshot({path:path.join(out,'衔接预览.png')})
   assert.deepEqual(await seek(.25),leadIn)
   assert.deepEqual(await seek(1.08),joined)
   await page.fill('#mixCut','30')
   await page.locator('#mixCut').blur()
   assert.equal(await page.getAttribute('#mixResult','data-error'),'true')
   await page.selectOption('#mixFrom','wave');await pass()
   await page.fill('#mixSpan-armL','0.08')
   await click('mixTest')
   assert.equal(await page.getAttribute('#mixResult','data-error'),'true')
   await page.locator('#mixPresets button').nth(0).click()
   await page.selectOption('#mixSource-armR','sampleBow')
   await page.fill('#mixAt-armR','.25')
   await page.fill('#mixSpan-armR','2.5')
   await page.fill('#mixTitle','导出组合')
   await page.fill('#mixId','portableBow')
   await click('mixTest');await pass();await seek(1.32)
   const downloading=page.waitForEvent('download')
   await click('mixDownload')
   const file=await downloading
   const bytes=fs.readFileSync(await file.path())
   const pack=JSON.parse(bytes)
   assert.equal(pack.actions[0].id,'portableBow')
   assert(pack.dependencies.actions.some(a=>a.id==='sampleBow'))
   assert(!bytes.toString().includes('mixFrom')&&!bytes.toString().includes('mixCut'))
   const delta=await page.evaluate(()=>{
     const start=inspectPose()
     document.getElementById('mixAdd').click()
     const end=inspectPose()
     return {id:end.id,ear:start.raw.Bear,change:Math.max(...Object.keys(start.raw)
       .filter(k=>typeof start.raw[k]==='number'&&k!=='mouth').map(k=>Math.abs(start.raw[k]-end.raw[k])))}
   })
   assert(delta.id==='portableBow'&&delta.ear>.99&&delta.change<1e-6,JSON.stringify(delta))
   const pose=async()=>page.evaluate(()=>{
     const time=document.getElementById('time')
     time.value=1.32;time.dispatchEvent(new Event('input'))
     const p=inspectPose()
     return {id:p.id,raw:p.raw,active:p.actionContacts}
   })
   const installed=await pose()
   assert(installed.id==='portableBow'&&installed.active[0].gap<1e-6)
   await page.reload();await page.waitForFunction(()=>window.inspectPose)
   await click('extensions')
   await page.setInputFiles('#packFile',{name:'portableBow.json',mimeType:'application/json',buffer:bytes})
   await page.click('[data-action="portableBow"]')
   assert.deepEqual(await pose(),installed)
   await click('cut')
   assert.equal(await page.evaluate(()=>inspectPose().id),'listen')
   assert.deepEqual(errors,[]);assert.deepEqual(network,[])
   fs.mkdirSync(report,{recursive:true})
   fs.writeFileSync(path.join(report,'composer-check.json'),JSON.stringify({dimensions,changed:true,exported:pack,roundTrip:true,previewSeek:true,install:delta},null,2))
   console.log('PASS editor, rendered canvas, 5 viewport widths, presets, validation, download, reimport, interrupt')
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
