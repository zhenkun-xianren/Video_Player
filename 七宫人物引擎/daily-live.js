// Adapter for the companion's transparent daily character layer.
// The old player still owns the bedtime sequence, wake-up and seasonal atlas.
;(function(global){
'use strict'
async function create(original){
 const {lib,model,data}=global.QG_DAILY,images={}
 await Promise.all(Object.keys(data).map(async name=>{
   const im=new Image();im.src=data[name];await im.decode();images[name]=im
 }))
 const engine=Qigong.create(model,lib),turn=QigongConversation.create(engine,model,lib)
 let last=null,zoom=1,usingOriginal=false,read=null,state=turn.sample()
 function change(action,inSpeech=false,reduce=false,phase=''){
   const bed=action==='bed'||action==='sleep'
   if(bed||usingOriginal)original.change(action,inSpeech,reduce)
   usingOriginal=bed||original.waking()
   if(bed)turn.reset()
   else turn.change(action,inSpeech,reduce,phase)
 }
 function draw(c,now){
   const dt=last===null?0:Math.max(0,Math.min(.1,(now-last)/1000))
   last=now
   if(usingOriginal){
     original.draw(c,now)
     if(!original.waking()&&!original.inspect().night)usingOriginal=false
     return
   }
   turn.advance(dt,read?.())
   state=turn.sample()
   const {raw,elapsed,voice,delivery,gain,reduced}=state
   const p=engine.decorate(raw,elapsed,
      {articulation:voice,delivery,deliveryGain:gain,breath:!reduced,wind:reduced?0:1,blink:!reduced})
   c.save()
   // Reserve the caption area below the shoes in full-body view.
   if(zoom>1){c.translate(240,35);c.scale(zoom,zoom);c.translate(-240,-35)}
   else{c.translate(240,0);c.scale(.915,.915);c.translate(-240,0)}
   Qigong.shadows(c,model,p)
   Qigong.draw(c,model,images,p)
   c.restore()
 }
 return {change,draw,reset(){original.reset();usingOriginal=false;turn.reset();state=turn.sample();last=null},
    resting:original.resting,waking:original.waking,speechAtlas:original.speechAtlas,
    camera(mode){zoom=mode==='half'?1.85:1;original.camera(mode)},
    bindVoice(fn){read=fn},
    endSpeech(){turn.endSpeech();original.endSpeech()},
    inspect(){
      if(usingOriginal)return original.inspect()
      const {base,age,phase,voice,at,timed,speaking,delivery,gain,raw}=state
      return {held:state.held,depthLighting:!!QigongFaceTurn.material,profileLimit:QigongFaceTurn.limit,faceTurn:typeof QigongFaceTurn==='object',sight:typeof QigongSight==='object',anticipation:typeof QigongAnticipation==='object',stepHandoff:typeof QigongFootwork.handoff==='function',legChain:typeof QigongLegChain==='object',spineLinked:typeof QigongSpine==='object',shoulderGirdle:typeof QigongGirdle==='object',neckBound:!!model.layers.neckB,capeOpening:typeof QigongCapeOpening==='object',elbowProjection:typeof Qigong.projectElbow==='function',sleeveLift:!!QigongSleeveContact.liftOpening,groundedFeet:!!model.scarfB?.stance?.footPlant,curlOrder:typeof QigongCurlOrder==='object',curlContact:typeof QigongCurlContact==='object',hairDepth:typeof QigongHairDepth==='object',armDepth:typeof QigongArmDepth==='object',avoidance:typeof QigongAvoidance==='object',armLimits:typeof QigongArmLimits==='object',rhythm:typeof QigongRhythm==='object',reachPlane:typeof QigongReachPlane==='object',coordination:typeof QigongCoordination==='object',spatial:typeof QigongSpatial==='object',autoTransition:typeof QigongTransition==='object',layerKit:typeof QigongActionLayers==='object',actionKit:!!model.scarfB?.bindings,extensions:Object.keys(lib.actions).filter(id=>lib.actions[id].extension),hairSurface:!!model.scarfB?.stance?.hairSurface,reentry:!!model.scarfB?.stance?.reentry,sustained:!!model.scarfB?.stance?.sustain,sleeveFlow:!!model.scarfB?.stance?.sleeveFlow,sleeves:!!model.scarfB?.stance?.sleeves,fingers:!!model.scarfB?.stance?.fingers,handovers:!!model.scarfB?.stance?.handovers,transfer:!!model.scarfB?.stance?.transfer,centered:!!model.scarfB?.stance,variant:model.scarfB?'B':'A',renderer:'daily-live',base,age,phase,camera:zoom,voice,at,timed,speaking,
        brow:(delivery?.brow||0)*gain,bow:(delivery?.bow||0)*gain,
        stride:raw.stride,heelR:raw.heelR,heelL:raw.heelL,weight:raw.weight,upper:raw.upper,fore:raw.fore,lean:raw.lean,tilt:raw.tilt,focus:raw.focus.slice(),upperL:raw.upperL,pinL:raw.pinL,
        face:raw.face.slice(),reachDepthL:raw.reachDepthL}
    }}
}
global.QigongLive={create}
})(globalThis)
