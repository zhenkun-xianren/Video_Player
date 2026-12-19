// The workshop exports ordinary contact tracks. Dragging uses the same
// solver with a temporary pose, never mutating the current library.
;(function(global){
'use strict'
function setup($,host,commit,download){
 const kit=global.QigongActionKit,rig=global.Qigong,examples=global.QG_TARGETS
 const dialog=$('packDialog'),canvas=$('targetCanvas'),ctx=canvas.getContext('2d')
 const inputs=$('targetBuilder'),clock=$('targetTime'),toggle=$('targetPause')
 const inspector=global.QigongArmInspector.setup($,'target',time=>{
   pause();t=time;sample()
 })
 let follow='auto'
 const modes=[...$('followModes').querySelectorAll('button')]
 function mode(v){
   follow=v
   for(const btn of modes)btn.setAttribute('aria-pressed',String(btn.dataset.follow===v))
 }
 for(const btn of modes)btn.onclick=()=>{mode(btn.dataset.follow);change()}
 const rows=[],presets=[],colors={R:'#a92f62',L:'#17736e'}
 let shown=false,playing=false,last=0,t=0,frame,selected,base,draw,trial,drag=null
 const pad=v=>Number(v.toFixed(4))
 const say=(s,error=false)=>{$('targetResult').textContent=s;$('targetResult').dataset.error=String(error)}
 function field(group,title,el){
   const label=document.createElement('label')
   label.append(title,el);group.append(label)
   return el
 }
 for(const hand of ['R','L']){
   const box=document.createElement('div'),heading=document.createElement('div')
   box.className='targetBox';box.style.setProperty('--arm',colors[hand])
   const on=document.createElement('input'),label=document.createElement('label')
   on.type='checkbox';on.id='targetOn'+hand
   const title=hand==='R'?'右手':'左手'
   label.append(on,title+(hand==='R'?' · 画面左侧':' · 画面右侧'))
   const feedback=document.createElement('span')
   feedback.id='targetInfo'+hand;heading.append(label,feedback)
   const group=document.createElement('div');group.className='targetFields'
   box.append(heading,group);$('targetHands').append(box)
   function choice(id,label,opts){
     const el=field(group,label,document.createElement('select'))
     el.id=id+hand
     for(const [k,v]of Object.entries(opts))el.add(new Option(v,k))
     return el
   }
   const point=choice('targetPoint','触点',{index:'食指',palm:'掌心'})
   const source=choice('targetSpace','目标位置',{stage:'画面定点',temple:'额侧',ear:'耳边',chin:'下巴',scarf:'围巾',bow:'领结'})
   function axis(k,max){
     const input=field(group,k,document.createElement('input'))
     input.type='number';input.min=0;input.max=max;input.step=1;input.id='target'+k+hand
     return input
   }
   const x=axis('X',480),y=axis('Y',720)
   const row={hand,title,on,point,source,x,y,box,feedback}
   rows.push(row)
   box.onpointerdown=()=>{selected=row}
 }
 function pause(){
   playing=false;cancelAnimationFrame(frame)
   toggle.textContent='▶';toggle.setAttribute('aria-label','继续试播')
 }
 function paint(scene,model,p,staticPose){
   const q=scene(ctx,p,{backdrop:host.background()})
   inspector.pose(q)
   if(staticPose)draw.blocked=q.avoidance.blocked
   if($('targetGuides').checked)QigongCoordination.guides(ctx,rig,model,q)
   for(const r of rows){
     if(!r.on.checked){r.feedback.textContent='跟随原姿势';continue}
     const target=r.source.value==='stage'?[+r.x.value,+r.y.value]:kit.anchor(model,q,r.source.value)
     const [x,y]=target,right=r.hand==='R'
     const points=right?q.points.slice(2):q.left
     const tip=kit.probe(model,right?q.hand:q.handL,right?q.rightHand:q.leftHand,r.hand,r.point.value)
     const gap=Math.hypot(x-tip[0],y-tip[1])
     r.position=target;r.error=gap
     r.feedback.textContent=gap<.08?'已到达':(staticPose?'超出范围 ':'距目标 ')+gap.toFixed(1)+' px'
     if(!$('targetGuides').checked)continue
     ctx.save()
     const color=staticPose&&gap>.08?'#c83830':colors[r.hand]
     ctx.beginPath();ctx.moveTo(...points[0])
     ctx.lineTo(...points[1]);ctx.lineTo(...points[2]);ctx.lineTo(...tip)
     ctx.lineJoin='round';ctx.strokeStyle='#fff9';ctx.lineWidth=5;ctx.stroke()
     ctx.strokeStyle=color;ctx.lineWidth=2;ctx.stroke()
     for(const pt of points.slice(0,3)){
       ctx.beginPath();ctx.arc(...pt,4,0,2*Math.PI);ctx.fillStyle='#fff';ctx.fill();ctx.stroke()
     }
     ctx.beginPath();ctx.arc(x,y,11,0,Math.PI*2);ctx.lineWidth=6;ctx.strokeStyle='white';ctx.stroke()
     ctx.strokeStyle=color;ctx.lineWidth=3.5;ctx.stroke()
     ctx.beginPath();ctx.arc(x,y,3.5,0,Math.PI*2);ctx.fillStyle=color;ctx.fill()
     ctx.restore()
   }
 }
 function recipe(){
   const id=$('targetId').value.trim(),title=$('targetName').value.trim()
   const values=['Rise','Hold','Fall'].map(k=>$('target'+k).valueAsNumber)
   const [up,stay,down]=values,duration=pad(up+stay+down)
   if(![up,stay,down].every(Number.isFinite)||up<.3||down<.3||stay<0||duration>60)
     throw Error('伸手和收手各至少 0.3 秒，停留可为 0 秒，总时长不能超过 60 秒。')
   const anchors={},contacts=[]
   for(const r of rows){
     if(!r.on.checked)continue
     let target=r.source.value
     if(target==='stage'){
       const at=[r.x.valueAsNumber,r.y.valueAsNumber]
       if(!at.every(Number.isFinite)||at[0]<0||at[0]>480||at[1]<0||at[1]>720)
         throw Error('请把目标放在画面内。X 范围 0–480，Y 范围 0–720。')
       target=id+'_'+r.hand
       anchors[target]={bone:'stage',at}
     }
     const keys=[[0,0],[up,1]]
     if(stay>0)keys.push([pad(up+stay),1])
     keys.push([duration,0])
     contacts.push({hand:r.hand,point:r.point.value,target,mode:'reach',follow,keys})
   }
   if(!contacts.length)throw Error('请启用一只手或两只手。')
   return {schema:1,rig:'daily-b',anchors,actions:[{id,title,duration,contacts,rhythm:$('targetRhythm').value}]}
 }
 function updateTime(){
   clock.value=t;$('targetClock').textContent=t.toFixed(2)+' s'
 }
 function inspect(){
   pause();trial=null;inspector.review(null);clock.disabled=toggle.disabled=true
   $('targetBadge').textContent='目标位置'
   $('targetTotal').textContent=''
   for(const r of rows){
     const off=!r.on.checked
     r.box.dataset.off=String(off)
     r.point.disabled=r.source.disabled=off
     r.x.disabled=r.y.disabled=off||r.source.value!=='stage'
     if(!r.x.disabled)continue
     if(r.source.value!=='stage'){r.x.value='';r.y.value=''}
   }
   try{
     const {anchors,actions:[a]}=recipe(),B=base.model.scarfB
     const temp={...base.model,scarfB:{...B,targets:{...B.targets,...anchors},spatial:true,
       bindings:a.contacts.map(c=>({...c,channel:'preview'+c.hand,spatial:true}))}}
     const p={...base.engine.pose('idle',0),previewR:1,previewL:1}
     draw??={model:temp,scene:host.scene(temp)}
     // Reuse the temporary atlas when only target coordinates change.
     Object.assign(draw.model.scarfB,temp.scarfB)
     paint(draw.scene,draw.model,p,true)
     t=a.contacts[0].keys[1][0];clock.max=a.duration;updateTime()
     $('targetTotal').textContent='总长 '+a.duration.toFixed(2)+' 秒'
     const miss=rows.find(r=>r.on.checked&&r.error>=.08)
     if(miss)say(miss.title+'够不到目标，请往肩膀附近移动，或换另一只手。',true)
     else if(draw.blocked)say('双臂的固定落点冲突，请将两个圆环分开。',true)
     else say(follow==='auto'?'拖动圆环调整目标。视线会跟随画面定点，接触脸部时保持正视。':follow==='viewer'?'身体跟随目标，眼睛看向观众。':'沿用 V0.7.13 的重心和视线处理，便于对照。')
   }catch(e){say(e.message,true)}
 }
 function sample(){
   if(!trial)return
   const {engine,model}=trial.next
   const raw=engine.pose(trial.action.id,t)
   paint(trial.scene,model,engine.decorate(raw,t,{wind:1,breeze:.3,air:t}),false)
   updateTime()
 }
 function play(){
   pause();playing=true;last=performance.now()
   toggle.textContent='Ⅱ';toggle.setAttribute('aria-label','暂停试播')
   function tick(now){
     if(!shown||!trial||!playing)return
     if(!document.hidden)t=(t+Math.max(0,Math.min((now-last)*.001,.08)))%trial.action.duration
     last=now;sample();frame=requestAnimationFrame(tick)
   }
   frame=requestAnimationFrame(tick)
 }
 function run(mode){
   pause()
   try{
     if(!trial){
       const pack=recipe(),action=pack.actions[0]
       const next=kit.install(rig,base.model,base.lib,pack)
       trial={action,pack,next,scene:host.scene(next.model)}
     }
     const {action,pack,next}=trial
     if(mode==='add'){commit(next,action.id);return}
     if(mode==='download'){download(pack,action.id+'.json');say('已导出 '+action.id+'.json。');return}
     inspector.review(next.checks.find(c=>c.id===action.id))
     clock.disabled=toggle.disabled=false;clock.max=action.duration
     $('targetBadge').textContent='静音试播'
     t=0;sample();play();say('预检通过。拖动进度条可以检查伸手、接触和收手。')
   }catch(e){say(e.message,true)}
 }
 function load(i){
   const a=examples.actions[i]
   let id=a.id,n=2
   while(Object.hasOwn(base.lib.actions,id))id=a.id+'_'+n++
   $('targetId').value=id;$('targetName').value=a.title
   $('targetRhythm').value=a.rhythm??'natural'
   mode(a.contacts[0].follow||'auto')
   const keys=a.contacts[0].keys
   $('targetRise').value=keys[1][0];$('targetHold').value=pad(keys[2][0]-keys[1][0])
   $('targetFall').value=pad(a.duration-keys[2][0])
   for(const r of rows){
     const c=a.contacts.find(v=>v.hand===r.hand)
     r.on.checked=!!c;r.point.value=c?.point||'index'
     const anchor=examples.anchors[c?.target]
     r.source.value=anchor||!c?'stage':c.target
     r.x.value=anchor?.at[0]??(r.hand==='R'?73:405);r.y.value=anchor?.at[1]??164
   }
   selected=rows.find(r=>r.on.checked)
   presets.forEach((tab,k)=>tab.setAttribute('aria-pressed',String(i===k)))
   inspect()
 }
 function change(){
   for(const btn of presets)btn.setAttribute('aria-pressed','false')
   inspect()
 }
 function move(e){
   if(!drag||drag.id!==e.pointerId)return
   const rect=canvas.getBoundingClientRect(),r=drag.row
   r.x.value=Math.round(Math.max(0,Math.min(480,480*(e.clientX-rect.left)/rect.width)))
   r.y.value=Math.round(Math.max(0,Math.min(720,720*(e.clientY-rect.top)/rect.height)))
   r.source.value='stage';change()
 }
 canvas.onpointerdown=e=>{
   const rect=canvas.getBoundingClientRect()
   const x=480*(e.clientX-rect.left)/rect.width,y=720*(e.clientY-rect.top)/rect.height
   const candidates=rows.filter(r=>r.on.checked)
   if(!candidates.length)return
   const distance=r=>Math.hypot(x-(r.position?.[0]??0),y-(r.position?.[1]??0))
   const near=candidates.sort((a,b)=>distance(a)-distance(b))[0]
   selected=distance(near)<35||!selected?.on.checked?near:selected
   drag={row:selected,id:e.pointerId};canvas.setPointerCapture(e.pointerId);move(e)
 }
 canvas.onpointermove=move
 canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=()=>{drag=null}
 for(const [i,a]of examples.actions.entries()){
   const b=document.createElement('button')
   b.textContent=a.title;b.onclick=()=>load(i);presets.push(b);$('targetPresets').append(b)
 }
 inputs.addEventListener('input',e=>{
   if(e.target===clock||e.target===$('targetGuides'))return
   for(const r of rows)if(e.target===r.source&&r.source.value==='stage'){
     r.x.value=Math.round(r.position?.[0]??240);r.y.value=Math.round(r.position?.[1]??200)
   }
   change()
   if(e.target===$('targetRhythm'))run('play')
 })
 $('targetGuides').onchange=()=>trial&&!clock.disabled?sample():inspect()
 clock.oninput=()=>{pause();t=clock.valueAsNumber;sample()}
 toggle.onclick=()=>playing?pause():play()
 $('targetTest').onclick=()=>run('play')
 $('targetAdd').onclick=()=>run('add')
 $('targetDownload').onclick=()=>run('download')
 function open(){
   shown=true;dialog.classList.add('composing')
   $('packTargets').setAttribute('aria-pressed','true')
   $('packShelf').setAttribute('aria-pressed','false')
   $('packLibrary').hidden=true;inputs.hidden=false
   const current=host.current()
   if(base?.lib!==current.lib){base=current;draw=null;load(0)}
   else inspect()
 }
 function close(){
   if(!shown)return
   shown=false;pause();drag=null
   inputs.hidden=true;dialog.classList.remove('composing')
   $('packTargets').setAttribute('aria-pressed','false')
 }
 return {open,close}
}
global.QigongTargetEditor={setup}
})(globalThis)
