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
  function change(name,inSpeech=false){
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
  function advance(now){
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
    endSpeech(){speaking=false},
    speechAtlas:images[SPEAK],
    camera(mode){zoom=mode==='half'?2:1},
    inspect:()=>({
      base:action?names[shown>10?action:shown]:'idle',camera:zoom,renderer:'program5-v19',
      phase:shown>16?'direct':shown>10?'entry':'action',
      clip:shown,frame:cell+1,index:clips[shown].start+cell,framesRendered,
      speechVariant:action&&(shown===SPEAK||shown>=8&&shown<=10)?names[shown]:null
    })
  };
}
