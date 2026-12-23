import {createJoints} from './joints.js?v=arm-motion-3';
import {createPortrait,paintOutfit,outfitTransform} from './portrait.js';
import {createSpriteAvatar} from './sprite-avatar.js?v=night-native-6';

const panels = ['dawn','day','dusk','night','winter','rain','heat','bedroom'];
const sleep = {sky:'night',background:'bedroom',outfit:'pajamas',effect:'clear',action:'bed'};
export const asleep = {...sleep,action:'sleep'};
// Preview only drives the renderer. Local time, weather and the model are never overridden.
export const previews = [
 ['时段与天气',[
  ['dawn','清晨','normal','idle','早上好呀，记得吃早餐哦。'],
  ['day','白天','normal','wave','嗨，今天想去哪里冒险呀？'],
  ['dusk','黄昏','normal','comfort','今天也辛苦啦。'],
  ['night','深夜','normal','idle','已经很晚啦，要早点休息哦。'],
  ['winter','寒冷','winter','hug','外面挺冷，出门记得多穿一点。'],
  ['rain','下雨','normal','idle','外面下雨啦，别忘了带伞。'],
  ['heat','高温','summer','fan','今天好热，记得喝水呀。'],
  ['bedroom','晚安','normal','bed','晚安，做个好梦。明天见哦。'],
  ['winter','下雪','winter','snow','下雪啦，小心路滑哦。','snow'],
  ['day','大风','normal','idle','风好大呀，出门小心哦。','wind']
 ]],
 ['换装',[
  ['day','日常装','normal','idle'],['winter','冬装','winter','idle'],
  ['heat','夏装','summer','idle'],['bedroom','睡衣','pajamas','idle']
 ]],
 ['动作与表情',[
  ['dawn','伸懒腰','pajamas','stretch'],['day','摸肚子','summer','tummy'],
  ['day','揉眼睛','pajamas','eyes'],['dusk','比心安慰','winter','comfort'],
  ['night','打哈欠','pajamas','yawn'],['night','打瞌睡','pajamas','drowsy'],
  ['winter','抱紧双臂','winter','hug'],['winter','搓手取暖','winter','rub'],
  ['heat','扇风','summer','fan'],['heat','喝水','summer','drink'],
  ['rain','撑伞','winter','umbrella'],['winter','接雪花','winter','snow',null,'snow'],
  ['day','护住头发','summer','wind'],['bedroom','闭眼入睡','pajamas','sleep'],
  ['day','挥手','normal','wave'],['dawn','倾听','normal','listen'],
  ['day','思考','normal','think'],['dusk','点头','normal','nodTwice'],
  ['day','害羞','normal','shy'],['day','开心','normal','laugh'],
  ['day','摊手','normal','speak'],['day','指向','normal','speakPoint'],
  ['day','双手讲解','normal','speakBoth'],['day','手放胸前','normal','speakChest']
 ]]
];

export function sample([background,label,outfit,action,text,effect]) {
  const sky = panels.slice(0,4).includes(background)?background:background==='bedroom'?'night':'day';
  return {background,sky,outfit,action,effect:effect || (background==='rain'?'rain':'clear'),windy:effect==='wind'||action==='wind'};
}

const cozy = ['warm4','warm5','warm6','warm7'];
const speaking = /^speak/;
const rhythm = {
  fan:['fan','fan','drink'],rub:['rub','hug','rub'],bed:['greet','yawn','eyes','sleep'],
  stretch:['stretch','wave'],eyes:['eyes','stretch'],yawn:['yawn','eyes','drowsy'],
  drowsy:['eyes','drowsy'], hug:['hug','rub','hug']
};
function poseOf(a,outfit){
  if(outfit==='pajamas') return cozy[({yawn:1,eyes:2,sleep:3})[a]??0];
  const w=outfit==='winter',n=w?0:4;
  const offset=['stretch','tummy','eyes','wind'].indexOf(a);
  if(offset>=0)return 'gesture'+(offset+n);
  const row={wave:w?'warm0':'light4',hug:'warm1',rub:'warm2',snow:'warm3',
    fan:'light5',drink:'light6',umbrella:w?'extra4':'extra5',yawn:w?'extra6':'extra7',
    drowsy:'gesture'+(n+2),think:'talk'+(n+2),comfort:'talk'+(n+3),shy:'talk'+(n+3)};
  return row[a] || 'talk'+(n+(speaking.test(a)||a==='laugh'?1:0));
}
const read = async name => {
  const img=new Image();
  for(let attempt=0;attempt<3;attempt++){
    img.src='/art/'+name+'.png'+(attempt?'?retry='+attempt:'');
    try {await img.decode();return [name,img]} catch {
      if(attempt===2)throw Error('场景素材加载失败，请刷新页面。');
      await new Promise(resolve=>setTimeout(resolve,200*(attempt+1)));
    }
  }
};
const clamp=u=>Math.max(0,Math.min(1,u));
const smooth=u=>(u=clamp(u),u*u*(3-2*u));
function surface(w,h){
  const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
  return canvas.getContext('2d');
}
function copy(target,canvas){
  target.save();target.resetTransform();target.globalCompositeOperation='copy';
  target.drawImage(canvas,0,0);target.restore();
}

function star(c,x,y,r){
  c.beginPath();c.moveTo(x,y-r);
  c.quadraticCurveTo(x+r*.1,y-r*.1,x+r*.8,y);
  c.quadraticCurveTo(x+r*.1,y+r*.1,x,y+r);
  c.quadraticCurveTo(x-r*.1,y+r*.1,x-r*.8,y);
  c.quadraticCurveTo(x-r*.1,y-r*.1,x,y-r);c.fill();
}
// Each cell's foot anchor, measured on the transparent character atlases.
const atlas={
  light:[[201,504,502],[555,504,502],[911,504,502],[1256,502,500],[190,1069,550],[540,1069,550],[894,1069,550],[1258,1069,555]],
  warm:[[182,524,518],[544,524,518],[906,524,518],[1266,524,518],[184,1073,529],[545,1073,529],[908,1073,529],[1266,1073,529]],
  talk:[[182,528,527],[544,528,527],[906,528,527],[1268,528,527],[182,1078,533],[544,1078,533],[906,1078,533],[1268,1078,533]],
  gesture:[[182,527,523],[542,527,523],[905,527,523],[1252,527,523],[182,1075,529],[542,1075,529],[905,1075,529],[1252,1075,529]],
  extra:[[195,531,524],[552,531,524],[909,531,524],[1260,531,524],[201,1077,528],[546,1077,528],[904,1077,528],[1263,1077,528]]
};
export async function stage(canvas){
  const c=canvas.getContext('2d',{alpha:false});
  const [legacy,sheets]=await Promise.all([
    createSpriteAvatar(),Promise.all(['views','original','wardrobe','arms','extra','light'].map(read))
  ]);
  let dailyPlayer=legacy;
  if(new URLSearchParams(location.search).get('sync')==='1'){
    try{
      const rig = new URLSearchParams(location.search).get('rig');
      const player = rig === '066' ? '/daily-live-066.js?v=0.6.6'
        : rig === '070' ? '/daily-live-070.js?v=0.7.0'
        : rig === '071' ? '/daily-live-071.js?v=0.7.1'
        : rig === '072' ? '/daily-live-072.js?v=0.7.2'
        : rig === '073' ? '/daily-live-073.js?v=0.7.3'
        : rig === '074' ? '/daily-live-074.js?v=0.7.4'
        : rig === '075' ? '/daily-live-075.js?v=0.7.5'
        : rig === '076' ? '/daily-live-076.js?v=0.7.6'
        : rig === '077' ? '/daily-live-077.js?v=0.7.7'
        : rig === '078' ? '/daily-live-078.js?v=0.7.8'
        : rig === '079' ? '/daily-live-079.js?v=0.7.9'
        : rig === '0710' ? '/daily-live-0710.js?v=0.7.10'
        : rig === '0711' ? '/daily-live-0711.js?v=0.7.11'
        : rig === '0712' ? '/daily-live-0712.js?v=0.7.12'
        : rig === '0713' ? '/daily-live-0713.js?v=0.7.13'
        : rig === '0714' ? '/daily-live-0714.js?v=0.7.14'
        : rig === '0715' ? '/daily-live-0715.js?v=0.7.15'
        : rig === '0716' ? '/daily-live-0716.js?v=0.7.16'
        : rig === '0717' ? '/daily-live-0717.js?v=0.7.17'
        : rig === '0718' ? '/daily-live-0718.js?v=0.7.18'
        : rig === '0719' ? '/daily-live-0719.js?v=0.7.19'
        : rig === '0720' ? '/daily-live-0720.js?v=0.7.20'
        : rig === '0721' ? '/daily-live-0721.js?v=0.7.21'
        : rig === '0722' ? '/daily-live-0722.js?v=0.7.22'
        : rig === '0723' ? '/daily-live-0723.js?v=0.7.23'
        : rig === '080' ? '/daily-live-080.js?v=0.8.0'
        : rig === '081' ? '/daily-live-081.js?v=0.8.1'
        : rig === '082' ? '/daily-live-082.js?v=0.8.2'
        : rig === '083' ? '/daily-live-083.js?v=0.8.3'
        : rig === '084' ? '/daily-live-084.js?v=0.8.4'
        : rig === '085' ? '/daily-live-085.js?v=0.8.5'
        : rig === '086' ? '/daily-live-086.js?v=0.8.6'
        : rig === '087' ? '/daily-live-087.js?v=0.8.7'
        : rig === '088' ? '/daily-live-088.js?v=0.8.8'
        : rig === '089' ? '/daily-live-089.js?v=0.8.9'
        : rig === '0810' ? '/daily-live-0810.js?v=0.8.10'
        : rig === '0811' ? '/daily-live-0811.js?v=0.8.11'
        : rig === '0812' ? '/daily-live-0812.js?v=0.8.12'
        : rig === '0813' ? '/daily-live-0813.js?v=0.8.13'
        : rig === '0814' ? '/daily-live-0814.js?v=0.8.14' : '/daily-live.js?v=0.8.15';
      await import(player);
      dailyPlayer=await window.QigongLive.create(legacy);
    }catch(error){
      console.warn('日常装同步组件未加载',error);
      document.getElementById('syncMode').textContent='同步不可用 · 原版';
    }
  }
  const images=Object.fromEntries(sheets);
  const portrait=createPortrait(images.original,dailyPlayer.speechAtlas);
  const joints=createJoints(images,portrait);
  const frame=()=>surface(canvas.width,canvas.height);
  const currentFrame=frame(),incoming=frame(),outgoing=frame(),sky=frame(),oldSky=frame();
  const motes=Array.from({length:135},()=>[Math.random()*480,Math.random()*720,Math.random(),Math.random()*6.28]);
  let state={background:'day',outfit:'normal',action:'idle',sky:'day'},began=0,
    current='',lastAction='',zoom=1,goal=1,last=0,level=()=>0,volume=0;
  let clock=0,slot=0,active='',actualOutfit='',transition=null,skySince=-1e4,
    changeAt=-1e4,poseSince=0,lean=0,breath=0,frames=0,repeat=false,rate=0,rateAt=0,rateN=0;
  // Keep wall-clock cues in step with speech even when the GPU misses a frame.
  document.addEventListener('visibilitychange',()=>{slot=0;last=0});
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let seenWeather='',atmosphereFrom=null,skySettled=false,skyDuration=510;
  let resolution=1.5;
  function resizeActors(scale){
    copy(incoming,currentFrame.canvas);
    for(const g of [currentFrame,outgoing]){
      g.canvas.width=480*scale;g.canvas.height=720*scale;
    }
    currentFrame.drawImage(incoming.canvas,0,0,currentFrame.canvas.width,currentFrame.canvas.height);
    incoming.canvas.width=currentFrame.canvas.width;incoming.canvas.height=currentFrame.canvas.height;
    resolution=scale;
  }
  // The stage has one frame clock. Weather, subtitles and audio chunks
  // never advance or restart the board animation.
  function show(s){
    const next={...s,action:s.action||'idle'};
    if(next.action==='bed'||next.action==='sleep'){
      Object.assign(next,{sky:'night',background:'bedroom',windy:false,effect:'clear'});
      if(reduced.matches)next.action='sleep';
    }
    const changed=next.action!==state.action||next.outfit!==state.outfit||next.restart||
      (dailyPlayer.bindVoice&&next.conversation!==state.conversation)||
      Boolean(next.speaking)!==Boolean(state.speaking);
    if(changed){
      began=clock;
      repeat=Boolean(next.restart);
      if(next.outfit==='normal')dailyPlayer.change(next.action,Boolean(next.speaking),reduced.matches,next.conversation);
      else if(state.outfit==='normal')dailyPlayer.reset();
    }
    state=next;
  }
  function bg(c,s){
    const night=s.sky==='night', winter=s.background==='winter';
    const idx=panels.indexOf(night&&winter?'night':s.background);
    const x=idx%4*362+2,y=Math.floor(idx/4)*543+2;
    c.drawImage(images.views,x,y,358,538,0,0,480,720);
    if(night&&s.background==='rain'){c.fillStyle='#15173f77';c.fillRect(0,0,480,720)}
    if(s.effect==='fog'||s.effect==='cloud'&&s.sky==='day'){c.fillStyle=s.effect==='fog'?'#d8e5ef66':'#adbec52b';c.fillRect(0,0,480,720)}
  }
  function atmosphere(t,foreground,state,weight){
    if(weight<.003)return;
    const rain=state.background==='rain',snow=state.background==='winter',night=state.sky==='night';
    const count=rain?132:snow?(state.effect==='snow'?125:56):night?44:21;
    c.save();c.globalAlpha=weight;
    if(!foreground && !night && !rain && !snow){
      for(let i=0;i<3;i++){
        const x=((t*(state.effect==='wind'?47+i*9:7+i*1.5)+i*236)%780)-150,y=90+50*i;
        const g=c.createRadialGradient(x,y,5,x,y,150);
        g.addColorStop(0,'#fffcec50');g.addColorStop(1,'#fff7e000');
        c.fillStyle=g;c.fillRect(x-155,0,310,350);
        if(state.sky==='day'){
          c.save();
          c.translate(x,90+i*42);c.scale(1,.62);
          for(const [dx,dy,radius] of [[-46,2,37],[0,-15,58],[49,-4,40],[76,12,28]]){
            const cloud=c.createRadialGradient(dx,dy,2,dx,dy,radius);
            cloud.addColorStop(0,'#ffffff42');cloud.addColorStop(.65,'#fffaf432');cloud.addColorStop(1,'#fffaf400');
            c.fillStyle=cloud;c.fillRect(dx-radius,dy-radius,2*radius,2*radius);
          }
          c.restore();
        }
      }
    }
    if(state.effect==='wind'&&!foreground){
      c.lineCap='round';c.strokeStyle='#fff9';c.lineWidth=1.6;
      for(let i=0;i<12;i++){
        const u=(t*(.31+.04*(i%3))+i*.283)%1;
        const x=700*u-180,y=52+(i*109)%605+13*Math.sin(t*2+i);
        c.globalAlpha=weight*Math.sin(u*Math.PI)*.75;
        c.beginPath();c.moveTo(x,y);c.bezierCurveTo(x+28,y+10,x+65,y-14,x+106,y-9);c.stroke();
      }
      c.globalAlpha=weight;
    }
    c.lineWidth=.9;
    for(let i=0;i<count;i++){
      if((i%6===0)!==foreground)continue;
      let [x,y,z,r]=motes[i];const phase=Math.sin(t*1.6+r);
      if(rain||snow){
        x=(x+480-(t*(state.windy?85:rain?54:10))%480+phase*9+480)%480;
        y=(y+t*(rain?410+z*240:24+z*38))%740-10;
        if(foreground&&Math.abs(x-240)<74&&y<256)continue;
        if(rain){
          c.strokeStyle=foreground?'#d9f6ff61':'#ecf6ff89';
          c.beginPath();c.moveTo(x,y);c.lineTo(x-2,y+9+z*7);c.stroke();
        }else{
          c.fillStyle=foreground?'#fff9':'#fffe';c.beginPath();c.arc(x,y,.7+2.4*z,0,Math.PI*2);c.fill();
        }
      }else{
        c.fillStyle='#fff3cc';c.globalAlpha=weight*(.5+phase*.38);
        if(night){if(!foreground)star(c,x,20+y*.36,1+z*3)}
        else{y=(y+720-t*11%720)%720;x+=phase*10;star(c,x,y,1+z*2)}
      }
    }
    c.restore();
  }
  function paintActor(g,mode,key,action,t,age,dt,rig){
    const h=523*zoom,ground=71+h;
    const slow=action==='sleep'||action==='drowsy';
    let bob=Math.sin(t*(slow?1.44:2.35))*(slow?3.3:1.85)+volume*1.7;
    let side=0;
    if(action==='rub'||action==='hug')side=1.25*Math.sin(t*28);
    if(action==='wind')side=3*Math.sin(t*5);
    if(action==='fan')side=Math.sin(t*8)*2;
    if(action==='stretch')bob+=Math.sin(Math.min(age,1.5)*2.09)*7;
    if(action==='nodTwice'||action==='laugh')bob-=Math.abs(Math.sin(t*6))*7;
    if(action==='listen')side=3;
    if(action==='wave')side=Math.sin(t*5)*3;
    const follow=1-Math.exp(-dt/68);
    lean+=(side-lean)*follow;breath+=(bob-breath)*follow;
    const size=h+(reduced.matches?0:breath);
    g.resetTransform();
    g.clearRect(0,0,g.canvas.width,g.canvas.height);
    g.setTransform(resolution,0,0,resolution,0,0);
    g.save();
    g.translate(240+(reduced.matches?0:lean),ground);
    const aspect=canvas.clientWidth/canvas.clientHeight;
    if(aspect<.664)g.scale(Math.min(1.25,(2/3)/aspect),1);
    if(mode==='rig'){
      joints.paint(g,state.outfit,rig,t,volume,action,size);
    }else{
      const name=key.slice(0,-1),i=Number(key.slice(-1)),[center,bottom,height]=atlas[name][i];
      const [k,pivot]=outfitTransform(key,center,bottom,height,size);
      const x=(i%4)*362,split=name==='light'?510:540;
      const y=i<4?0:split,sh=i<4?split:1086-split;
      g.scale(k,k);g.translate(-pivot,-bottom);
      paintOutfit(g,key,images[name],x,y,362,sh,portrait,t,volume,action);
    }
    g.restore();
  }

  function accents(action,t){
    if(reduced.matches)return;
    const amount=smooth((clock-poseSince)/320);
    c.save();c.fillStyle='#fff4d9';
    if(action==='sleep'||action==='drowsy'){
      c.textAlign='center';c.font='italic 600 22px Georgia';
      for(let i=0;i<3;i++){
        const x=(t*.46+i/3)%1;
        const normal=state.outfit==='normal', half=normal&&dailyPlayer.inspect().camera>1;
        c.globalAlpha=(normal?lamp:amount)*Math.sin(Math.PI*x);
        c.font='italic 600 '+(15+11*x)+'px Georgia';
        c.shadowColor='#44244d';c.shadowBlur=4;
        c.fillText('z',(normal?(half?391:343):310+(zoom-1)*61)+38*x+Math.sin(x*6)*6,(half?228:170)-83*x);
      }
    }else if(action==='comfort'||action==='rub'){
      c.strokeStyle='#fff9eecc';c.lineWidth=1.5;c.lineCap='round';
      for(let i=0;i<3;i++){
        const q=(t*.6+i/3)%1;c.globalAlpha=amount*Math.sin(Math.PI*q);
        if(action==='comfort'){
          c.font='23px Georgia';c.fillText('♡',242+(52+i*15)*zoom,65+(166-q*95)*zoom);
        }else{
          const x=240+(32+22*q)*zoom,y=70+(139-42*q)*zoom;
          c.beginPath();c.moveTo(x,y);c.quadraticCurveTo(x+12,y-9,x+3,y-18);c.stroke();
        }
      }
    }
    c.restore();
  }
  // All participants use the same premultiplied weights. An interruption starts
  // with the last visible composite; no outstanding transition gets replayed.
  function mixPose(progress,changing){
    const w=currentFrame.canvas.width,h=currentFrame.canvas.height;
    currentFrame.resetTransform();incoming.resetTransform();
    currentFrame.clearRect(0,0,w,h);
    currentFrame.save();incoming.save();
    if(changing){
      const y=(h+350)*progress-175;
      const gradient=currentFrame.createLinearGradient(0,y-175,0,y+175);
      gradient.addColorStop(0,'#fff');gradient.addColorStop(1,'#fff0');
      currentFrame.drawImage(outgoing.canvas,0,0);
      currentFrame.globalCompositeOperation='destination-out';
      currentFrame.fillStyle=gradient;currentFrame.fillRect(0,0,w,h);
      incoming.globalCompositeOperation='destination-in';
      incoming.fillStyle=gradient;incoming.fillRect(0,0,w,h);
    }else{
      currentFrame.globalAlpha=1-progress;currentFrame.drawImage(outgoing.canvas,0,0);
      currentFrame.globalAlpha=progress;
    }
    currentFrame.globalCompositeOperation='lighter';
    currentFrame.drawImage(incoming.canvas,0,0);
    currentFrame.restore();incoming.restore();
  }
  function magic(age){
    const a=age/880;
    c.save();c.fillStyle='#fff3ca';c.globalAlpha=Math.sin(a*Math.PI)*.13;c.fillRect(0,0,480,720);
    c.globalAlpha=Math.sin(a*Math.PI);
    for(let i=0;i<52;i++){
      let [x,y,z,r]=motes[i];star(c,240+Math.sin(r+a*2)*(40+156*a),y*(1-a*.35)+30,4+z*8);
    }c.restore();
  }
  let lamp=0;
  function nightLight(dt,down){
    const fade=down?650:dailyPlayer.waking()?480:215;
    lamp+=(Number(down)-lamp)*(reduced.matches?1:1-Math.exp(-dt/fade));
    if(lamp<.003)return;
    c.save();c.globalAlpha=lamp;
    // Keep the face clear while the corners of the room fall into shade.
    const shade=c.createRadialGradient(235,225,56,240,295,437);
    shade.addColorStop(0,'#16183a09');shade.addColorStop(.55,'#18133530');
    shade.addColorStop(1,'#100d30a0');
    c.fillStyle=shade;c.fillRect(0,0,480,720);
    c.restore();
  }
  function tick(now){
    requestAnimationFrame(tick);
    const period=1000/60;
    if(now+.6<slot)return;
    slot=slot?slot+period*Math.max(1,Math.floor((now-slot)/period)+1):now+period;
    const elapsed=last?Math.max(0,now-last):period;
    const dt=Math.min(elapsed,100);
    last=now;clock+=elapsed;
    const t=clock/1000,age=(clock-began)/1000;
    frames++;rateN++;
    if(!rateAt)rateAt=now;
    if(now-rateAt>=1000){
      rate=rateN*1000/(now-rateAt);rateN=0;rateAt=now;
      // A sequence such as "bed" keeps its public action while the internal pose changes.
      if(!transition&&actualOutfit===state.outfit){
        if(rate<38&&resolution>1)resizeActors(1);
        else if(rate>56&&resolution===1)resizeActors(1.5);
      }
    }
    const daily=state.outfit==='normal';
    let a=state.action;
    if(daily){
      active=dailyPlayer.bindVoice?'daily-live':'program5-v22';current='motion';actualOutfit='normal';
      transition=null;repeat=false;
    }else{
      zoom+=(goal-zoom)*(reduced.matches?1:1-Math.exp(-dt/138));
      const chain=rhythm[state.action];
      if(state.action==='bed'&&state.outfit!=='pajamas'){
        a=age<1.95?'wave':age<3.1?'yawn':age<3.86?'drowsy':'sleep';
      }else{
        if(chain)a=chain[Math.min(chain.length-1,Math.floor(age/(state.action==='bed'?.92:1.55)))];
        if(state.face==='sleep'&&age>=3)a='sleep';
      }
      if(!reduced.matches&&a==='idle'&&!state.restart&&state.outfit!=='pajamas'){
        const loop=age%44;
        if(state.background==='rain')a='umbrella';
        else if(loop>16&&loop<18.7)a=state.outfit==='winter'?'hug':'fan';
        else if(loop>34&&loop<36.5)a=state.windy?'wind':state.effect==='snow'&&state.outfit==='winter'?'snow':'comfort';
      }
      const loud=level()||0;
      volume+=(loud-volume)*(1-Math.exp(-dt/(loud>volume?32:82)));
      // A mid-sentence pause closes the mouth without putting the hands down.
      current=poseOf(a,state.outfit);
      if(a!==lastAction||repeat||actualOutfit!==state.outfit){
        poseSince=clock;lastAction=a;repeat=false;
      }
      const mode=a==='umbrella'&&state.outfit!=='pajamas'?'prop':'rig';
      const change=actualOutfit!==state.outfit;
      if(mode!==active||change){
        if(active&&change&&!reduced.matches)changeAt=clock;
        if(active&&!reduced.matches&&actualOutfit!=='normal'){
          copy(outgoing,currentFrame.canvas);
          transition={at:clock,duration:change?610:325,change};
        }else transition=null;
        active=mode;actualOutfit=state.outfit;
      }
      const rig=joints.sample(a,state.outfit,clock,reduced.matches);
      const progress=transition?smooth((clock-transition.at)/transition.duration):1;
      if(progress>=1||reduced.matches)transition=null;
      paintActor(transition?incoming:currentFrame,mode,current,a,t,age,dt,rig);
      if(transition)mixPose(progress,transition.change);
    }
    const weather=[state.background,state.sky,state.effect].join('-');
    if(weather!==seenWeather){
      if(seenWeather&&!reduced.matches){
        copy(oldSky,sky.canvas);skySince=clock;
        // The room brightens along with the head lift. Other background
        // commands keep their usual transition.
        skyDuration=daily&&dailyPlayer.waking()?1200:510;
      }
      seenWeather=weather;skySettled=false;
    }
    const blend=smooth((clock-skySince)/skyDuration);
    if(!skySettled){
      sky.setTransform(1.5,0,0,1.5,0,0);bg(sky,state);
      if(blend<1){sky.globalAlpha=1-blend;sky.drawImage(oldSky.canvas,0,0,480,720);sky.globalAlpha=1}
      else skySettled=true;
    }
    c.setTransform(1.5,0,0,1.5,0,0);c.drawImage(sky.canvas,0,0,480,720);
    function effects(front){
      if(reduced.matches)return;
      if(blend<1&&atmosphereFrom)atmosphere(t,front,atmosphereFrom,1-blend);
      atmosphere(t,front,state,blend);
    }
    effects(false);
    if(daily){
      dailyPlayer.draw(c,now);
    }else{
      c.fillStyle='#2c173a44';c.beginPath();c.ellipse(240,594,78,10,0,0,Math.PI*2);if(zoom<1.025)c.fill();
      c.drawImage(currentFrame.canvas,0,0,480,720);
      accents(a,t);
    }
    effects(true);
    const resting=daily
      ? dailyPlayer.resting()
      : a==='sleep';
    nightLight(dt,resting);
    if(daily&&resting)accents('sleep',t);
    if(blend===1)atmosphereFrom=state;
    if(!daily&&!reduced.matches&&clock-changeAt<880)magic(clock-changeAt);
  }
  requestAnimationFrame(tick);
  return {show,endSpeech:dailyPlayer.endSpeech,resting:dailyPlayer.resting,
    camera(mode){
      if(state.outfit==='normal')dailyPlayer.camera(mode);
      else goal=mode==='half'?1.83:1;
    },
    audio:(f,voice)=>{level=f;dailyPlayer.bindVoice?.(voice)},
    inspect:()=>({...state,pose:current,camera:state.outfit==='normal'?dailyPlayer.inspect().camera:goal,
      frames,fps:Math.round(rate),rendering:active,resolution,blending:Boolean(transition),
      clip:dailyPlayer.inspect(),joints:joints.inspect()})};
}
