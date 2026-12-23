;(async function(){
'use strict'
const $=id=>document.getElementById(id)
const paths={
 full:'M4 9V4H9M15 4H20V9M20 15V20H15M9 20H4V15',
 restart:'M4 10a8 8 0 1 1 2 7M4 4v6h6',
 repeat:'M4 11V8a2 2 0 0 1 2-2h14m-4-4 4 4-4 4m4 3v3a2 2 0 0 1-2 2H4m4-4-4 4 4 4',
 pause:'M7 5h3v14H7zM14 5h3v14h-3z',play:'M7 4l13 8-13 8Z',
 ear:'M5 9a7 7 0 0 1 14 0c0 5-5 5-6 9a4 4 0 0 1-8-1m4-8a3 3 0 0 1 6 0c0 3-4 3-4 6',
 movie:'M5 5h14q2 0 2 2v10q0 2-2 2H5q-2 0-2-2V7q0-2 2-2ZM10 9l5 3-5 3Z',
 left:'M6 19c5 0 9-5 9-10M9 12l6-6 5 6M2 16q7-1 8-8',
 both:'M2 11v5l5 5h3v-4l-4-4M22 11v5l-5 5h-3v-4l4-4M12 2l1.6 4L18 8l-4.4 1.5L12 14l-1.6-4.5L6 8l4.4-2Z',
 guide:'M6 20l-3-5a1.5 1.5 0 0 1 2-2l3 2V5a1.5 1.5 0 1 1 3 0v6l7 1a2 2 0 0 1 2 2l-2 6ZM16 2v5M14 4h5',
 idle:'M12 2Q13 11 22 12Q13 13 12 22Q11 13 2 12Q11 11 12 2Z',
 nod:'M5 9a7 7 0 1 1 14 0 7 7 0 1 1-14 0M9 9h.5M14.5 9h.5M8 19l4 3 4-3',
 tilt:'M5 13a8 8 0 1 0 16 0 8 8 0 1 0-16 0M10 13h.3M15 11h.3M2 7Q3 3 8 2M2 3v4h4',
 lift:'M4 20h16M12 16V3M6 9l6-6 6 6',
 wave:'M8 11 5 6q-2-4 1-3l5 7-2-7q0-3 2-1l3 7-1-5q0-2 2-1l3 8V8q1-2 2 0v7q-2 10-11 5l-6-6q-1-3 2-2l4 3M17 1q4 1 5 5M2 17q0 3 4 5',
 talk:'M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H10l-5 3v-3a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM7 11h.4M12 11h.4M17 11h.4',
 greet:'M3 16l-1-7 6 4 4-9 4 9 6-4-1 7M4 19h16',
 confirm:'M5 12l5 5L20 6M20 12a9 9 0 1 1-6-9'
}
function icon(k){return '<svg aria-hidden="true" viewBox="0 0 24 24" fill="'+(['pause','play'].includes(k)?'currentColor':'none')+'" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[k]+'"/></svg>'}
document.querySelectorAll('[data-icon]').forEach(b=>b.insertAdjacentHTML('afterbegin',icon(b.dataset.icon)))
const {data}=window.ASSETS,images={}
let {lib,model}=window.ASSETS
await Promise.all(Object.entries(data).map(async([k,v])=>{
 const im=new Image();im.src=v;await im.decode();images[k]=im
}))
let engine=Qigong.create(model,lib),player=engine.player('idle')
let hands=engine.hands()
let footView=false,footSupport="",portrait=false,wind=1,windTarget=1,breeze=1,breezeTarget=1
const canvas=$('stage'),g=canvas.getContext('2d')
let scene=sceneFactory(Qigong,model,images)
let actionContacts=[]
let renderer='',detail=false,side='R',grip=0,contacts=[],hairContacts=[]
let paused=false,repeat=true,backdrop='dawn',prev=performance.now(),speed=1,dirty=true
const keys=['breath','blink','speaking','bones','flyaways','collision','hairCollision','sleeveMotion','armFollow']
let armMix=1
const config=()=>Object.fromEntries(keys.map(k=>[k,$(k).checked]))
// View-relative cursor coordinates keep both parts of the portrait close-up
// usable. Only pointer mode reads the pointer over this canvas.
const tracking=QigongGaze.preview()
let gaze=[0,0],sightPose=null,pointer=null,framing=null
function aim(){
 const mode=$('gaze').value
 if(mode!=='pointer'||!pointer||!framing){
   tracking.aim(0,0,mode==='action'?0:1)
   return
 }
 const {x,y,cut}=framing,[u,v]=pointer
 const lower=portrait&&v>=cut
 const centreX=(lower||detail) ? .5 : x,centreY=lower?(1+cut)/2:detail ? .5 : y
 const range=portrait?(lower?1-cut:cut):1
 tracking.aim((u-centreX)/.35,(v-centreY)/(.32*range))
}
function releasePointer(){pointer=null;aim()}
$('gaze').onchange=()=>{
 canvas.dataset.look=$('gaze').value
 releasePointer()
 dirty=true
}
canvas.addEventListener('pointermove',e=>{
 if($('gaze').value!=='pointer')return
 const rect=canvas.getBoundingClientRect()
 const scale=Math.min(rect.width/canvas.width,rect.height/canvas.height)
 const u=.5+(e.clientX-rect.left-rect.width/2)/(canvas.width*scale)
 const v=.5+(e.clientY-rect.top-rect.height/2)/(canvas.height*scale)
 if(u<0||u>1||v<0||v>1){releasePointer();return}
 pointer=[u,v];aim()
})
for(const event of ['pointerleave','pointercancel'])canvas.addEventListener(event,releasePointer)
window.addEventListener('blur',releasePointer)
let speechRamp=0,voice=[0,0,0],release=null
// Multimedia time is authoritative. The same PCM and phone boundaries
// are baked into the MP4 and the Blender take. No network or autoplay.
const take=window.QG_TAKE
const bytes=Uint8Array.from(atob(take.wav),ch=>ch.charCodeAt(0))
const driver=QigongJapanese.demo(bytes,take.track)
const dialogue=QigongConversation
let script=dialogue.rehearsal(engine,model,lib,driver)
let previews={showcase:QigongGesturePose.reel(engine,lib),sustain:dialogue.holdPreview(engine,model,lib),reentry:dialogue.reentryPreview(engine,model,lib)}
let holding=null
const activeScript=()=>holding?previews[holding]:script
const wavURL=data=>URL.createObjectURL(new Blob([data],{type:'audio/wav'}))
const regularURL=wavURL(bytes),dialogueURL=wavURL(dialogue.pad(bytes))
const audio=new Audio(regularURL)
let rehearsing=false,clock=0
const current=()=>rehearsing?clock:player.age
const duration=()=>rehearsing?activeScript().duration:player.duration
const sceneState=()=>rehearsing?activeScript().sample(clock):null
function seek(t){
 if(rehearsing)clock=Math.max(0,Math.min(t,activeScript().duration))
 else player.seek(t)
}
audio.preload='auto'
let dubbed=false,lastLine=null,attempt=0,resumeAfterHide=false
let delivery=null,deliveryMix=1,tailAge=0,tailStart=0,deliveryGain=0
$('delivery').onchange=()=>{
 if(paused)deliveryMix=Number($('delivery').checked)
 redraw()
}
function setDub(on){
 if(dubbed&&!on){tailStart=deliveryGain;tailAge=0}
 if(on){tailStart=0;deliveryMix=Number($('delivery').checked)}
 $('cycleControl').hidden=on;$('deliveryControl').hidden=!on
 dubbed=on;attempt++;resumeAfterHide=false
 if(!on){
   audio.pause()
   if(rehearsing){
     if(holding)$(holding).setAttribute('aria-pressed','false')
     rehearsing=false;holding=null;audio.src=regularURL
     $('conversation').setAttribute('aria-pressed','false')
   }
 }
 $('speaking').disabled=on
 $('dub').setAttribute('aria-pressed',String(on))
 $('dub').querySelector('span').textContent=on?'关闭播报':'日语播报'
 $('dub').title=on?'返回静音预览':'从头播放带日语配音的组合演示'
 $('audioMode').textContent=on?'日语口型同步':'静音预览'
}
function caption(t){
 const line=dubbed?driver.line(t):null
 if(line===lastLine)return
 lastLine=line
 const box=$('subtitle')
 box.hidden=!line
 box.querySelector('span').textContent=line?.[2]||''
 box.querySelector('strong').textContent=line?.[3]||''
}
function playDub(){
 const id=++attempt
 audio.playbackRate=speed;audio.loop=repeat
 audio.play().catch(()=>{
   if(!dubbed||id!==attempt)return
   setDub(false);playback(true);redraw()
   $('audioMode').textContent='播放失败，请重试'
 })
}
audio.onended=()=>{
 if(!dubbed||repeat||!audio.ended)return
 seek(duration());playback(true);redraw()
}
function startDub(conversation){
 $('speaking').checked=false;speechRamp=0;release=null
 choose('demo',true);player.seek(0)
 if(conversation){
   rehearsing=true;clock=0;audio.src=dialogueURL
   $('conversation').setAttribute('aria-pressed','true')
   $('demo').setAttribute('aria-pressed','false')
 }
 audio.currentTime=0;setDub(true);playback(false);redraw()
}
for(const id of Object.keys(previews))$(id).onclick=()=>{
 if(holding===id){choose('idle');return}
 if(id==='showcase'){
   const cue=sceneState(),snapshot=cue?{raw:cue.raw,prior:activeScript().sample(clock-1/120).raw,elapsed:cue.elapsed}:player.snapshot()
   previews.showcase=QigongGesturePose.reel(engine,lib,snapshot)
   setHand('auto',true)
 }
 $('speaking').checked=false;speechRamp=0;release=null
 choose('idle',true)
 holding=id;rehearsing=true;clock=0;tailStart=0;delivery=null
 $('speaking').disabled=true
 $(id).setAttribute('aria-pressed','true')
 $('audioMode').textContent=$(id).textContent+' · 静音预览'
 for(const b of Object.values(buttons))b.setAttribute('aria-pressed','false')
 playback(false);redraw()
}
$('conversation').onclick=()=>rehearsing&&!holding?choose('idle'):startDub(true)
$('dub').onclick=()=>{
 if(rehearsing&&!holding){choose('idle');return}
 if(dubbed){setDub(false);redraw();return}
 startDub(false)
}
// Freeze the outgoing vowel on release. Advancing the loop could start
// another syllable in the middle of an interrupt, especially from a rest.
function stopCycle(){
 if(speechRamp>0)release={voice,amount:speechRamp}
}
function compactPreview(){
 return !holding&&!dubbed&&!detail&&!portrait&&!footView&&!!lib.actions[player.id]?.depthSides?.length
}
let compact=false
function redraw(){
 if(compact!==compactPreview())layout()
 const width=720*canvas.width/canvas.height
 const cue=sceneState(),state=config(),raw=hands.sample(cue?.raw??player.sample())
 const weight=speechRamp*speechRamp*(3-2*speechRamp)
 if(dubbed)delivery=cue?cue.delivery:driver.motion(player.age,model.joints)
 deliveryGain=dubbed?deliveryMix*deliveryMix*(3-2*deliveryMix)*(cue?cue.gain:1):tailStart*QigongProsody.release(tailAge)
 const p=engine.decorate(raw,cue?.elapsed??player.elapsed,{...state,armGain:armMix*armMix*(3-2*armMix),wind,breeze,look:tracking.value,tracking:tracking.flow,
    speechMix:weight,release,delivery,deliveryGain,articulation:cue?cue.voice:dubbed?driver.sample(player.age):null})
 caption(cue?clock-dialogue.lead:player.age)
 voice=p.voice
 p.flyaways=state.flyaways
 g.setTransform(canvas.height/720,0,0,canvas.height/720,(canvas.width-canvas.height*2/3)/2,0)
 g.imageSmoothingEnabled=true;g.imageSmoothingQuality='high'
 const split=Math.min(492,Math.max(393,width*.677+85))
 if(dubbed)$('subtitle').style.setProperty('--portrait-gap',(100-split/7.2)+'%')
 if(footView){
    // A fixed camera keeps the floor still when the hips shift.
    const zoom=Math.min(1.89,width/235)
    g.translate(240,720);g.scale(zoom,zoom);g.translate(-240,-720)
 }else if(portrait){
    const zoom=Math.min(width/448,(split-70)/283)
    g.translate(240,(split+62)*.5);g.scale(zoom,zoom);g.translate(-241,-137)
 }else if(detail){
    const q=Qigong.solve(model,p),[x,y]=side==='R'?q.points[5]:q.left[3]
    const zoom=Math.min(width/165,4.45)
    g.translate(240,360);g.scale(zoom,zoom);g.translate(-x,-y)
 }
 const frame=scene(g,p,{...state,backdrop,width,detail:detail||portrait})
 const eye=Qigong.xy(frame.head,[241,114])
 const centrePx=g.getTransform().transformPoint({x:eye[0],y:eye[1]})
 gaze=frame.gaze
 sightPose={tilt:frame.pose.tilt,turn:frame.pose.turn,bow:frame.pose.bow,neck:frame.points[1],hip:frame.spine?.hip}
 framing={x:centrePx.x/canvas.width,y:centrePx.y/canvas.height,cut:split/720}
 if(pointer)aim()
 if(portrait){
   // Inspect the entire moving silhouette and the eyes at the exact same
   // timestamp, with a single pose solve and no second animation clock.
   const pt=centrePx
   const w=canvas.width,h=canvas.height,cut=Math.round(split*h/720)
   const scale=g.getTransform().a
   const sw=Math.min(w,Math.max(164,105*w/(h-cut))*scale),sh=sw*(h-cut)/w
   g.save();g.resetTransform()
   g.drawImage(canvas,pt.x-sw*.5,pt.y-sh*.5,sw,sh,0,cut,w,h-cut)
   g.fillStyle='#fffaf7';g.fillRect(0,cut-4,w,8)
   g.restore()
 }
 renderer=frame.renderer;grip=frame.grip.weight
 $('shoulderReadout').hidden=!state.bones||!frame.girdle
 if(state.bones&&frame.girdle){
   const angles=k=>['R','L'].map(side=>(side==='R'?'右  ':'左  ')+frame.girdle[side][k].toFixed(1)+'°').join('      ')
   $('clavicleAngles').textContent=angles('elevation')
   $('scapulaAngles').textContent=angles('rotation')
   if(frame.legs){
     const {R,L}=frame.legs,r=Math.round(100*R.weight)
     $('kneeAngles').textContent='右  '+R.flex.toFixed(1)+'°      左  '+L.flex.toFixed(1)+'°'
     $('legLoads').textContent='右  '+r+'%      左  '+(100-r)+'%'
   }
   if(frame.spine){
     const {chest,flex,lumbar,roll}=frame.spine
     const fmt=x=>(Math.abs(x)<.05?0:x).toFixed(1)
     $('chestAngles').textContent='侧弯 '+fmt(chest)+'°    '+(flex<-.05?'上提 ':'下沉 ')+fmt(Math.abs(flex))+' px'
     $('hipAngles').textContent='腰 '+fmt(lumbar)+'°    胯 '+fmt(roll)+'°'
   }
 }
 const {groundR:r,groundL:l}=frame
 footSupport=r.lift>.05||r.heel>.08?'左脚支撑':l.lift>.05||l.heel>.08?'右脚支撑':'双脚着地'
 actionContacts=frame.actionContacts
 contacts=frame.clothContact.contacts
 hairContacts=frame.hairContact.contacts
 $('hairCollision').disabled=wind===0
 $('sleeveMotion').disabled=!state.collision
 $('contactHint').hidden=!state.bones
 $('overlayTitle').hidden=state.bones
 const d=duration(),t=current()
 $('time').max=d;$('time').value=t;$('time').style.setProperty('--pos',100*t/d+'%')
 $('clock').textContent=t.toFixed(2)+' / '+d.toFixed(2)+' s'
 const expression=dialogue.names[cue?.phase]||engine.expressionLabel(cue?.base??player.id,cue?.age??player.age)
 if($('expression').value!==expression)$('expression').value=expression
 const a=lib.actions[player.id],last=a.markers?.findLast(m=>t>=m[0])
 $('active').textContent=footView?footSupport:state.bones?(grip>.99?'轻扶围巾':grip>.01?'松手 / 回位':'自由活动'):cue?(holding==='showcase'?lib.actions[cue.base].title:holding==='reentry'?dialogue.reentryLabel(cue):holding&&cue.phase==='reply'?'挥手问候':dialogue.labels[cue.phase]):(last?last[1]:a.title)
 dirty=false
}
function focusFeet(active){
 footView=active
 $('footView').setAttribute('aria-pressed',String(active))
 $('footView').textContent=active?'返回全身':'脚步特写'
 dirty=true
}
$('footView').onclick=()=>{focusHand(false);focusFace(false);focusFeet(!footView);redraw()}
function focusFace(active){
 if(active)focusFeet(false)
 portrait=active
 $('portrait').setAttribute('aria-pressed',String(active))
 $('portrait').textContent=active?'返回全身':'头部特写'
 dirty=true
}
$('portrait').onclick=()=>{focusHand(false);focusFace(!portrait);redraw()}
$('wind').onchange=()=>{
 const mode=$('wind').value
 windTarget=mode==='still'?1:Number(mode)
 breezeTarget=mode==='still'?0:windTarget
 dirty=true
}
function focusHand(active){
 if(active){focusFace(false);focusFeet(false)}
 detail=active
 if(!active)side='R'
 $('side').hidden=!active
 $('side').textContent=side==='R'?'查看画面右手':'查看画面左手'
 $('detail').setAttribute('aria-pressed',String(active))
 $('detail').querySelector('span').textContent=active?'返回全身':'手部特写'
 dirty=true
}
$('side').onclick=()=>{side=side==='R'?'L':'R';focusHand(true);redraw()}
$('detail').onclick=()=>{focusHand(!detail);redraw()}
function layout(){
 const box=canvas.parentElement.getBoundingClientRect()
 // Keep full resolution for close-ups and audio takes. The small silent
 // depth preview need only supersample its actual displayed footprint.
 compact=compactPreview()
 const h=compact?Math.min(1260,Math.max(720,6*Math.ceil(box.height*devicePixelRatio*1.2/6))):1260
 const w=Math.max(h*2/3,Math.round(h*box.width/box.height))
 canvas.width=w;canvas.height=h;dirty=true
}
new ResizeObserver(layout).observe(canvas.parentElement)
function playback(stop){
 paused=stop;prev=performance.now()
 if(dubbed){
   if(stop){attempt++;audio.pause()}
   else playDub()
 }
 const str=paused?'播放':'暂停'
 $('play').innerHTML=icon(stop?'play':'pause');$('play').title=str;$('play').setAttribute('aria-label',str)
}
const buttons={demo:$('demo')}
for(const id of ['akimbo','bashful','shrug','bounce','conjure']){
 const b=document.createElement('button');b.id='act-'+id;b.textContent=lib.actions[id].title
 $('newGestures').append(b);buttons[id]=b
}
const order=['both','left','guide','idle','nod','tilt','lift','wave','listen','talk','greet','confirm']
for(const id of order){
 const b=document.createElement('button');b.innerHTML=icon(id==='listen'?'ear':id)+lib.actions[id].title;b.id='act-'+id
 $('buttons').append(b);buttons[id]=b
}
function choose(id,instant=false,releaseVoice=false,source=null){
 const cue=sceneState()
 const snapshot=source??(cue&&!instant?{raw:cue.raw,prior:activeScript().sample(clock-1/120).raw,elapsed:cue.elapsed}:null)
 if(holding)setDub(false)
 else if(dubbed){
   setDub(false)
   if(!instant){speechRamp=1;stopCycle();releaseVoice=true}
 }
 player.play(id,instant,releaseVoice,snapshot)
 for(const [key,b] of Object.entries(buttons))b.setAttribute('aria-pressed',String(id===key))
 playback(false);redraw()
}
for(const [k,b] of Object.entries(buttons))b.onclick=()=>choose(k)
buttons.think=$('act-think')
buttons.think.onclick=()=>choose('think')
const handButtons={}
function setHand(id,instant=false){
 hands.set(id,sceneState()?.raw??player.sample(),instant)
 for(const [name,b] of Object.entries(handButtons))b.setAttribute('aria-pressed',String(name===id))
 dirty=true
}
for(const [id,item] of Object.entries({auto:{title:'跟随'},...lib.handPoses})){
 const b=document.createElement('button')
 b.textContent=item.title;b.id='hand-'+id;b.addEventListener('click',()=>setHand(id))
 $('hands').append(b);handButtons[id]=b
}
setHand('auto',true)
function cut(){
 if($('speaking').checked)stopCycle()
 $('speaking').checked=false;setHand('auto')
 choose('listen',false,!!release)
}
$('cut').onclick=cut
$('repeat').onclick=()=>{repeat=!repeat;audio.loop=repeat;$('repeat').setAttribute('aria-pressed',String(repeat))}
$('restart').onclick=()=>{if(dubbed)audio.currentTime=0;seek(0);playback(false);redraw()}
$('play').onclick=()=>{
 if(paused&&current()>=duration()){seek(0);if(dubbed)audio.currentTime=0}
 playback(!paused);redraw()
}
$('speed').onchange=()=>{speed=Number($('speed').value);audio.playbackRate=speed}
$('time').oninput=e=>{playback(true);seek(+e.target.value);if(dubbed)audio.currentTime=current();redraw()}
for(const k of keys)$(k).onchange=redraw
$('armFollow').onchange=()=>{
 if(paused)armMix=Number($('armFollow').checked)
 redraw()
}
$('speaking').onchange=()=>{
 if($('speaking').checked)release=null
 else stopCycle()
 redraw()
}
const views={}
function changeView(k){
 backdrop=k
 for(const [key,b] of Object.entries(views))b.setAttribute('aria-pressed',String(key===k))
 redraw()
}
for(const [id,label] of [['dawn','晨光'],['night','星夜'],['room','卧室'],['plain','素色']]){
 const b=document.createElement('button'),pic=document.createElement('span')
 if(data[id])pic.style.backgroundImage='url('+data[id]+')'
 else pic.style.background='linear-gradient(135deg,#dfd4ed,#ffefec)'
 b.append(pic,document.createTextNode(label))
 b.onclick=()=>changeView(id);$('views').appendChild(b);views[id]=b
}
$('reset').onclick=()=>{
 setDub(false)
 for(const k of keys)$(k).checked=$(k).defaultChecked
 armMix=1
 speechRamp=0;release=null
 delivery=null;tailStart=0;deliveryMix=1;$('delivery').checked=true
 $('gaze').value='action';canvas.dataset.look='action';pointer=null;tracking.reset()
 speed=1;$('speed').value='1';repeat=true;$('repeat').setAttribute('aria-pressed','true')
 $('wind').value='1';wind=windTarget=breeze=breezeTarget=1;focusFace(false);focusFeet(false)
 focusHand(false);setHand('auto',true);changeView('dawn');player.seek(0);choose('idle',true)
}
// All preview paths must see the same new channel list. Recreate the
// independent clocks only after the entire candidate library validates.
function useLibrary(candidate,nextId){
 // Preserve the paused frame and its tangent before replacing the player.
 // A new binding starts inactive. Clearing the library still resets the rig.
 const cue=sceneState()
 const sample=cue?{raw:cue.raw,prior:activeScript().sample(Math.max(0,clock-1/120)).raw,elapsed:cue.elapsed}:player.snapshot()
 const {engine:next,model:atlas,lib:library}=candidate
 const rehearsal=dialogue.rehearsal(next,atlas,library,driver)
 const silent={showcase:QigongGesturePose.reel(next,library),sustain:dialogue.holdPreview(next,atlas,library),reentry:dialogue.reentryPreview(next,atlas,library)}
 const nextScene=sceneFactory(Qigong,atlas,images)
 setDub(false)
 engine=next;player=engine.player('idle');hands=engine.hands()
 lib=library;model=atlas;scene=nextScene;script=rehearsal;previews=silent
 $('speaking').checked=false;speechRamp=0;release=null;delivery=null;tailStart=0
 setHand('auto',true)
 if(candidate.ids){
   choose(nextId||'idle',false,true,sample)
   if(!nextId)playback(true)
 }else{choose('idle',true);playback(true)}
}
QigongPackPanel.setup($,{
 current:()=>({model,lib,engine,id:player.id}),
 preview:id=>{setHand('auto',true);choose(id)},
 install:useLibrary,
 scene:atlas=>sceneFactory(Qigong,atlas,images),
 background:()=>backdrop,
 pause:()=>playback(true),
 resume:()=>playback(false),
 playing:()=>!paused
})
$('full').onclick=async()=>{
 try{
   if(document.fullscreenElement)await document.exitFullscreen()
   else await document.documentElement.requestFullscreen()
 }catch{$('full').hidden=true}
}
document.onkeydown=e=>{
 if(e.repeat||$('packDialog').open)return
 if(e.code==='Space'&&!['BUTTON','SELECT','INPUT'].includes(e.target.tagName)){e.preventDefault();$('play').click()}
 if(e.key==='Escape'&&!document.fullscreenElement)cut()
}
document.onvisibilitychange=()=>{
 prev=performance.now()
 if(!dubbed)return
 if(document.hidden){resumeAfterHide=!paused;attempt++;audio.pause()}
 else if(resumeAfterHide&&!paused){resumeAfterHide=false;playDub()}
}
function frame(now){
 const dt=Math.max(0,(now-prev)*.001);prev=now
 if((wind!==windTarget||breeze!==breezeTarget)&&!document.hidden){
   breeze=breezeTarget+(breeze-breezeTarget)*Math.exp(-dt*12)
   if(Math.abs(breeze-breezeTarget)<.002)breeze=breezeTarget
   wind=windTarget+(wind-windTarget)*Math.exp(-dt*12)
   if(Math.abs(wind-windTarget)<.002)wind=windTarget
   dirty=true
 }
 const enabled=Number($('delivery').checked)
 if(dubbed&&deliveryMix!==enabled&&!document.hidden){
   const step=Math.min(.045,dt)/.22
   deliveryMix=enabled?Math.min(1,deliveryMix+step):Math.max(0,deliveryMix-step)
   dirty=true
 }
 if(!dubbed&&tailStart&&!document.hidden){
   tailAge+=dt
   if(tailAge>=.32){tailStart=0;delivery=null}
   dirty=true
 }
 const armTarget=Number($('armFollow').checked)
 if(armMix!==armTarget&&!document.hidden){
   const step=Math.min(dt,.05)/.24
   armMix=paused?armTarget:armTarget?Math.min(1,armMix+step):Math.max(0,armMix-step)
   dirty=true
 }
 const target=Number($('speaking').checked)
 if(speechRamp!==target&&!document.hidden){
   const step=Math.min(.04,dt)/.145
   speechRamp=target?Math.min(1,speechRamp+step):Math.max(0,speechRamp-step*(release?.amount??1))
   if(!speechRamp)release=null
   dirty=true
 }
 if(tracking.moving&&!document.hidden){tracking.advance(dt);dirty=true}
 if(hands.moving&&!document.hidden){hands.advance(dt);dirty=true}
 if(!paused&&!document.hidden){
    if(dubbed)seek(audio.currentTime)
    else if(holding){
      // A stalled paint must not skip the whole reversal. Only slow down
      // a silent replay. Seeks and the audio-driven clock stay exact.
      const next=clock+Math.min(dt,.08)*speed
      if(holding==='showcase'&&repeat&&next>=duration()){
        const s=activeScript(),end=s.sample(s.duration)
        previews.showcase=QigongGesturePose.reel(engine,lib,{raw:end.raw,prior:s.sample(s.duration-1/120).raw,elapsed:end.elapsed})
      }
      seek(repeat?next%duration():next)
    }else{
      const step=lib.actions[player.id]?.extension?Math.min(dt,.05):dt
      player.advance(step*speed,repeat)
    }
    if(!repeat&&current()>=duration())playback(true)
    dirty=true
 }
 if(dirty)redraw()
 requestAnimationFrame(frame)
}
window.inspectPose=()=>({variant:model.scarfB?'B':'A',renderer,dubbed,deliveryGain,brow:(delivery?.brow||0)*deliveryGain,bow:(delivery?.bow||0)*deliveryGain,audioTime:audio.currentTime,audioPaused:audio.paused,subtitle:lastLine?.[3]||'',voice,speechRamp,gaze,sightPose,gazeMode:$('gaze').value,tracking:tracking.moving,contacts,actionContacts,hairContacts,detail,portrait,footView,footSupport,wind,breeze,expression:$('expression').value,side,grip,id:holding||(rehearsing?'conversation':player.id),held:sceneState()?.held??player.held,phase:sceneState()?.phase,age:current(),duration:duration(),paused,repeat,speed,backdrop,hand:hands.id,handMoving:hands.moving,raw:hands.sample(sceneState()?.raw??player.sample()),...config()})
layout();changeView('dawn');choose('idle',true);$('loading').hidden=true
requestAnimationFrame(frame)
})().catch(e=>{document.getElementById('loading').textContent='加载失败，'+e.message;console.error(e)})
