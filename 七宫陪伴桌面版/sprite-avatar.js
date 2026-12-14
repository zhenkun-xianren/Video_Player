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

// One interval per pair of native cells. Time belongs to the board;
// optional subframes only sample the motion inside that interval.
export function nightIntervals(){
  const pairs=[];
  let start=0;
  function segment(id,i,to,j,ms){
    const a=clips[id].start+i, b=clips[to].start+j;
    // This pair also supplies a tiny, slow breathing motion with closed eyes.
    const steps=id===6&&i===12?48:Math.max(2,Math.ceil(ms*60/1000));
    const source=(k,n)=>[clips[k].file.split('/').at(-1),n%clips[k].columns*320,Math.floor(n/clips[k].columns)*480];
    pairs.push({a,b,from:source(id,i),to:source(to,j),ms,start,steps});
    start+=steps-1;
  }
  for(const id of [11,1,15,6]){
    const times=clips[id].delays;
    for(let i=0;i<times.length-1;i++){
      segment(id,i,id,i+1,times[i]);
    }
  }
  // The next command replaces the long, static tail of the greeting.
  const end=clips[1].delays.length-1;
  segment(1,end,15,0,clips[1].delays[end-1]);
  // Carry the same cadence through the first listening/thinking entry on wake.
  for(const id of [12,13]){
    const times=clips[id].delays;
    for(let i=0;i<times.length-1;i++)segment(id,i,id,i+1,times[i]);
  }
  return pairs;
}

export async function createSpriteAvatar(){
  const images=await Promise.all(clips.map(async spec=>{
    if(!spec)return null;
    const img=new Image();
    img.src=new URL('./motion/'+spec.file.split('/').at(-1),import.meta.url);
    await img.decode();
    return img;
  }));
  const [,,width,height]=source.crop;
  // Supplemental frames are optional. Keep the original V22 path functional
  // for offline copies that have only the original board sheets.
  const intervals=nightIntervals();
  const spans=new Map(intervals.map(pair=>[pair.a,pair]));
  const strips=[];
  const perSheet=30;
  const count=Math.ceil((intervals.at(-1).start+intervals.at(-1).steps-1)/perSheet);
  if(typeof document!=='undefined'){
    await Promise.all(Array.from({length:count},async(_,i)=>{
      const img=new Image();
      img.src=new URL('./motion/transition-night-'+String.fromCharCode(97+i)+'.png',import.meta.url);
      try{await img.decode();strips[i]=img}catch{/* native frames only */}
    }));
  }
  let action=0,clip=0,frame=0,next=null,speaking=false,zoom=1;
  let shown=SPEAK,cell=0,framesRendered=0;
  // Same Motion / Animate pair as app_chat.c. Goodnight supplies two
  // commands to this player. A wake completes the bow before releasing the hands.
  const WAVE=1,BOW=6,CLOSED=12;
  let night=null,cue=null,waking=null,sample=null,subframe=-1;
  let sleepingAt=null,breath=0,still=false,wakeEntry=0;
  function interval(id,i,start,end,reverse=false){
    const span=spans.get(clips[id].start+i);
    sample=span?{span,start,end,reverse}:null;
  }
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
    still=reduced;wakeEntry=0;
    if(name==='bed'){
      waking=sample=cue=sleepingAt=null;breath=0;
      night='lift';
      motion(WAVE,false);
    }else if(name==='sleep'){
      if(night!=='sleep'){sleepingAt=null;breath=0}
      waking=sample=cue=null;
      night='sleep';
      action=shown=BOW;cell=CLOSED;
      frame=clip=0;next=null;speaking=false;
    }else if(!reduced&&(waking||night==='sleep')){
      // Keep the last requested target. Starting ASR, receiving text or
      // starting playback during the rise must not restart the eyelids.
      if(!waking){
        waking={at:null,step:0};
        night=sample=cue=null;
      }
      waking.id=id;waking.speaking=inSpeech;
    }else{
      night=waking=sample=cue=null;
      motion(id,inSpeech);
    }
  }
  function rise(now){
    const w=waking;
    // Resume the eye-opening interval at its current subframe.
    w.at??=now-Math.round(breath*clips[BOW].delays[CLOSED]);
    if(now<w.at)return true;
    // The second half of the board's bow already opens the eyes and raises
    // the head. Its last image matches the hands-at-chest entry pose.
    const fromBow=clips[BOW].delays.length-CLOSED-1;
    const lift=w.step<fromBow;
    const hands=clips[15].delays.length-1;
    if(w.step>=fromBow+hands){
      waking=sample=null;
      motion(w.id,w.speaking);
      if(clip===12||clip===13)wakeEntry=clip;
      return false;
    }
    shown=lift?BOW:15;
    cell=lift?CLOSED+w.step:hands-(w.step-fromBow);
    const begin=w.at;
    w.at+=lift?clips[BOW].delays[cell]:clips[15].delays[cell-1];
    if(now-w.at>100)w.at=now+16;
    interval(shown,lift?cell:cell-1,begin,w.at,!lift);
    framesRendered++;
    w.step++;
    return true;
  }
  function advance(now){
    if(waking&&rise(now))return;
    if(cue!==null&&now>=cue){
      cue=null;
      night='hands';
      motion(BOW,false);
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
    const begin=next;
    next+=delays[cell];
    if(now-next>100)next=now+16;
    if(night){
      if(shown===WAVE){
        night='wave';
        // Like a new line on the board, issue Motion(6) before the static
        // tail of the greeting expires. Keep its final moving frame cadence.
        if(cell===delays.length-1)cue=now+delays[cell-1];
      }else if(shown===BOW){
        night='bow';
        if(cell===CLOSED){
          night='sleep';sample=null;clip=frame=0;next=null;
          return;
        }
      }
      interval(shown,cell,begin,cue??next);
    }else if(wakeEntry){
      interval(shown,cell,begin,next);
      if(cell===delays.length-1)wakeEntry=0;
    }
    if(++frame===delays.length){
      frame=0;
      if(clip>10)clip=action;
      else if(!LOOP.has(clip))clip=speaking?SPEAK:0;
    }
  }
  function draw(ctx,now){
    advance(Math.floor(now));
    if(night==='sleep'&&!still){
      sleepingAt??=now;
      breath=.40*(1-Math.cos((now-sleepingAt)*Math.PI/2220));
      sample={span:spans.get(clips[BOW].start+CLOSED),progress:breath};
    }
    let sheet=images[shown],columns=clips[shown].columns,index=cell;
    subframe=-1;
    if(sample){
      const {span,start,end,reverse}=sample;
      const t=sample.progress??Math.max(0,Math.min(1,(now-start)/Math.max(1,end-start)));
      const k=Math.floor(t*span.steps);
      if(k>0&&k<span.steps){
        const n=span.start+(reverse?span.steps-k:k)-1;
        const extra=strips[Math.floor(n/perSheet)];
        if(extra){
          subframe=n;
          sheet=extra;columns=6;index=n%perSheet;
        }
      }
    }
    // Fixed full-body framing. Half-body is an explicit desktop control.
    const scale=1.2*zoom;
    ctx.drawImage(sheet,index%columns*width,Math.floor(index/columns)*height,width,height,
      240-width*scale/2,48+14.4*(1-zoom),width*scale,height*scale);
  }
  return {
    change,draw,
    reset(){change('idle',false,true)},
    resting:()=>night==='sleep',
    endSpeech(){speaking=false;if(waking)waking.speaking=false},
    speechAtlas:images[SPEAK],
    camera(mode){zoom=mode==='half'?2:1},
    inspect:()=>({
      night,waking:!!waking,subframe,sheets:strips.filter(Boolean).length,
      base:night?'bed':action?names[shown>10?action:shown]:'idle',camera:zoom,renderer:'program5-v22',
      phase:shown>16?'direct':shown>10?'entry':'action',
      clip:shown,frame:cell+1,index:clips[shown].start+cell,framesRendered,
      speechVariant:action&&(shown===SPEAK||shown>=8&&shown<=10)?names[shown]:null
    })
  };
}
