// Adapter for the companion's transparent daily character layer.
// The old player still owns the bedtime sequence, wake-up and seasonal atlas.
;(function(global){
'use strict'
async function create(original){
 const {lib,model,data}=global.QG_DAILY,images={}
 await Promise.all(Object.keys(data).map(async name=>{
   const im=new Image();im.src=data[name];await im.decode();images[name]=im
 }))
 const engine=Qigong.create(model,lib),player=engine.player()
 const actions={think:'tilt',laugh:'both',shy:'tilt',explain:'both',speak:'talk',speakPoint:'guide',
   speakBoth:'both',speakChest:'nod',comfort:'listen',bye:'wave',doubleWave:'wave',nodTwice:'nod'}
 let last=0,zoom=1,usingOriginal=false,read=null,speaking=false,reduced=false
 let voice=[0,0,0],releasing=null,elapsed=0,at=0,timed=false
 let delivery=null,tail=null,gain=0
 const close=()=>{
   if(!releasing&&voice.some(x=>x>0))releasing={from:voice,at:elapsed}
 }
 function change(action,inSpeech=false,reduce=false){
   reduced=reduce
   speaking=inSpeech
   if(!speaking)close()
   const bed=action==='bed'||action==='sleep'
   if(bed||usingOriginal)original.change(action,inSpeech,reduce)
   usingOriginal=bed||original.waking()
   const target=actions[action]||action
   const id=Object.hasOwn(lib.actions,target)?target:inSpeech?'talk':'idle'
   if(player.id!==id||player.age>=player.duration)player.play(id,reduce)
 }
 function draw(c,now){
   const dt=last?Math.max(0,Math.min(.1,(now-last)/1000)):0
   last=now;elapsed+=dt
   if(usingOriginal){
     original.draw(c,now)
     if(!original.waking()&&!original.inspect().night)usingOriginal=false
     return
   }
   if(!reduced){
     player.advance(dt)
     if(player.age>=player.duration)player.play(speaking?'talk':'idle')
   }
   const sound=read?.()
   if(sound){
     voice=sound.voice;releasing=null;at=sound.time;timed=sound.timed
   }else{
     close();at=0;timed=false
     if(releasing){
       const u=Math.min(1,(elapsed-releasing.at)/.124)
       voice=releasing.from.map(v=>v*(1-u*u*(3-2*u)))
       if(u===1)releasing=null
     }else voice=[0,0,0]
   }
   if(reduced){
     delivery=tail=null;gain=0
   }else if(sound?.motion){
     delivery=sound.motion(at,model.joints)
     gain=delivery?1:0;tail=null
   }else if(delivery){
     tail??=elapsed
     gain=QigongProsody.release(elapsed-tail)
     if(!gain)delivery=tail=null
   }
   const p=engine.decorate(player.sample(),reduced?0:player.elapsed,
      {articulation:voice,delivery,deliveryGain:gain,breath:!reduced,wind:reduced?0:1,blink:!reduced})
   c.save()
   // Reserve the caption area below the shoes in full-body view.
   if(zoom>1){c.translate(240,35);c.scale(zoom,zoom);c.translate(-240,-35)}
   else{c.translate(240,0);c.scale(.915,.915);c.translate(-240,0)}
   Qigong.draw(c,model,images,p)
   c.restore()
 }
 return {change,draw,reset(){original.reset();usingOriginal=false;delivery=tail=null;gain=0;voice=[0,0,0];releasing=null;change('idle',false,true)},
    resting:original.resting,waking:original.waking,speechAtlas:original.speechAtlas,
    camera(mode){zoom=mode==='half'?1.85:1;original.camera(mode)},
    bindVoice(fn){read=fn},
    endSpeech(){speaking=false;close();original.endSpeech()},
    inspect:()=>usingOriginal?original.inspect():{renderer:'daily-live',base:player.id,camera:zoom,voice,at,timed,speaking,brow:(delivery?.brow||0)*gain,bow:(delivery?.bow||0)*gain}}
}
global.QigongLive={create}
})(globalThis)
