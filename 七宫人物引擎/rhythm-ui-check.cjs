const {chromium}=require('playwright'),{pathToFileURL}=require('node:url')
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict')
const {root}=require('./b-local.cjs'),version=require('./package.json').version
const out=path.join(root,'Previews',version),report=path.join(root,'Reports',version)
async function main(){
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',args:['--mute-audio','--enable-unsafe-swiftshader']})
 try{
   const errors=[],web=[],widths=[]
   const page=await b.newPage({viewport:{width:1366,height:820}})
   page.on('pageerror',e=>errors.push(e.message))
   page.on('request',r=>{if(/^https?:/.test(r.url()))web.push(r.url())})
   await page.goto(pathToFileURL(path.join(out,'七宫动作工坊.html')).href)
   const click=id=>page.click('#'+id)
   const change=(id,value)=>page.evaluate(([key,n])=>{
     const s=document.getElementById(key)
     s.value=n;s.dispatchEvent(new Event('input',{bubbles:true}))
   },[id,value])
   async function download(id){
     const pending=page.waitForEvent('download')
     await click(id)
     const item=await pending
     return JSON.parse(fs.readFileSync(await item.path()))
   }
   await page.waitForFunction(()=>window.inspectPose)
   await click('extensions');await click('packTargets')
   await page.locator('#targetPresets button').nth(4).click()
   assert.equal(await page.inputValue('#targetRhythm'),'natural')
   const versions=[]
   for(const mode of ['original','natural','brisk','soft']){
     await page.selectOption('#targetRhythm',mode)
     await change('targetTime',.575)
     const pack=await download('targetDownload')
     assert.equal(pack.actions[0].rhythm,mode)
     assert.equal(pack.actions[0].duration,3.1)
     versions.push(pack)
   }
   await click('targetAdd')
   async function read(){
     await change('time',.575)
     return page.evaluate(()=>{
       const p=inspectPose()
       return {id:p.id,amount:p.actionContacts[0].amount}
     })
   }
   const first=await read()
   assert.equal(first.id,'aimLow')
   assert(first.amount>.50&&first.amount<.52,JSON.stringify(first))
   await page.reload();await page.waitForFunction(()=>window.inspectPose)
   await click('extensions')
   await page.setInputFiles('#packFile',{name:'soft.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(versions.at(-1)))})
   await page.click('[data-action="aimLow"]')
   assert.deepEqual(await read(),first)
   await click('extensions');await click('packMix')
   await page.locator('#mixPresets button').nth(3).click()
   assert.equal(await page.inputValue('#mixRhythm'),'natural')
   await page.selectOption('#mixRhythm','brisk')
   const pack=await download('mixDownload')
   assert.equal(pack.actions[0].rhythm,'brisk')
   await page.selectOption('#mixRhythm','inherit')
   assert(!Object.hasOwn((await download('mixDownload')).actions[0],'rhythm'))
   for(const width of [1366,810,390,350]){
     await page.setViewportSize({width,height:800})
     const fits=await page.evaluate(()=>{
       const selector=document.getElementById('mixRhythm'),d=document.getElementById('packDialog')
       return selector.clientWidth>=72&&d.scrollWidth<=d.clientWidth+1
     })
     assert(fits,String(width))
     widths.push(width)
   }
   assert.deepEqual(errors,[]);assert.deepEqual(web,[])
   fs.mkdirSync(report,{recursive:true})
   fs.writeFileSync(path.join(report,'rhythm-ui-check.json'),JSON.stringify({first,roundTrip:true,widths,profiles:versions.map(pack=>pack.actions[0].rhythm)}))
   console.log('PASS rhythm selection, export, reimport, inheritance, 4 layouts')
 }finally{await b.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})