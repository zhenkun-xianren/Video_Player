const {chromium}=require('playwright'),{pathToFileURL}=require('node:url')
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict')
const {root}=require('./b-local.cjs'),version=require('./package.json').version
const out=path.join(root,'Previews',version),report=path.join(root,'Reports',version)
async function main(){
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',args:['--mute-audio','--enable-unsafe-swiftshader']})
 try{
   const errors=[],web=[]
   const page=await b.newPage({viewport:{width:1366,height:820}})
   page.on('pageerror',e=>errors.push(e.message))
   page.on('request',r=>{if(/^https?:/.test(r.url()))web.push(r.url())})
   await page.goto(pathToFileURL(path.join(out,'七宫动作工坊.html')).href)
   const click=id=>page.click('#'+id)
   const pack=require('./hair-depth-examples.json')
   const clean={...pack,actions:pack.actions.map(a=>({...a,id:a.id+'Plain',tracks:{}}))}
   const result={legacyImport:true,checks:[]}
   for(const backend of ['WebGL2','CPU']){
     if(backend==='CPU')await page.goto(pathToFileURL(path.join(out,'七宫动作工坊.html')).href+'?cpu')
     await page.waitForFunction(()=>window.inspectPose)
     assert(await page.evaluate(()=>typeof QigongHairDepth==='undefined'&&typeof QigongCurlOrder==='undefined'))
     await click('act-wave')
     await page.evaluate(()=>{const x=document.getElementById('time');x.value=.52;x.dispatchEvent(new Event('input'))})
     await click('footView')
     await page.waitForFunction(()=>inspectPose().footView)
     assert.equal(await page.innerText('#active'),'左脚支撑')
     if(backend==='WebGL2'){
       await page.screenshot({path:path.join(out,'脚步特写.png')})
       for(const width of [390,350,1366]){
         await page.setViewportSize({width,height:820})
         const ok=await page.evaluate(()=>{
           const rect=id=>document.getElementById(id).getBoundingClientRect()
           const a=rect('footView'),b=rect('portrait'),c=rect('detail'),tag=rect('tag')
           return a.right<=b.left&&b.right<=c.left&&(tag.right<=a.left||tag.top>=a.bottom)
         })
         assert(ok,'camera controls overlap at '+width)
       }
     }
     await click('portrait')
     assert(!(await page.evaluate(()=>inspectPose().footView)))
     await click('footView')
     await click('detail')
     assert(!(await page.evaluate(()=>inspectPose().footView)))
     await click('reset')
     await click('extensions')
     assert.equal(await page.locator('#packHair,#mixHairR,#mixHairL,.hairReadout,.curlGuard').count(),0)
     assert.equal(await page.locator('#mixDepthR,#mixDepthL,#packDepth,#hairCollision').count(),4)
     await page.setInputFiles('#packFile',{name:'legacy.json',mimeType:'application/json',
       buffer:Buffer.from(JSON.stringify({...pack,actions:[...pack.actions,...clean.actions]}))})
     // FileReader completes after setInputFiles, especially during video export.
     await page.waitForSelector('#packResult[data-error]',{state:'attached'})
     assert.equal(await page.getAttribute('#packResult','data-error'),'false',await page.innerText('#packResult'))
     const snap=async (id,t)=>{
       await page.click('[data-action="'+id+'"]')
       return page.evaluate(t=>{
         const input=document.getElementById('time')
         input.value=t;input.dispatchEvent(new Event('input'))
         const pose=inspectPose(),s=document.getElementById('stage')
         const ctx=document.createElement('canvas')
         ctx.width=480;ctx.height=720;ctx.getContext('2d').drawImage(s,0,0,480,720)
         return {renderer:pose.renderer,image:ctx.toDataURL()}
       },t)
     }
     for(const [id,t]of [['curlGuide',2.54],['curlEar',1.82],['curlWave',1.58]]){
       const a=await snap(id,t);await click('extensions')
       const b=await snap(id+'Plain',t);await click('extensions')
       assert.equal(a.renderer,backend);assert.equal(b.renderer,backend)
       assert(a.image===b.image,backend+' legacy depth changed '+id)
       result.checks.push({backend,id,t})
     }
   }
   assert.deepEqual(errors,[]);assert.deepEqual(web,[])
   fs.mkdirSync(report,{recursive:true});fs.writeFileSync(path.join(report,'hair-depth-ui-check.json'),JSON.stringify(result,null,2))
   console.log('PASS',result)
 }finally{await b.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
