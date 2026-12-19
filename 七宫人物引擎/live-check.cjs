// Exercise a real local Japanese reply through the companion, including
// translation-free date/time prompts, multiple packets and interruption.
const {chromium}=require('playwright'),path=require('node:path'),fs=require('node:fs')
const {spawn}=require('node:child_process'),{createInterface}=require('node:readline')
const assert=require('node:assert/strict')
const {root}=require('./local.cjs'),version=require('./package.json').version
const base=process.env.QG_VOICE_ROOT||'D:/desktop/Qwen 3B Q4/voice-local'
const test=async()=>{
 const child=spawn(path.join(base,'.venv/Scripts/python.exe'),['-X','utf8','-u','-c',
   'from server import PreviewServer;import sys, pathlib;server=PreviewServer(0,pathlib.Path(sys.argv[1]));print(server.server_port);server.serve_forever()',base],
   {cwd:path.resolve(__dirname,'../七宫陪伴桌面版'),windowsHide:true,stdio:['ignore','pipe','inherit']})
 let browser
 try{
   const port=await new Promise((ok,no)=>{
     const timer=setTimeout(()=>no(Error('server timeout')),30000)
     child.on('error',no);child.on('exit',()=>{clearTimeout(timer);no(Error('server exited'))})
     createInterface({input:child.stdout}).on('line',s=>{if(/^\d+$/.test(s)){clearTimeout(timer);ok(s)}})
   })
   const origin='http://127.0.0.1:'+port
   browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',
      headless:true,args:['--enable-unsafe-swiftshader','--no-first-run','--mute-audio','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']})
   const tab=await browser.newPage({viewport:{width:1410,height:920}}),errors=[]
   tab.on('pageerror',e=>{console.warn(e);errors.push(e.message)})
   tab.on('console',s=>{if(['error','warning'].includes(s.type()))console.log(s.text().slice(0,180))})
   await tab.goto(origin+'/?sync=1#outfit=normal')
   const inspect=()=>tab.evaluate(()=>window.companion?.inspect())
   await tab.waitForFunction(()=>window.companion,null,{timeout:30000})
   assert.equal((await inspect()).clip.renderer,'daily-live')
   assert.equal((await inspect()).clip.variant,'B')
   assert.equal((await inspect()).clip.centered,true)
   assert.equal((await inspect()).clip.transfer,true)
   assert.equal((await inspect()).clip.handovers,true)
   assert.equal((await inspect()).clip.fingers,true)
   assert.equal((await inspect()).clip.sleeves,true)
   assert.equal((await inspect()).clip.sleeveFlow,true)
   assert.equal((await inspect()).clip.sustained,true)
   assert.equal((await inspect()).clip.reentry,true)
   assert.equal((await inspect()).clip.hairSurface,true)
   assert.equal((await inspect()).clip.actionKit,true)
   assert.equal((await inspect()).clip.layerKit,true)
   assert.equal((await inspect()).clip.autoTransition,true)
   // Exercise the actual worklet and UI with Chromium's fake microphone.
   // Hold the VAD decision until the previous 2.5 s gesture would have ended.
   let hearing=false
   await tab.route('**/api/vad',route=>route.fulfill({json:{heard:hearing,end:false}}))
   const toggle=()=>tab.evaluate(()=>document.getElementById('auto').click())
   const phase=phase=>tab.waitForFunction(s=>companion.inspect().clip.phase===s,phase,{timeout:10000})
   await toggle()
   await phase('waiting')
   await tab.waitForTimeout(2800)
   assert.equal((await inspect()).micState,'waiting')
   hearing=true
   await phase('hearing')
   await tab.waitForTimeout(3200)
   const listening=await inspect()
   assert(listening.micState==='recording'&&listening.clip.phase==='hearing'&&listening.clip.lean>3)
   assert(listening.clip.weight< -5&&listening.clip.upper>7&&listening.clip.stride===1)
   assert.deepEqual(listening.clip.voice,[0,0,0])
   assert(listening.clip.held>.25)
   await tab.waitForTimeout(380)
   const continuing=(await inspect()).clip
   assert(continuing.held>listening.clip.held&&continuing.age===listening.clip.age)
   assert.notDeepEqual(continuing.face,listening.clip.face)
   assert(listening.clip.base==='listen'&&listening.clip.upperL< -80&&listening.clip.pinL===0)
   await tab.click('#interrupt')
   await toggle()
   assert.equal((await inspect()).micState,'')
   await tab.unroute('**/api/vad')
   await tab.evaluate(()=>{
     const trace=window.trace=[]
     function observe(){
       const {clip,playing}=companion.inspect()
       if(playing)trace.push([clip.at,clip.timed,clip.voice?.[0],clip.voice?.[1],clip.brow,clip.bow,clip.phase])
       requestAnimationFrame(observe)
     }
     observe()
   })
   const ask=async()=>{
     await tab.fill('#input','今天是星期几？现在几点了？')
     await tab.click('#chat-form button')
     await tab.waitForFunction(()=>window.trace.some(row=>row[1]&&row[2]>.3),null,{timeout:120000})
   }
   await ask()
   const dest=path.join(root,'Previews',version)
   await tab.screenshot({path:path.join(dest,'日语同步对话.png')})
   await tab.waitForFunction(()=>!companion.inspect().busy,null,{timeout:60000})
   const trace=await tab.evaluate(()=>window.trace.splice(0))
   const aligned=trace.filter(r=>r[1]),peak=Math.max(...aligned.map(r=>r[2]))
   const packets=aligned.filter((r,i)=>!i||r[0]<aligned[i-1][0]-.01).length
   const brow=Math.max(...aligned.map(r=>Math.abs(r[4]))),bow=Math.max(...aligned.map(r=>Math.abs(r[5])))
   assert(aligned.some(r=>r[6]==='reply'))
   const status={simulatedInput:true,heldLean:listening.clip.lean,frames:trace.length,aligned:aligned.length,peak,packets,brow,bow}
   assert(brow>.06&&bow>.35,'speech gestures missing')
   console.log(status)
   assert(peak>.40&&aligned.some(r=>r[2]<.1)&&packets>=2)
   await ask()
   await tab.click('#interrupt')
   await phase('interrupt')
   await tab.waitForFunction(()=>!companion.inspect().busy&&!companion.inspect().playing&&companion.inspect().clip.voice.every(x=>x===0))
   await tab.waitForFunction(()=>{const c=companion.inspect().clip;return c.brow===0&&c.bow===0})
   await tab.waitForTimeout(350)
   assert.deepEqual((await inspect()).clip.voice,[0,0,0])
   await tab.click('#scene-tab')
   for(const base of ['listen','think','wave']){
     await tab.locator('#choices button[data-pose="'+base+'"]').last().click()
     await tab.waitForFunction(id=>{
       const c=window.companion.inspect().clip
       return c.base===id&&c.age>.96&&c.age<1.7
     },base,{timeout:7000})
     const frame=(await inspect()).clip
     if(base==='listen')assert(frame.upperL< -80&&frame.stride>.96)
     if(base==='wave')assert(frame.stride<-.96)
     if(base==='think')assert(frame.upperL>47&&frame.upperL<55&&frame.reachDepthL>.32)
     if(base==='think'){
       await tab.waitForFunction(()=>{const c=companion.inspect().clip;return c.fore< -130&&c.upper< -56&&c.weight>4&&c.heelR>.8&&Math.abs(c.stride)<.01},null,{timeout:5000})
     }
     assert(frame.face[['listen','think','wave'].indexOf(base)]>.68)
   }
   await tab.goto(origin+'/?sync=1&rig=0711#outfit=normal')
   await tab.waitForFunction(()=>window.companion)
   assert.equal((await inspect()).clip.layerKit,true)
   assert.equal((await inspect()).clip.autoTransition,undefined)
   await tab.goto(origin+'/?sync=1&rig=0710#outfit=normal')
   await tab.waitForFunction(()=>window.companion)
   assert.equal((await inspect()).clip.actionKit,true)
   assert.equal((await inspect()).clip.layerKit,undefined)
   await tab.goto(origin+'/?sync=1&rig=079#outfit=normal')
   await tab.waitForFunction(()=>window.companion)
   assert.equal((await inspect()).clip.hairSurface,true)
   assert.equal((await inspect()).clip.actionKit,undefined)
   await tab.goto(origin+'/?sync=1&rig=078#outfit=normal')
   await tab.waitForFunction(()=>window.companion)
   assert.equal((await inspect()).clip.reentry,true)
   assert.equal((await inspect()).clip.hairSurface,undefined)
   await tab.goto(origin+'/?sync=1&rig=077#outfit=normal')
   await tab.waitForFunction(()=>window.companion)
   assert.equal((await inspect()).clip.sustained,true)
   assert.equal((await inspect()).clip.reentry,undefined)
   await tab.goto(origin+'/?sync=1&rig=076#outfit=normal')
   await tab.waitForFunction(()=>window.companion)
   assert.equal((await inspect()).clip.sleeveFlow,true)
   assert.equal((await inspect()).clip.sustained,undefined)
   await tab.goto(origin+'/?sync=1&rig=075#outfit=normal')
   await tab.waitForFunction(()=>window.companion)
   assert.equal((await inspect()).clip.sleeves,true)
   assert.equal((await inspect()).clip.sleeveFlow,undefined)
   await tab.goto(origin+'/?sync=1&rig=074#outfit=normal')
   await tab.waitForFunction(()=>window.companion)
   assert.equal((await inspect()).clip.fingers,true)
   assert.equal((await inspect()).clip.sleeves,undefined)
   await tab.goto(origin+'/?sync=1&rig=073#outfit=normal')
   await tab.waitForFunction(()=>window.companion)
   assert.equal((await inspect()).clip.handovers,true)
   assert.equal((await inspect()).clip.fingers,undefined)
   await tab.goto(origin+'/?sync=1&rig=072#outfit=normal')
   await tab.waitForFunction(()=>window.companion)
   assert.equal((await inspect()).clip.transfer,true)
   assert.equal((await inspect()).clip.handovers,undefined)
   await tab.goto(origin+'/?sync=1&rig=071#outfit=normal')
   await tab.waitForFunction(()=>window.companion)
   assert.equal((await inspect()).clip.centered,true)
   assert.equal((await inspect()).clip.transfer,undefined)
   await tab.goto(origin+'/?sync=1&rig=070#outfit=normal')
   await tab.waitForFunction(()=>window.companion)
   assert.equal((await inspect()).clip.variant,'B')
   assert.equal((await inspect()).clip.centered,undefined)
   await tab.goto(origin+'/?sync=1&rig=066#outfit=normal')
   await tab.waitForFunction(()=>window.companion)
   assert.equal((await inspect()).clip.renderer,'daily-live')
   assert.equal((await inspect()).clip.variant,undefined)
   await tab.goto(origin+'/#outfit=normal')
   await tab.waitForFunction(()=>window.companion)
   assert.equal((await inspect()).clip.renderer,'program5-v22')
   assert.deepEqual(errors,[])
   const dir=path.join(root,'Reports',version)
   fs.mkdirSync(dir,{recursive:true})
   fs.writeFileSync(path.join(dir,'live-check.json'),JSON.stringify({...status,interrupted:true,rollback066:true,rollback070:true,rollback071:true,rollback072:true,rollback073:true,rollback074:true,rollback075:true,rollback076:true,rollback077:true,rollback078:true,rollback079:true,rollback0710:true,rollback0711:true,classic:true},null,2))
   console.log('PASS: live audio, interrupt, old renderer')
 }finally{if(browser)await browser.close();child.kill()}
}
test().catch(e=>{console.error(e);process.exitCode=1})
