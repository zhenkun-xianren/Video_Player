// Offline workshop only. The desktop runtime never loads local files.
;(function(global){
'use strict'
function setup($,host){
 const dialog=$('packDialog'),list=$('packList'),result=$('packResult')
 let resume=false,revision=0
 const original=host.current(),included=new Set(Object.keys(original.lib.actions))
 function commit(candidate,id){
   resume=false;host.install(candidate,id);refresh()
   message('已加入 '+candidate.lib.actions[id].title+'，本次打开有效。')
   dialog.close()
 }
 const composer=QigongComposer.setup($,host,commit,download)
 const targets=QigongTargetEditor.setup($,host,commit,download)
 $('packTargets').onclick=()=>{composer.close();targets.open()}
 for(const key of ['packShelf','packMix'])$(key).addEventListener('click',targets.close,true)
 function message(text,error=false){result.textContent=text;result.dataset.error=String(error)}
 function refresh(){
   const {lib,id}=host.current()
   list.replaceChildren()
   let custom=false
   for(const [name,action]of Object.entries(lib.actions)){
     if(!action.extension)continue
     const row=document.createElement('button'),label=document.createElement('span')
     const note=document.createElement('small'),duration=document.createElement('em')
     row.dataset.action=name
     row.setAttribute('aria-pressed',String(id===name))
     label.textContent=action.title
     note.textContent=name+(included.has(name)?'':' · 本次导入')
     if(action.protection){
       const at=action.protection
       note.textContent+=' · 自动调整 '+at.time.toFixed(2)+' s'
       row.title=global.QigongArmLimits.describe(at)
     }
     if(action.avoidance){
       const at=action.avoidance
       note.textContent+=' · '+(at.kind==='pair'?'双臂让位':'躯干避让')+' '+at.time.toFixed(2)+' s'
     }
     if(action.hairSides?.length)note.textContent+=' · 发束遮挡'
     if(action.depthSides?.length)note.textContent+=' · '+action.depthSides.map(side=>side==='R'?'右臂':'左臂').join('、')+'后收'
     custom||=!included.has(name)
     duration.textContent=action.duration.toFixed(2)+' s　▷'
     label.append(note);row.append(label,duration)
     row.onclick=()=>{resume=false;dialog.close();host.preview(name)}
     list.append(row)
   }
   $('packClear').disabled=!custom
   for(const [button,pack]of examples)
     $(button).disabled=pack.actions.some(a=>Object.hasOwn(lib.actions,a.id))
 }
 $('extensions').onclick=()=>{
   resume=host.playing();host.pause();refresh()
   $('extensions').setAttribute('aria-expanded','true')
   dialog.showModal()
 }
 $('packClose').onclick=()=>dialog.close()
 dialog.onclose=()=>{
   targets.close();composer.close()
   revision++
   $('extensions').setAttribute('aria-expanded','false')
   if(resume)host.resume()
 }
 function install(pack){
   const {model,lib}=host.current()
   const next=QigongActionKit.install(Qigong,model,lib,pack)
   host.install(next);resume=false;refresh()
   const fixed=next.checks.filter(c=>c.peak)
   const tip=fixed.length?'其中 '+fixed.length+' 个动作已自动调整。'+global.QigongArmLimits.describe(fixed[0].peak)+'。':''
   const count=next.checks.filter(c=>c.avoidance).length
   const moved=count?count+' 个动作启用了空间避让。':''
   message('已导入 '+next.ids.length+' 个动作。'+tip+moved+'点击名称开始预览。')
   list.lastElementChild?.focus()
 }
 const examples=[['packHair',global.QG_HAIR],['packDepth',global.QG_DEPTH],['packLimits',global.QG_LIMITS],['packAvoid',global.QG_AVOID]]
 for(const [button,pack]of examples)$(button).onclick=()=>{
   revision++
   try{install(pack)}
   catch(error){message('载入失败，原动作库已保留。'+error.message,true)}
 }
 $('packLoad').onclick=()=>$('packFile').click()
 $('packFile').onchange=async e=>{
   const file=e.target.files[0],ticket=++revision
   e.target.value=''
   if(!file)return
   try{
     if(file.size>1048576)throw Error('单个预览文件不能超过 1 MB')
     const text=await file.text()
     if(ticket!==revision||!dialog.open)return
     install(JSON.parse(text.replace(/^\uFEFF/,'')))
   }catch(error){message('导入失败，原动作库已保留。'+error.message,true)}
 }
 $('packClear').onclick=()=>{
   revision++
   host.install({...original,engine:Qigong.create(original.model,original.lib)})
   resume=false;refresh();message('已恢复打开工坊时的动作库。')
 }
 $('packTemplate').onclick=()=>download(global.QG_TEMPLATE,'七宫动作模板.json')
 function download(pack,name){
   const blob=new Blob([JSON.stringify(pack,null,2)],{type:'application/json'})
   const link=document.createElement('a')
   link.href=URL.createObjectURL(blob);link.download=name
   link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1500)
 }
}
global.QigongPackPanel={setup}
})(globalThis)
