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
   await click('extensions');await click('packAvoid')
   assert.equal(await page.getAttribute('#packResult','data-error'),'false')
   assert.match(await page.innerText('#packResult'),/3 个动作启用了空间避让/)
   assert(await page.isDisabled('#packAvoid'))
   await page.screenshot({path:path.join(out,'避让示例.png')})
   await click('packMix')
   await page.locator('#mixPresets button').nth(3).click()
   await change('mixOrient',0);await change('mixIncline',0)
   await page.selectOption('#mixSource-armL','clearScarf')
   await page.fill('#mixId','inspectAvoid');await page.fill('#mixTitle','双臂避让检查')
   await click('mixTest')
   assert.equal(await page.getAttribute('#mixResult','data-error'),'false',await page.innerText('#mixResult'))
   await page.click('#mixJoints summary')
   await page.click('#mixJoints .avoidSeek')
   const seek=await page.innerText('#mixClock'),status=await page.innerText('#mixJoints')
   assert.match(status,/双臂让位/)
   assert.match(status,/轮廓间距 -/)
   assert(parseFloat(seek)>1&&parseFloat(seek)<3.3,seek)
   await page.screenshot({path:path.join(out,'避让定位.png')})
   const pack=await download('mixDownload')
   assert.equal(pack.dependencies.actions[0].id,'clearScarf')
   assert(!pack.actions[0].avoidance)
   await click('packTargets')
   await page.locator('#targetPresets button').nth(2).click()
   for(const hand of ['R','L']){
     await page.selectOption('#targetPoint'+hand,'index')
     await page.fill('#targetX'+hand,'240')
     await page.fill('#targetY'+hand,'155')
   }
   assert.match(await page.innerText('#targetResult'),/落点冲突/)
   await click('targetTest')
   assert.match(await page.innerText('#targetResult'),/秒双臂的固定落点冲突/)
   await page.screenshot({path:path.join(out,'双臂落点冲突.png')})
   await page.fill('#targetXR','98')
   await page.fill('#targetXL','385')
   await click('targetTest')
   assert.equal(await page.getAttribute('#targetResult','data-error'),'false',await page.innerText('#targetResult'))
   await click('packShelf')
   for(const width of [1366,810,390,350]){
     await page.setViewportSize({width,height:820})
     const overflow=await page.evaluate(()=>{
       const d=document.getElementById('packDialog')
       return d.scrollWidth-d.clientWidth
     })
     assert(overflow<=1,width+' '+overflow)
     widths.push(width)
   }
   await page.reload()
   await page.waitForFunction(()=>window.inspectPose)
   await click('extensions')
   await page.setInputFiles('#packFile',{name:'inspectAvoid.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(pack))})
   await page.waitForSelector('[data-action="inspectAvoid"]')
   assert.match(await page.locator('[data-action="inspectAvoid"]').innerText(),/双臂让位/)
   assert.deepEqual(errors,[]);assert.deepEqual(web,[])
   fs.mkdirSync(report,{recursive:true})
   fs.writeFileSync(path.join(report,'avoidance-ui-check.json'),JSON.stringify({seek,status,widths,conflict:true,roundTrip:true}))
   console.log('PASS avoidance examples, seek, export, collision rejection, 4 layouts, reimport')
 }finally{await b.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
