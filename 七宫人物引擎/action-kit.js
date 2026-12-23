// Compile data into the same curves consumed by the normal player. Each
// distinct contact uses one blendable channel, shared by all its actions.
;(function(global){
'use strict'
const node=typeof module==='object'
const armLimits=node?require('./arm-limits.js'):global.QigongArmLimits
const rhythm=node?require('./rhythm.js'):global.QigongRhythm
const layers=node?require('./action-layers.js'):global.QigongActionLayers
const skin=node?require('./skin.js'):global.QigongSkin
const hand=node?require('./hand.js'):global.QigongHand
const own=(obj,key)=>Object.hasOwn(obj,key)
const unit=x=>Math.max(0,Math.min(1,x))
const distance=([x,y],[a,b])=>Math.hypot(x-a,y-b)
function check(value,message){if(!value)throw Error(message)}
function fields(item,allowed,where){
 check(item&&typeof item==='object'&&!Array.isArray(item),where+' 格式错误')
 for(const key of Object.keys(item))check(allowed.includes(key),where+' 未知字段 '+key)
}
function validName(id){
 return typeof id==='string'&&/^[A-Za-z][A-Za-z0-9_]{0,47}$/.test(id)&&!own(Object.prototype,id)
}
const pins=new WeakMap()
function anchor(model,q,name){
 const cfg=model.scarfB.targets[name]
 if(cfg.bone==='stage')return cfg.at.slice()
 if(cfg.layer){
   if(!pins.has(model))pins.set(model,new Map())
   const cache=pins.get(model)
   if(!cache.has(name))cache.set(name,skin.pin(model,cfg.layer,cfg.at))
   return cache.get(name)(q)
 }
 const [x,y]=cfg.at
 if(cfg.joint==='elbowL')return [q.left[1][0]+x,q.left[1][1]+y]
 const [a,b,c,d,u,v]=q[cfg.bone]
 return [a*x+c*y+u,b*x+d*y+v]
}
function probe(model,transform,digits,side,point){
 const at=point==='palm'?digits.rotate([0,17,0]):digits.joints.find(f=>f.name===point).world.at(-1)
 return hand.world(model,transform,at,side)
}
function proximity(tip,target){
 const t=unit(distance(tip,target)/5)
 return 1-t*t*(3-2*t)
}
// A local reach is added after the authored arm arc and before sleeve,
// hair and cloth simulation. Keep the wrist and the hand matrix together.
function reach(model,q,p,side,shoulder,elbow,wrist,transform,digits,move){
 const contacts=[]
 let total=0,dx=0,dy=0
 for(const spec of model.scarfB.bindings){
   if(spec.hand!==side||spec.spatial)continue
   const amount=p[spec.channel]*(1-(p.bManual||0))
   if(!(amount>0))continue
   const point=anchor(model,q,spec.target),tip=probe(model,transform,digits,side,spec.point)
   dx+=(point[0]-tip[0])*amount;dy+=(point[1]-tip[1])*amount;total+=amount
   contacts.push({hand:side,point:spec.point,target:spec.target,amount,position:point})
 }
 if(total===0)return
 // Normalize overlapping destinations during cuts. A distant target
 // cannot pull the wrist through the body even on a malformed preview.
 const length=Math.hypot(dx,dy),scale=1/Math.max(1,total,length/44)
 dx*=scale;dy*=scale
 const upper=distance(shoulder,elbow),lower=distance(elbow,wrist)
 move([wrist[0]+dx,wrist[1]+dy],1)
 // Damped position projections keep the old bending direction through
 // collinear poses. Projected lengths may shorten under foreshortening.
 let x=elbow[0]+.36*dx,y=elbow[1]+.36*dy
 for(let pass=0;pass<4;pass++){
   for(const [pivot,size]of [[shoulder,upper],[wrist,lower]]){
     const a=x-pivot[0],b=y-pivot[1],r=Math.hypot(a,b)
     const k=.54*(size-r)/Math.max(8,r)
     x+=a*k;y+=b*k
   }
 }
 const k=1/Math.max(1,Math.hypot(x-elbow[0],y-elbow[1])/23)
 elbow[0]+=(x-elbow[0])*k;elbow[1]+=(y-elbow[1])*k
 for(const contact of contacts){
   contact.tip=probe(model,transform,digits,side,contact.point)
   contact.gap=distance(contact.position,contact.tip)
   contact.weight=contact.amount*proximity(contact.tip,contact.position)
   q.actionContacts.push(contact)
 }
}
function compile(model,lib,pack){
 fields(pack,['schema','rig','anchors','actions','dependencies'],'动作包')
 pack=layers.merge(model,lib,pack)
 check(pack.schema===1&&pack.rig==='daily-b','需要 daily-b 的第 1 版动作包')
 check(Array.isArray(pack.actions)&&pack.actions.length>0&&pack.actions.length<=64,'每个动作包需要 1 到 64 个动作')
 const B=model.scarfB
 fields(pack.anchors??{},Object.keys(pack.anchors??{}),'锚点表')
 for(const [name,entry]of Object.entries(pack.anchors??{})){
   check(validName(name)&&!own(B.targets,name),'锚点重名或名称无效 '+name)
   fields(entry,['bone','at'],name)
   check(['head','torso','pelvis','stage'].includes(entry.bone)&&Array.isArray(entry.at)&&entry.at.length===2&&entry.at.every(Number.isFinite),'锚点无效 '+name)
   if(entry.bone==='stage')check(entry.at[0]>=0&&entry.at[0]<=480&&entry.at[1]>=0&&entry.at[1]<=720,'目标超出画布 '+name)
   B.targets[name]=entry
   ;(B.customTargets??=[]).push(name)
 }
 const defs=new Map(),pending=new Set(),added=[]
 for(const a of pack.actions){
   fields(a,['id','title','duration','clips','tracks','contacts','rhythm','expression'],'动作')
   check(a.rhythm===undefined||typeof a.rhythm==='string'&&rhythm.valid(a.rhythm),a.id+' 动作节奏无效')
   check(validName(a.id)&&!defs.has(a.id)&&!own(lib.actions,a.id),'动作编号重复或无效 '+a.id)
   check(typeof a.title==='string'&&a.title.trim()&&a.title.length<=48,a.id+' 需要动作名称')
   check(Number.isFinite(a.duration)&&a.duration>=.15&&a.duration<=60,a.id+' 时长无效')
   if(a.expression!==undefined){
     const exp=a.expression
     fields(exp,['title','keys'],a.id+' 表情')
     check(typeof exp.title==='string'&&exp.title.length>0&&exp.title.length<=16&&Array.isArray(exp.keys)&&exp.keys.length>=2&&exp.keys.length<=256,a.id+' 表情格式错误')
     let last=-1
     for(const row of exp.keys){
       check(Array.isArray(row)&&row.length===9&&row.every(Number.isFinite)&&row[0]>last&&row[0]<=a.duration&&row.slice(1).every(v=>Math.abs(v)<=1),a.id+' 表情关键帧错误')
       last=row[0]
     }
     check(exp.keys[0][0]===0&&last===a.duration&&[exp.keys[0],exp.keys.at(-1)].every(row=>row.slice(1).every(v=>v===0)),a.id+' 表情须回到自然状态')
   }
   defs.set(a.id,a)
 }
 function add(id){
   if(own(lib.actions,id))return lib.actions[id]
   check(defs.has(id),'找不到动作 '+id)
   check(!pending.has(id),'循环引用 '+id)
   pending.add(id)
   const a=defs.get(id),duration=a.duration,parts=[],uses={R:[],L:[]}
   function append(start,key){
     const curve=lib.curves[key]
     check(parts.length<256&&start+curve.keys.at(-1)[0]<=duration+1e-9,id+' 片段越界或过多 '+key)
     if(curve.contactSide){
       const prior=uses[curve.contactSide],end=start+curve.keys.at(-1)[0]
       check(!prior.some(([x,y])=>start<y-1e-9&&end>x+1e-9),id+' 同一只手的接触时间重叠 '+curve.contactSide)
       prior.push([start,end])
     }
     parts.push([start,key])
   }
   check((a.clips===undefined||Array.isArray(a.clips))&&(a.contacts===undefined||Array.isArray(a.contacts)),id+' 的片段和接触必须为数组')
   if(a.tracks!==undefined)fields(a.tracks,Object.keys(a.tracks||{}),id+' 关节曲线')
   const clips=a.clips??[],faces=[],claims=[],serial={next:0}
   const sources=clips.map(clip=>{
     fields(clip,['at','action','zones','span'],id)
     check(validName(clip.action)&&Number.isFinite(clip.at)&&clip.at>=0,id+' 片段起点或编号无效')
     const child=add(clip.action)
     const span=clip.span===undefined?child.duration:clip.span
     check(Number.isFinite(span)&&span>=.15&&clip.at+span<=duration+1e-9,id+' 片段时长超出范围 '+clip.action)
     return child
   })
   const layered=clips.some((c,i)=>c.zones!==undefined||c.span!==undefined||sources[i].faceLayers||sources[i].rhythm)
   for(const [i,clip]of clips.entries()){
     const child=sources[i]
     if(layered)layers.project(lib,id,clip,child,append,faces,claims,serial)
     else for(const [time,key]of child.parts)append(clip.at+time,key)
   }
   function track(channel,keys,side){
     check(Array.isArray(keys)&&keys.length>=2&&keys.length<=512,id+' 关键帧数量错误 '+channel)
     let prev=-1
     for(const pair of keys){
       check(Array.isArray(pair)&&pair.length===2&&pair.every(Number.isFinite)&&pair[0]>=0&&pair[0]>prev&&pair[0]<=duration,id+' 关键帧时间无效 '+channel)
       if(/^hairDepth[RL]$/.test(channel))check(Math.abs(pair[1])<=1,id+' 发束遮挡值应在 -1 到 1 之间')
       prev=pair[0]
     }
     const start=keys[0][0],key='kit_'+id+'_'+parts.length
     check(!own(lib.curves,key),'曲线编号重复 '+key)
     lib.curves[key]={tracks:[channel],keys:keys.map(([t,v])=>[t-start,v]),delays:{[channel]:0},contactSide:side}
     append(start,key)
   }
   for(const [channel,keys]of Object.entries(a.tracks??{})){
     // V0.8.11–13 packs can include a yaw track. Keep the source recipe
     // for dependency matching, but never bind that track to the rig.
     if(channel==='faceYaw')continue
     check(own(model.limits,channel)&&!channel.startsWith('kitContact'),id+' 未知关节 '+channel)
     track(channel,keys)
   }
   for(const c of a.contacts??[]){
     fields(c,['hand','point','target','keys','mode','follow'],id)
     check(c.mode===undefined||c.mode==='reach',id+' 未知接触模式')
     check(['R','L'].includes(c.hand)&&['palm','thumb','index','middle','ring','little'].includes(c.point),id+' 手或指尖无效')
     check(validName(c.target)&&own(B.targets,c.target),id+' 锚点不存在 '+c.target)
     check(!(c.hand==='L'&&B.targets[c.target].joint),id+' 不能把手绑定到自身手肘')
     const dest=B.targets[c.target],spatial=dest.bone==='stage'||c.mode==='reach'
     check(c.follow===undefined||(spatial&&['auto','off','viewer'].includes(c.follow)),id+' 全身联动模式无效')
     const follow=c.follow??'auto'
     if(spatial){
       check(!dest.joint,id+' 空间目标不能依赖另一条手臂')
       B.spatial=true
     }
     let binding=B.bindings.find(b=>b.hand===c.hand&&b.point===c.point&&b.target===c.target&&!!b.spatial===spatial&&(b.follow??'auto')===follow)
     if(!binding){
       const channel='kitContact'+B.bindings.length
       binding={hand:c.hand,point:c.point,target:c.target,channel,...(spatial?{spatial:true,follow}:{})}
       B.bindings.push(binding)
       lib.channels.push(channel);model.limits[channel]=[0,1]
     }
     track(binding.channel,c.keys,c.hand)
   }
   // A legacy yaw-only clip remains a timed hold in a longer sequence.
   if(!parts.length&&!faces.length&&a.tracks&&own(a.tracks,'faceYaw')){
     track('tilt',[[0,0],[duration,0]])
   }
   check(parts.length||faces.length,id+' 缺少动作内容')
   pending.delete(id)
   added.push(id)
   return lib.actions[id]={title:a.title,duration,parts,extension:true,recipe:a,
     ...(a.expression?{expression:a.expression}:{}),
     ...(a.rhythm?{rhythm:a.rhythm}:{}),
     ...(layered?{faceLayers:faces}:{} )}
 }
 for(const id of defs.keys())add(id)
 return added
}
// Imports are transactional. No partially installed channel can escape
// a validation error, including a failure in the last action of a pack.
function install(rig,model,lib,pack){
 const next=structuredClone({model,lib,pack})
 const ids=compile(next.model,next.lib,next.pack)
 const engine=rig.create(next.model,next.lib)
 const checks=[]
 for(const id of ids){
   const action=next.lib.actions[id],times=new Set([0,action.duration])
   for(const [start,key]of action.parts){
     const curve=next.lib.curves[key]
     // Include authored poses between the 50 ms screening samples.
     // Invert the same per-channel delay used by the player.
     for(const lag of new Set(curve.tracks.map(k=>curve.delays?.[k]??next.lib.delays[k]??0))){
       const d=curve.keys.at(-1)[0],base=1-4*lag/d
       for(const [t]of curve.keys){
         const age=!lag||t===d?t:2*t/(base+Math.sqrt(base*base+16*lag*t/(d*d)))
         times.add(start+age)
       }
     }
   }
   for(let i=1;i<action.duration*20;i++)times.add(i/20)
   let previous,peak,avoidance
   const depthSides=new Set()
   for(const t of [...times].sort((x,y)=>x-y)){
     const q=rig.solve(next.model,engine.pose(id,t))
     for(const side of ['R','L']){
       const d=q.armDepth[side]
       if(!d)continue
       depthSides.add(side)
       const pin=side==='L'?Math.max(q.pose.Bear,q.pose.Bchin):q.pose.Bbrace
       if(d>.03&&(pin>.4||q.actionContacts.some(c=>c.hand===side&&c.amount>.5)))
         throw Error(id+' 在 '+t.toFixed(2)+' 秒，'+(side==='R'?'右':'左')+'臂后收与前方接触冲突，请错开时间或选择「沿用动作」。')
     }
     for(const side of ['R','L'])for(const change of q.armLimits[side].changes){
       const correction=Math.abs(change.after-change.before)
       if(!peak||correction>peak.correction)peak={...change,correction,time:t}
     }
     for(const c of q.actionContacts){
       const change=q.armLimits[c.hand].changes[0]
       if(c.amount>=.9999&&c.gap>=.08&&change)
         throw Error(id+' 在 '+t.toFixed(2)+' 秒够不到 '+c.target+'。'+armLimits.describe(change)+'，请把目标移近或降低手臂抬起的角度。')
       check(c.amount<.9999||c.gap<.08,id+' 的手够不到 '+c.target+'，请调整基础姿势或锚点'+(c.spatial?'（相差 '+c.gap.toFixed(1)+' 像素）':''))
     }
     const space=q.avoidance
     if(space.blocked)throw Error(id+' 在 '+t.toFixed(2)+' 秒双臂的固定落点冲突。请将两个目标分开，或错开接触时间。')
     for(const kind of ['body','pair']){
       const amount=space[kind]
       if(amount>.1&&(!avoidance||amount>avoidance.amount))
         avoidance={kind,amount,time:t}
     }
     if(action.faceLayers&&q.pose.Bbrace>.8&&q.pose.Bchin<.5)
       throw Error(id+' 的托肘缺少同步的另一侧手臂。请给两臂选择同一段思考动作和时间')
     const points=[...q.points,...q.left]
     check(points.every(p=>p.every(Number.isFinite)),id+' 关节位置无效')
     if(previous&&t-previous.t>1e-6){
       const speed=Math.max(...points.map((v,i)=>distance(v,previous.points[i])))/(t-previous.t)
       check(speed<1150,id+' 的动作变化过快 '+t.toFixed(2)+' 秒')
     }
     previous={t,points}
   }
   if(depthSides.size)action.depthSides=[...depthSides]
   if(peak)action.protection=peak
   if(avoidance)action.avoidance=avoidance
   checks.push({id,frames:times.size,...(peak?{peak}:{}),...(avoidance?{avoidance}:{})})
 }
 return {model:next.model,lib:next.lib,engine,ids,checks}
}
const api={install,anchor,probe,reach,proximity}
if(node)module.exports={...api,compile}
else global.QigongActionKit=api
})(globalThis)
