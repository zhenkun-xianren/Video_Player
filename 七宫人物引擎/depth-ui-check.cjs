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
   await click('extensions');await click('packDepth')
   assert.equal(await page.getAttribute('#packResult','data-error'),'false',await page.innerText('#packResult'))
   assert(await page.isDisabled('#packDepth'))
   await page.screenshot({path:path.join(out,'前后遮挡示例.png')})
   await page.click('[data-action="behindBack"]')
   const snap=async t=>page.evaluate(t=>{
     const input=document.getElementById('time')
     input.value=t;input.dispatchEvent(new Event('input'))
     const s=inspectPose(),c=document.createElement('canvas')
     c.width=120;c.height=180
     const g=c.getContext('2d');g.drawImage(document.getElementById('stage'),0,0,120,180)
     const rgba=g.getImageData(14,42,92,68).data
     return {id:s.id,d:[s.raw.armDepthR,s.raw.armDepthL],renderer:s.renderer,pixels:Array.from(rgba)}
   },t)
   const times=[.98,1.32,1.67,2.78,4.39]
   const primary=[]
   for(const t of times)primary.push(await snap(t))
   assert.deepEqual(primary[3].d,[1,1])
   assert.equal(primary[3].id,'behindBack')
   await click('extensions');await click('packMix')
   await page.locator('#mixPresets button').nth(3).click()
   await change('mixOrient',0);await change('mixIncline',0)
   await page.selectOption('#mixDepthR','1')
   await page.selectOption('#mixDepthL','0.74')
   await page.fill('#mixTitle','前后遮挡检查')
   await page.fill('#mixId','testDepth')
   await click('mixTest')
   assert.equal(await page.getAttribute('#mixResult','data-error'),'false',await page.innerText('#mixResult'))
   await page.click('#mixJoints summary')
   await change('mixTime',2.5)
   const text=await page.innerText('#mixJoints .depthReadout')
   assert.match(text,/100%/);assert.match(text,/74%/)
   await page.screenshot({path:path.join(out,'前后位置控制.png')})
   const pack=await download('mixDownload')
   assert.equal(pack.actions[0].tracks.armDepthL[1][1],.74)
   assert.equal(pack.actions[0].tracks.armDepthR[1][1],1)
   await page.selectOption('#mixSource-armR','behindBack')
   await click('mixTest')
   assert.match(await page.innerText('#mixResult'),/已有前后轨迹/)
   await page.selectOption('#mixDepthR','0')
   assert.equal(await page.getAttribute('#mixResult','data-error'),'false')
   for(const width of [1366,810,390,350]){
     await page.setViewportSize({width,height:820})
     const overflow=await page.evaluate(()=>{
       const d=document.getElementById('packDialog')
       return Math.max(d.scrollWidth-d.clientWidth,document.getElementById('mixDepthL').clientWidth<75?2:0)
     })
     assert(overflow<=1,width+' '+overflow)
     widths.push(width)
   }
   await page.setViewportSize({width:1366,height:820})
   await page.goto(pathToFileURL(path.join(out,'七宫动作工坊.html')).href+'?cpu')
   await page.waitForFunction(()=>window.inspectPose)
   await click('extensions');await click('packDepth')
   await page.click('[data-action="behindBack"]')
   const comparisons=[]
   for(const [i,t]of times.entries()){
     const cpu=await snap(t)
     assert.equal(cpu.renderer,'CPU')
     const delta=cpu.pixels.reduce((sum,v,j)=>sum+Math.abs(v-primary[i].pixels[j]),0)/cpu.pixels.length
     assert(delta<5,'backend discrepancy '+delta+' at '+t)
     comparisons.push(delta)
   }
   await click('extensions')
   await page.setInputFiles('#packFile',{name:'testDepth.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(pack))})
   await page.click('[data-action="testDepth"]')
   assert.deepEqual((await snap(2.5)).d,[1,.74])
   assert.deepEqual(errors,[]);assert.deepEqual(web,[])
   fs.mkdirSync(report,{recursive:true})
   const result={renderer:primary[0].renderer,comparisons,widths,roundTrip:true,controls:text}
   fs.writeFileSync(path.join(report,'depth-ui-check.json'),JSON.stringify(result))
   console.log('PASS',result)
 }finally{await b.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})