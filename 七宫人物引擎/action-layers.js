// The region compiler is shared by Node builds, the offline importer and
// the live player. Project the authored curves, then run the normal rig
// once so balance, contact IK and secondary motion see the whole pose.
;(function(global){
'use strict'
const zones={
 head:['lean','bow','tilt','faceYaw'],
 body:['weight','drop','roll','turn','hair','hem','scarf','orient','incline'],
 armR:['armDepthR','hairDepthR','clavR','upper','fore','palm','fanR','palmTurn','palmPitch','cup','thumbBend','indexBend','middleBend','ringBend','littleBend','Bwave','Boffer','Bbrace','Bchat'],
 armL:['armDepthL','hairDepthL','clavL','upperL','foreL','palmL','fanL','palmTurnL','palmPitchL','cupL','thumbBendL','indexBendL','middleBendL','ringBendL','littleBendL','pinL','reachDepthL','Bear','Bchin','Bshow'],
 feet:['stride','heelR','heelL'],
 face:['sightX','sightY']
}
for(const side of ['R','L'])for(const key of ['poseArm','raiseArm','foldArm','bendHand','upperSpan','lowerSpan','inward'])zones['arm'+side].push(key+side)
zones.body.push('halo','orbit')
const labels={head:'头颈',body:'躯干和重心',armR:'右臂和手',armL:'左臂和手',feet:'脚步',face:'表情和视线'}
const region=new Map(Object.entries(zones).flatMap(([id,keys])=>keys.map(key=>[key,id])))
function zoneOf(curve,channel){
 const zone=curve.contactSide?'arm'+curve.contactSide:region.get(channel)
 if(!zone)throw Error('未分区的关节 '+channel)
 return zone
}
function available(lib,action){
 const result=new Set()
 for(const [,key]of action.parts){
   const curve=lib.curves[key]
   for(const k of curve.tracks)result.add(zoneOf(curve,k))
 }
 if(action.expression||(action.faceLayers? action.faceLayers.length : action.parts.some(([,k])=>!k.startsWith('kit_'))))result.add('face')
 return result
}
const round=t=>Math.round(t*1e9)/1e9
function project(lib,id,clip,child,append,faces,claims,serial){
 const selected=new Set(clip.zones??Object.keys(zones))
 if(clip.zones!==undefined){
   if(!Array.isArray(clip.zones)||!selected.size||selected.size!==clip.zones.length)throw Error(id+' 需要不重复的动作分区')
   const present=available(lib,child)
   for(const zone of selected){
     if(!Object.hasOwn(zones,zone))throw Error(id+' 未知动作分区 '+zone)
     if(!present.has(zone))throw Error(child.title+' 没有可复用的'+labels[zone]+'曲线')
   }
 }
 const span=clip.span??child.duration,scale=span/child.duration
 const start=clip.at,end=round(start+span)
 for(const zone of selected){
   if(clip.zones===undefined&&!available(lib,child).has(zone))continue
   const previous=claims.find(c=>c.zone===zone&&c.start<end-1e-8&&c.end>start+1e-8)
   if(previous)throw Error(id+' 的'+labels[zone]+'时段重叠。'+previous.title+' 与 '+child.title)
   claims.push({zone,start,end,title:child.title})
 }
 for(const [time,key]of child.parts){
   const curve=lib.curves[key],cols=[]
   curve.tracks.forEach((channel,i)=>{if(selected.has(zoneOf(curve,channel)))cols.push(i)})
   if(!cols.length)continue
   const tracks=cols.map(i=>curve.tracks[i])
   // A renamed curve cannot rely on global per-channel delays when its
   // time scale changes. Retain local overrides, including an exact zero.
   const delays=Object.fromEntries(tracks.map(k=>[k,scale*(curve.delays?.[k]??lib.delays[k]??0)]))
   const name='zone_'+id+'_'+serial.next++
   if(Object.hasOwn(lib.curves,name))throw Error('分区曲线重名 '+name)
   const offset=round(start+time*scale)
   const keys=curve.keys.map(row=>[round(start+(time+row[0])*scale)-offset,...cols.map(i=>row[i+1])])
   const rhythm=child.rhythm??curve.rhythm
   lib.curves[name]={tracks,delays,keys,contactSide:curve.contactSide,...(rhythm?{rhythm}:{})}
   append(offset,name)
 }
 // Keep a separate face clock. Copy the leaf timing, not another actor
 // or cached pose. Nested combinations therefore have no replay chain.
 if(selected.has('face')){
   const windows=(child.expression?null:child.faceLayers)??[{source:clip.action,at:0,span:child.duration}]
   for(const w of windows)faces.push({source:w.source,at:round(start+w.at*scale),span:round(w.span*scale)})
 }
}
function faceAt(lib,id,t){
 const action=lib.actions[id]
 if(action.expression||!action.faceLayers)return {id,action,t,scale:1}
 const window=action.faceLayers.find(w=>t>=w.at&&t<w.at+w.span)
 if(!window)return {id:'idle',action:lib.actions.idle,t:0,scale:1}
 const source=lib.actions[window.source],scale=window.span/source.duration
 return {id:window.source,action:source,t:(t-window.at)/scale,scale}
}
// Include custom sources and user-defined landmarks so an exported
// combination can be opened in a clean workshop or an enabled pack.
function portable(model,lib,action){
 const actions=[],anchors={},seen=new Set()
 function collect(recipe){
   for(const clip of recipe.clips??[]){
     const source=lib.actions[clip.action]
     if(!source?.recipe||seen.has(clip.action))continue
     seen.add(clip.action);collect(source.recipe);actions.push(source.recipe)
   }
   for(const c of recipe.contacts??[]){
     if(model.scarfB.customTargets?.includes(c.target))anchors[c.target]=model.scarfB.targets[c.target]
   }
 }
 collect(action)
 const pack={schema:1,rig:'daily-b',actions:[action]}
 if(actions.length)pack.dependencies={actions,anchors}
 return structuredClone(pack)
}
function merge(model,lib,pack){
 const dep=pack.dependencies
 if(dep===undefined)return pack
 if(!dep||!Array.isArray(dep.actions)||!dep.anchors||Array.isArray(dep.anchors)||typeof dep.anchors!=='object'||
    Object.keys(dep).some(k=>k!=='actions'&&k!=='anchors'))throw Error('动作依赖格式错误')
 const anchors={...pack.anchors},actions=[]
 function same(a,b){
   if(a===b)return true
   if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false
   const keys=Object.keys(a)
   return keys.length===Object.keys(b).length&&keys.every(k=>Object.hasOwn(b,k)&&same(a[k],b[k]))
 }
 for(const [name,value] of Object.entries(dep.anchors)){
   if(Object.hasOwn(model.scarfB.targets,name)){
     if(!same(model.scarfB.targets[name],value))throw Error('依赖锚点冲突 '+name)
   }else{
     if(Object.hasOwn(anchors,name)||!(/^[A-Za-z][A-Za-z0-9_]*$/).test(name))throw Error('依赖锚点名称无效 '+name)
     anchors[name]=value
   }
 }
 for(const source of dep.actions){
   if(Object.hasOwn(lib.actions,source.id)){
     if(!same(lib.actions[source.id].recipe,source))throw Error('依赖动作冲突 '+source.id)
   }else actions.push(source)
 }
 return {...pack,anchors,actions:[...actions,...pack.actions]}
}
const api={zones,labels,zoneOf,available,project,faceAt,portable,merge}
if(typeof module==='object')module.exports=api
else global.QigongActionLayers=api
})(globalThis)
