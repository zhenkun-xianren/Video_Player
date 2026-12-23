const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const {pathToFileURL}=require('node:url'),{root}=require('./local.cjs')
const version=require('./package.json').version,dir=path.join(root,'Previews',version)
async function main(){
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',args:['--mute-audio','--enable-unsafe-swiftshader']})
 try{
  const errors=[],web=[]
  const page=await browser.newPage({viewport:{width:1366,height:820}})
  page.on('pageerror',e=>errors.push(e.message));page.on('request',e=>{if(/^https?:/.test(e.url()))web.push(e.url())})
  page.setDefaultTimeout(65000)
  await page.goto(pathToFileURL(path.join(dir,'七宫动作工坊.html')).href)
  await page.waitForFunction(()=>window.inspectPose)
  const open=()=>page.click('#extensions')
  const pick=id=>page.click('[data-action="'+id+'"]')
  const state=()=>page.evaluate(()=>inspectPose())
  const seek=t=>page.evaluate(t=>{const slider=document.getElementById('time');slider.value=t;slider.dispatchEvent(new Event('input'))},t)
  const pack=require('./sight-examples.json'),report=[]
  const turns=require('./face-turn-examples.json').actions
  for(const [i,a]of turns.entries()){
    await open()
    await page.locator('[data-action="'+a.id+'"]').scrollIntoViewIfNeeded()
    if(!i)await page.screenshot({path:path.join(dir,'转头透视_动作入口.png')})
    await pick(a.id)
    await seek(1.35)
    const s=await state()
    assert.equal(s.id,a.id)
    assert(s.sightPose.yaw*[-1,-1,1][i]>9,JSON.stringify(s.sightPose))
    if(!i){
      await seek(3.08)
      assert(s.sightPose.yaw< -33)
      assert((await state()).sightPose.yaw>33)
      await page.click('#portrait')
      await page.screenshot({path:path.join(dir,'转头透视_头部特写.png')})
      await page.click('#portrait')
    }
  }
  await open()
  for(const [i,a] of pack.actions.entries()){
    const button=page.locator('[data-action="'+a.id+'"]')
    await button.scrollIntoViewIfNeeded()
    if(i===2)await page.screenshot({path:path.join(dir,'视线联动_动作入口.png')})
    await pick(a.id)
    await seek([1.52,2.05,2.28][i])
    const s=await state(),sign=i===1?-1:1
    assert.equal(s.id,a.id)
    assert(s.gaze[0]*sign>.62&&s.sightPose.tilt*sign>4&&s.sightPose.turn*sign>3)
    report.push({id:a.id,renderer:s.renderer,gaze:s.gaze,pose:s.sightPose})
    if(i<2)await open()
  }
  await seek(0)
  await page.uncheck('#breath')
  const settle=()=>page.waitForFunction(()=>!window.inspectPose().tracking)
  const rest=await state()
  await page.selectOption('#gaze','pointer')
  const box=await page.locator('#stage').boundingBox()
  for(const sign of [1,-1]){
    await page.mouse.move(box.x+box.width*(.5+sign*.33),box.y+.17*box.height)
    await settle()
    const p=await state()
    assert(p.gaze[0]*sign>.68&&p.sightPose.tilt*sign>3&&p.sightPose.turn*sign>3&&p.sightPose.yaw*sign>12,JSON.stringify(p.sightPose))
    assert.deepEqual(p.raw,rest.raw)
    report.push({sign,gaze:p.gaze,pose:p.sightPose})
  }
  await page.mouse.move(1,1);await settle()
  const returned=await state()
  assert(Math.hypot(...returned.gaze)<1e-6&&Math.abs(returned.sightPose.turn)<1e-6&&Math.abs(returned.sightPose.yaw)<1e-6)
  await page.selectOption('#gaze','viewer');await settle()
  await seek(2.28);assert(Math.hypot(...(await state()).gaze)<1e-6)
  await page.selectOption('#gaze','action');await settle()
  assert((await state()).gaze[0]>.65)
  fs.writeFileSync(path.join(root,'Reports',version,'sight-ui-check.json'),JSON.stringify(report,null,2))
  assert.deepEqual(errors,[]);assert.deepEqual(web,[])
  console.log('PASS sight tracks, pointer follow, return, manual viewer and action')
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})