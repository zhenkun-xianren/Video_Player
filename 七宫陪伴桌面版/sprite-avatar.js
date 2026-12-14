import './motion/clips.js';

// Program 5, portrait V19 (application CRC 3110D582). IDs, clip order and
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
  // The goodnight sequence uses only opaque, single source frames, with
  // authored entry frames connecting the hand and head positions.
  let night=null, waking=null;
  function change(name,inSpeech=false){
    if(name==='bed'||name==='sleep'){
      if(name==='bed'||!night){
        const bridge=shown===3||shown===13?13:shown===2||shown===12?12:0;
        const edge=bridge?(shown===bridge?cell:clips[bridge].delays.length-1):0;
        night={start:null,bridge,edge,rest:name==='sleep',part:'settle'};
      }
      if(name==='sleep')night.rest=true;
      waking=null;
      speaking=false;
      action=clip=frame=0;next=null;
      return;
    }
    if(night){
      // Retrace the bow on wake. A listen/think request arriving in the
      // same tick replaces the destination, without dropping the return.
      if(shown===6||shown===15)waking={start:null,bow:shown===6?cell:-1,entry:shown===6?16:cell};
      night=null;
    }
    const id=ids.get(name)??aliases[name]??(inSpeech?SPEAK:0);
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
  function pose(id,i){
    if(shown!==id||cell!==i)framesRendered++;
    shown=id;cell=i;
  }
  function bedtime(now){
    const q=night;
    q.start??=now;
    const ms=now-q.start;
    const sequence=(id,from,to,duration,offset,part)=>{
      q.part=part;
      const n=Math.abs(to-from)+1;
      pose(id,from+Math.sign(to-from)*Math.min(n-1,Math.floor(n*(ms-offset)/duration)));
    };
    if(!q.rest){
      if(ms<460){
        if(q.bridge)sequence(q.bridge,q.edge,0,460,0,'settle');
        return;
      }
      if(ms<700)return sequence(11,0,5,240,460,'lift');
      if(ms<2740){
        q.part='wave';
        let delay=ms-700;
        for(let i=0;i<29;i++){
          delay-=clips[1].delays[i];
          if(delay<0)return pose(1,i);
        }
        return pose(1,29);
      }
      if(ms<2950)return sequence(11,5,0,210,2740,'lower');
      if(ms<3620)return sequence(15,0,16,670,2950,'hands');
      if(ms<4630)return sequence(6,0,12,1010,3620,'bow');
    }
    q.part='sleep';
    // These contiguous cells all have closed eyes. Leave the feet planted.
    const breath=Math.max(0,ms-4630)*Math.PI/2250;
    pose(6,12-Math.round(1.5*(1-Math.cos(breath))));
  }
  function advance(now){
    if(night)return bedtime(now);
    if(waking){
      waking.start??=now;
      const n=Math.floor((now-waking.start)/24);
      if(n<=waking.bow)return pose(6,waking.bow-n);
      const i=waking.entry-(n-waking.bow-1);
      if(i>=0)return pose(15,i);
      waking=null;
    }
    // app_chat.c Animate(). Draw at most one new source frame per refresh.
    // Keep the absolute deadlines, including the first and last frame holds.
    if(!clip)return;
    if(next===null)next=now;
    if(now<next)return;
    shown=clip;
    cell=frame;
    framesRendered++;
    const delays=clips[clip].delays;
    next+=delays[cell];
    if(now-next>100)next=now+16;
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
    reset(){night=waking=null;change('idle')},
    endSpeech(){speaking=false},
    speechAtlas:images[SPEAK],
    camera(mode){zoom=mode==='half'?2:1},
    inspect:()=>({
      night:night?.part??null,waking:!!waking,
      base:night?'bed':action?names[shown>10?action:shown]:'idle',camera:zoom,renderer:'program5-v19',
      phase:shown>16?'direct':shown>10?'entry':'action',
      clip:shown,frame:cell+1,index:clips[shown].start+cell,framesRendered,
      speechVariant:action&&(shown===SPEAK||shown>=8&&shown<=10)?names[shown]:null
    })
  };
}
