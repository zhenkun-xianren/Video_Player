// The editor produces ordinary, validated JSON. It has its own player
// and drawing surface, independent of the main conversation clock.
;(function(global){
'use strict'
const layers=global.QigongActionLayers,kit=global.QigongActionKit
const colors={head:'#c5587d',body:'#956799',armR:'#bd763d',armL:'#337e80',feet:'#536ea1',face:'#a7435a'}
function setup($,host,commit,download){
 const dialog=$('packDialog'),canvas=$('mixStage'),ctx=canvas.getContext('2d')
 const presets=global.QG_MIXES.actions,rows=[],tabs=[]
 const from=$('mixFrom'),cut=$('mixCut')
 const sides=['R','L']
 for(const side of sides)for(const field of ['mixHair','mixDepth'])$(field+side).onchange=()=>{markDirty();execute('play')}
 const orient=$('mixOrient'),incline=$('mixIncline')
 function posture(){
   const turn=+orient.value,bend=+incline.value
   $('orientValue').textContent=turn?(turn>0?'向右 ':'向左 ')+Math.abs(turn)+'%':'居中'
   $('inclineValue').textContent=bend?(bend>0?'前俯 ':'抬头 ')+Math.abs(bend)+'%':'自然'
 }
 orient.oninput=incline.oninput=()=>{posture();markDirty()}
 let preview=null
 let active=false,library,trial,playing=false,t=0,last=0,frame,dirty=true
 const inspector=global.QigongArmInspector.setup($,'mix',time=>{
   pause();t=time;paint()
 })
 function message(s,error=false){$('mixResult').textContent=s;$('mixResult').dataset.error=String(error)}
 function pause(){
   playing=false;cancelAnimationFrame(frame)
   $('mixPlay').textContent='▶';$('mixPlay').setAttribute('aria-label','播放预览')
 }
 function paint(){
   if(!trial)return
   const {next,scene,action}=trial
   const raw=preview?preview.sample(t):next.engine.pose(action.id,t)
   const p=next.engine.decorate(raw,t,{wind:1,breeze:.48,air:t})
   $('mixBadge').textContent=preview?(t<preview.lead?'前一动作 · '+library.actions[from.value].title:'衔接后 · '+action.title):'静音预览'
   inspector.pose(scene(ctx,p,{backdrop:host.background()}))
   $('mixTime').value=t
   $('mixClock').textContent=(t-(preview?.lead||0)).toFixed(2)+' s'
 }
 function play(){
   pause();playing=true;last=performance.now()
   $('mixPlay').textContent='Ⅱ';$('mixPlay').setAttribute('aria-label','暂停预览')
   function tick(now){
     if(!active||!playing||!trial)return
     if(!document.hidden)t=(t+Math.min(trial.next.lib.actions[trial.action.id].depthSides?.length ? .05 : .08,Math.max(0,now-last)*.001))%Number($('mixTime').max)
     last=now;paint();frame=requestAnimationFrame(tick)
   }
   frame=requestAnimationFrame(tick)
 }
 function timing(){
   const rear=Math.max(...sides.map(side=>Number($('mixDepth'+side).value)))
   const total=Math.max(rear?2.4+rear*2.6:0,...rows.map(r=>r.source.value?Number(r.at.value)+Number(r.span.value):0))||
     (+orient.value||+incline.value||sides.some(s=>+$('mixHair'+s).value)?3.6:0)
   for(const r of rows){
     r.at.disabled=r.span.disabled=!r.source.value
     r.bar.style.marginLeft=(r.source.value?100*r.at.value/(total||1):0)+'%'
     r.bar.style.width=(r.source.value?100*r.span.value/(total||1):0)+'%'
   }
   $('mixDuration').textContent='总长 '+total.toFixed(2)+' 秒'
   return Math.round(total*1e9)/1e9
 }
 function markDirty(){
   pause();dirty=true;timing();inspector.review(null)
   for(const tab of tabs)tab.setAttribute('aria-pressed','false')
   $('mixBadge').textContent='待试播'
   $('mixPlay').disabled=$('mixTime').disabled=true
   message('修改后点击「试播组合」，原动作保持不变。')
 }
 function number(label,id,min){
   const input=document.createElement('input')
   input.type='number';input.id=id;input.min=min;input.max=60;input.step=.05
   input.setAttribute('aria-label',label);input.oninput=markDirty
   return input
 }
 for(const [zone,label]of Object.entries(layers.labels)){
   const row=document.createElement('div'),name=document.createElement('label')
   row.className='mixRow';row.style.setProperty('--color',colors[zone])
   const source=document.createElement('select')
   source.id='mixSource-'+zone;name.htmlFor=source.id;name.textContent=label
   const at=number(label+'开始秒数','mixAt-'+zone,0),span=number(label+'持续秒数','mixSpan-'+zone,.15)
   const ruler=document.createElement('div'),bar=document.createElement('i')
   ruler.className='mixRuler';ruler.append(bar)
   row.append(name,source,at,span,ruler);$('mixRows').append(row)
   rows.push({zone,source,at,span,bar})
   source.onchange=()=>{
     const action=library.actions[source.value]
     at.value=0;span.value=action?.duration??0;markDirty()
   }
 }
 function populate(lib){
   from.replaceChildren(new Option('仅播放本动作',''))
   for(const [id,a]of Object.entries(lib.actions))from.add(new Option(a.title,id))
   cut.disabled=true
   const available=Object.entries(lib.actions).map(([id,a])=>[id,a,layers.available(lib,a)])
   for(const row of rows){
     row.source.replaceChildren(new Option('保持自然',''))
     for(const [id,a,set]of available)if(set.has(row.zone)){
       row.source.add(new Option(a.title,id))
     }
   }
 }
 function load(index){
   const a=presets[index]
   for(const side of sides)for(const field of ['mixHair','mixDepth'])$(field+side).value='0'
   let id=a.id,n=2
   while(Object.hasOwn(library.actions,id))id=a.id+'_'+n++
   $('mixRhythm').value=a.rhythm??'natural'
   $('mixId').value=id;$('mixTitle').value=a.title
   for(const [el,name]of [[orient,'orient'],[incline,'incline']]){
     const peak=a.tracks?.[name]?.find(([,value])=>value)
     el.value=peak?Math.round(peak[1]*100):0
   }
   posture()
   for(const row of rows){
     const clip=a.clips.find(c=>c.zones.includes(row.zone))
     row.source.value=clip?.action??''
     row.at.value=clip?.at??0;row.span.value=clip?.span??0
   }
   for(const [i,tab]of tabs.entries())tab.setAttribute('aria-pressed',String(index===i))
   timing();dirty=true
   execute('play')
 }
 function read(){
   const clips=[]
   for(const r of rows){
     const action=r.source.value
     if(!action)continue
     const at=r.at.valueAsNumber,span=r.span.valueAsNumber
     if(!(at>=0&&span>=.15))throw Error(layers.labels[r.zone]+'的开始时间不能为负，时长至少 0.15 秒。')
     const found=clips.find(c=>c.action===action&&c.at===at&&c.span===span)
     if(found)found.zones.push(r.zone)
     else clips.push({action,at,span,zones:[r.zone]})
   }
   const duration=timing()
   if(!clips.length&&!duration)throw Error('请选择一个动作来源，或调节转身、俯仰。')
   const tracks=QigongCoordination.tracks(duration,+orient.value/100,+incline.value/100)
   for(const side of sides){
     const h=Number($('mixHair'+side).value)
     if(h){
       const key='hairDepth'+side,source=rows.find(r=>r.zone==='arm'+side).source.value
       if(source&&library.actions[source].parts.some(([,curve])=>library.curves[curve].tracks.includes(key)))
         throw Error((side==='R'?'右臂':'左臂')+'已有发束遮挡轨迹，请选择「沿用动作」或换一个来源。')
       tracks[key]=global.QigongHairDepth.tracks(duration,h)
     }
     const amount=Number($('mixDepth'+side).value)
     if(!amount)continue
     const key='armDepth'+side,source=rows.find(r=>r.zone==='arm'+side).source.value
     if(source&&library.actions[source].parts.some(([,curve])=>library.curves[curve].tracks.includes(key)))
       throw Error((side==='R'?'右臂':'左臂')+'已有前后轨迹，请选择「沿用动作」或换一个来源。')
     tracks[key]=global.QigongArmDepth.tracks(duration,amount)
   }
   const body=rows.find(r=>r.zone==='body').source.value
   if(body&&library.actions[body].parts.some(([,k])=>library.curves[k].tracks.some(k=>Object.hasOwn(tracks,k))))
     throw Error('躯干来源已包含同一条转身或俯仰轨迹。请把对应滑块调回 0，或更换躯干来源。')
   const rhythm=$('mixRhythm').value
   return {id:$('mixId').value.trim(),title:$('mixTitle').value.trim(),duration,clips,
     ...(rhythm==='inherit'?{}:{rhythm}),
     ...(Object.keys(tracks).length?{tracks}:{})}
 }
 function execute(mode){
   pause()
   try{
     if(dirty||!trial){
       const action=read(),{model,lib}=host.current()
       const pack=layers.portable(model,lib,action)
       const next=kit.install(Qigong,model,lib,pack)
       trial={action,pack,next,scene:host.scene(next.model)}
       dirty=false
     }
     const {action,pack,next}=trial
     if(mode==='add'){commit(next,action.id);return}
     $('mixPlay').disabled=$('mixTime').disabled=false
     preview=null
     if(from.value){
       const at=cut.valueAsNumber
       if(!(at>=0&&at<=library.actions[from.value].duration))throw Error('切换点须在前一动作的时间范围内。')
       preview=QigongTransition.preview(next.engine,from.value,at,action.id)
     }
     inspector.review(preview?null:next.checks.find(c=>c.id===action.id))
     $('mixTime').max=action.duration+(preview?.lead||0)
     t=0;paint()
     if(mode==='download'){
       download(pack,action.id+'.json')
       message('已导出 '+action.id+'.json，可在动作库中导入。')
     }else{
       message(preview?'负数是前一动作，0 秒切换。预览设置不会写入动作包。':'预检通过。可拖动进度条检查，也可下载组合文件。')
       play()
     }
   }catch(e){
     dirty=true;$('mixBadge').textContent='请检查设置'
     $('mixPlay').disabled=$('mixTime').disabled=true
     message(e.message,true)
   }
 }
 function show(on){
   active=on;pause()
   dialog.classList.toggle('composing',on)
   $('packLibrary').hidden=on;$('mixBuilder').hidden=!on
   $('packShelf').setAttribute('aria-pressed',String(!on));$('packMix').setAttribute('aria-pressed',String(on))
   if(!on)return
   const {lib}=host.current()
   if(library!==lib){library=lib;populate(lib);trial=null;load(0)}
   else if(!dirty&&trial)play()
 }
 for(const [i,a]of presets.entries()){
   const tab=document.createElement('button')
   tab.textContent=a.title;tab.onclick=()=>load(i)
   tabs.push(tab);$('mixPresets').append(tab)
 }
 from.onchange=()=>{
   cut.disabled=!from.value
   if(from.value){
     cut.max=library.actions[from.value].duration
     cut.value=Math.min(1.28,Number(cut.max)*.8).toFixed(2)
   }
   execute('play')
 }
 $('mixRhythm').onchange=()=>{markDirty();execute('play')}
 cut.onchange=()=>execute('play')
 $('mixTitle').oninput=$('mixId').oninput=markDirty
 $('mixTime').oninput=()=>{pause();t=Number($('mixTime').value);paint()}
 $('mixPlay').onclick=()=>playing?pause():play()
 $('mixTest').onclick=()=>execute('play')
 $('mixDownload').onclick=()=>execute('download')
 $('mixAdd').onclick=()=>execute('add')
 $('packShelf').onclick=()=>show(false)
 $('packMix').onclick=()=>show(true)
 return {close:()=>show(false)}
}
global.QigongComposer={setup}
})(globalThis)
