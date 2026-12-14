import './motion/clips.js';

// Program 5, V22 (application CRC BD250DC9). IDs, clip order and
// durations are checked against the installed QGP1 index in daily-frames.mjs.
// PNGs are the pre-palette source of the board pack and retain transparency.
const source=window.motionClips;
const names=['idle','greet','listen','think','speak','nod','shy','laugh','speakPoint','speakBoth','speakChest'];
const entry=[0,11,12,13,0,14,15,16,0,0,0];
const ids=new Map(names.map((name,id)=>[name,id]));
const aliases={wave:1,doubleWave:1,bye:1,comfort:2,nodTwice:5,explain:4};
const SPEAK=4,LOOP=new Set([2,3,4,8,9,10]);
const definitions=[null,...names.slice(1).map(name=>source.actions[name]||source.speech[name].clip),
  ...[1,2,3,5,6,7].map(id=>source.entries[names[id]]),
  ...[[5,7],[7,3]].map(([from,to])=>source.shortcuts.find(r=>r.from===names[from]&&r.to===names[to]).clip)];
let start=0;
const clips=definitions.map(d=>{
  if(!d)return null;
  const clip={...d,start};
  start+=d.delays.length;
  return clip;
});

export async function createSpriteAvatar(){
  const images=await Promise.all(clips.map(async spec=>{
    if(!spec)return null;
    const img=new Image();
    img.src=new URL('./motion/'+spec.file.split('/').at(-1),import.meta.url);
    await img.decode();
    return img;
  }));
  const [,,width,height]=source.crop;
  let action=0,clip=0,frame=0,next=null,speaking=false,zoom=1;
  let shown=SPEAK,cell=0,framesRendered=0;
  // Use the board player and its native cell durations. Only the bedtime
  // route trims the overlap between the two gestures (zero-based cells).
  const WAVE=1,BOW=6,CLOSED=12;
  const HANDS=entry[BOW];
  let night=null,waking=null;
  function motion(id,inSpeech){
    speaking=inSpeech;
    if(!id){
      action=clip=cell=frame=0;shown=SPEAK;next=null;
      return;
    }
    // app_chat.c Motion(). A new line starts directly. Only the two
    // forward shortcuts exist on the board. There is no reverse exit.
    clip=(action===5&&id===7?17:action===7&&id===3?18:entry[id])||id;
    action=id;
    frame=0;
    next=null;
  }
  function change(name,inSpeech=false,reduced=false){
    const id=ids.get(name)??aliases[name]??(inSpeech?SPEAK:0);
    if(name==='bed'){
      waking=null;
      night='lift';
      motion(WAVE,false);
    }else if(name==='sleep'){
      // Keep the closed-eye pose. Refreshes never move the head or eyelids.
      waking=null;
      night='sleep';
      action=shown=BOW;cell=CLOSED;
      frame=clip=0;next=null;speaking=false;
    }else if(!reduced&&(waking||night==='sleep')){
      // The second half of this very same board clip raises the head.
      // Queue the destination while speech recognition and playback advance.
      if(!waking){
        night=null;
        action=clip=BOW;
        frame=CLOSED;next=null;speaking=false;
      }
      waking={id,speaking:inSpeech};
    }else{
      night=waking=null;
      motion(id,inSpeech);
    }
  }
  function advance(now){
    if(waking&&!clip&&now>=next){
      const target=waking;
      waking=null;
      motion(target.id,target.speaking);
    }
    // app_chat.c Animate(). Draw at most one new source frame per refresh.
    // Keep the absolute deadlines, including the first and last frame holds.
    if(!clip)return;
    if(next===null)next=now;
    if(now<next)return;
    if(night==='wave'&&clip===WAVE){
      // Keep the palm open for the farewell; 16..19 close and reopen it.
      if(frame===16)frame=20;
      // At 24 the wrist is still raised. The rest of the standalone wave
      // drops it to the skirt. Go directly to the matching raised elbow.
      if(frame===25){
        night='hands';
        action=BOW;clip=HANDS;frame=6;
      }
    }
    // 8..10 briefly change the character's scale and move the hand back
    // outward. 7 and 11 share the shoulder line and continue inward.
    if(night==='hands'&&clip===HANDS&&frame===8)frame=11;
    shown=clip;
    cell=frame;
    framesRendered++;
    const delays=clips[clip].delays;
    next+=delays[cell];
    if(now-next>100)next=now+16;
    if(night){
      if(shown===WAVE){
        night='wave';
      }else if(shown===BOW){
        night='bow';
        if(cell===CLOSED){
          night='sleep';clip=frame=0;next=null;
          return;
        }
      }
    }
    if(++frame===delays.length){
      frame=0;
      if(clip>10)clip=action;
      else if(!LOOP.has(clip))clip=speaking?SPEAK:0;
    }
  }
  function draw(ctx,now){
    advance(Math.floor(now));
    const columns=clips[shown].columns;
    // Fixed full-body framing. Half-body is an explicit desktop control.
    const scale=1.2*zoom;
    ctx.drawImage(images[shown],cell%columns*width,Math.floor(cell/columns)*height,width,height,
      240-width*scale/2,48+14.4*(1-zoom),width*scale,height*scale);
  }
  return {
    change,draw,
    reset(){change('idle',false,true)},
    resting:()=>night==='sleep',
    waking:()=>!!waking,
    endSpeech(){speaking=false;if(waking)waking.speaking=false},
    speechAtlas:images[SPEAK],
    camera(mode){zoom=mode==='half'?2:1},
    inspect:()=>({
      night,waking:!!waking,
      base:night?'bed':action?names[shown>10?action:shown]:'idle',camera:zoom,renderer:'program5-v22',
      phase:shown>16?'direct':shown>10?'entry':'action',
      clip:shown,frame:cell+1,index:clips[shown].start+cell,framesRendered,
      speechVariant:action&&(shown===SPEAK||shown>=8&&shown<=10)?names[shown]:null
    })
  };
}
