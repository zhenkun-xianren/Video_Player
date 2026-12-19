import {stage, sample, previews, asleep} from './stage.js?v=live-0715';
import {Microphone} from './mic.js';

const $=id=>document.getElementById(id);
const log=$('log'), input=$('input'), auto=$('auto'), voice=$('voice');
const history=[];
const syncMode=new URLSearchParams(location.search).get('sync')==='1';
if(syncMode){
  $('syncMode').textContent='日常装同步';
  $('syncMode').href='/';
  $('syncMode').title='返回原版动作';
}
const hero=stage($('canvas'));
let actor, playback, sound, turn, retry, actionTimer, subtitleTimer, preview, sleeping=false, micState='';
let nightOutfit='normal';
const seasonalBedtimeMs=4780;
let real={background:'day',sky:'day',outfit:'normal',action:'idle'};
// Preserve the weather-selected outfit separately for temperature hysteresis.
const outfitNames={normal:'日常装',winter:'冬装',summer:'夏装',pajamas:'睡衣'};
// The URL fragment contains only allow-listed visual choices. A refresh keeps them
// in this tab without sharing preferences, speech or chat with other tabs.
const pins=new URLSearchParams(location.hash.slice(1));
const initialOutfit=pins.get('outfit');
let manualOutfit=Object.hasOwn(outfitNames,initialOutfit)?initialOutfit:null;
let manualBackground=readBackground(pins.get('background')),recordedFromSleep=false;
function readBackground(id){
  if(!id)return null;
  const labels={night:'星空',winter:'冬景',rain:'雨天',heat:'夏日',bedroom:'卧室',snow:'雪景'};
  for(const item of previews[0][1]){
    const {background,sky,effect,windy}=sample(item);
    const key=effect==='snow'||effect==='wind'?effect:background;
    if(id===key)return {id,label:labels[id]||item[1],view:{background,sky,effect,windy}};
  }
  return null;
}
function rememberPins(){
  const params=new URLSearchParams();
  if(manualOutfit)params.set('outfit',manualOutfit);
  if(manualBackground)params.set('background',manualBackground.id);
  const url=new URL(location.href);
  url.hash=params.toString();
  window.history.replaceState(window.history.state,'',url);
}
function withPins(motion){
  // A goodnight line temporarily owns the room, never the wardrobe or URL pins.
  if(motion.action==='bed'||motion.action==='sleep')return {...motion,outfit:nightOutfit};
  return {...motion,...manualBackground?.view,outfit:manualOutfit||motion.outfit};
}
function dressed(action='idle'){
  return withPins({...real,action});
}
function restoreCommand(){
  if(manualOutfit&&manualBackground)return '恢复真实环境';
  return manualBackground?'恢复自动背景':'恢复自动换装';
}
function modeLabel(){
  const reset=$('unpin');
  reset.hidden=(!manualOutfit&&!manualBackground)||sleeping||!$('scenes').hidden;
  reset.title=restoreCommand();reset.setAttribute('aria-label',reset.title);
  if(preview)return;
  const pins=[outfitNames[manualOutfit],manualBackground?.label].filter(Boolean);
  $('mode').textContent=sleeping?'晚安模式':pins.length?'手动 · '+pins.join(' / '):
    real.background==='winter'&&real.effect!=='snow'?'实时环境 · 飘雪装饰':'实时环境';
}
const note=s=>{$('feedback').textContent=s};
function caption(s){
  clearTimeout(subtitleTimer);
  const n=Math.max(14,Math.floor(($('captionBox').clientWidth-32)/parseFloat(getComputedStyle($('caption')).fontSize)));
  let pos=0;
  function page(){
    let end=pos+2*n-1;
    if(s.length>end){
      const pause=Math.max(...['，','。','！','？'].map(c=>s.lastIndexOf(c,end-1)));
      if(pause>=pos+n-2)end=pause+1;
    }
    $('caption').textContent=s.slice(pos,end);
    pos=end;
    if(pos<s.length)subtitleTimer=setTimeout(page,3500);
  }
  page();
}
function add(kind,text){
  const wrap=document.createElement('div'),bubble=document.createElement('div');
  wrap.className='message '+kind; bubble.textContent=text;wrap.append(bubble);log.append(wrap);
  log.scrollTop=log.scrollHeight;return bubble;
}
function status(s,busy=false){
  $('status').textContent=s;$('tag').classList.toggle('busy',busy);
}
const cameras=document.querySelectorAll('[data-camera]');
const seasonalButtons=[];
let dailyLens='full',seasonalLens='full',isDaily,actionHeader;
function selectLens(mode){
  for(const b of cameras){
    b.setAttribute('aria-pressed',String(b.dataset.camera===mode));
  }
  actor?.camera(mode);
}
for(const b of cameras)b.onclick=()=>{
  if(isDaily)dailyLens=b.dataset.camera;
  else seasonalLens=b.dataset.camera;
  selectLens(b.dataset.camera);
};
let pendingView;
function showActor(view){
  if(!actor){pendingView=view;return}
  actor.show(view);
  if(isDaily!==(view.outfit==='normal')){
    isDaily=view.outfit==='normal';
    selectLens(isDaily?dailyLens:seasonalLens);
    if(actionHeader)actionHeader.textContent=isDaily?(syncMode?'日常装 · 日语同步':'日常装 · 程序 5 动作'):'动作与表情';
    for(const b of seasonalButtons)b.hidden=isDaily;
  }
}
// V22 cues are tied to playback. The desktop's automatic weather
// and question cues use the board's ordinary speaking cycle (ID 4).
function dailyLineAction(cue){
  switch(cue){
    case 'greet':case 'wave':case 'doubleWave':return 'greet';
    case 'nodTwice':case 'nod':return 'nod';
    case 'shy':case 'laugh':case 'listen':case 'think':return cue;
    case 'comfort':return 'listen';
    default:return 'speak';
  }
}

function turnPose(action,phase){
  const view=dressed(action);
  if(syncMode&&view.outfit==='normal')view.conversation=phase;
  return view;
}
function standby(phase=''){
  modeLabel();
  const view=sleeping?withPins(asleep):dressed();
  if(!sleeping&&view.outfit==='normal'&&micState==='waiting')view.action='listen';
  if(syncMode&&!sleeping&&view.outfit==='normal'){
    view.conversation=phase||(micState==='waiting'?'waiting':'idle');
  }
  showActor(view);
  status(sleeping?'睡着了':micState==='waiting'?'等待说话':'等待对话');
}
function wake(){
  if(sleeping){sleeping=false;showActor(dressed());modeLabel();refresh()}
}
let offset=0;
const two=n=>String(n).padStart(2,'0');
function clock(){
  const bj=new Date(Date.now()+offset+28800000);
  $('time').textContent=two(bj.getUTCHours())+':'+two(bj.getUTCMinutes());
  $('second').textContent=two(bj.getUTCSeconds());
  $('date').textContent=(bj.getUTCMonth()+1)+'月'+bj.getUTCDate()+'日　星期'+'日一二三四五六'[bj.getUTCDay()];
}
clock();setInterval(clock,1000);
function weatherIcon(w){
  let graphic='';
  if(w.day){
    graphic='<g fill="#f4b453" stroke="#efa647" stroke-width="2"><circle cx="23" cy="19" r="10"/>'+
      Array.from({length:8},(_,i)=>'<path d="M23 2v3" transform="rotate('+i*45+' 23 19)"/>').join('')+'</g>';
  }else graphic='<path d="M29 3A17 17 0 1 0 44 27Q21 32 29 3Z" fill="#efc27a" stroke="#edb563"/><use href="#i-star" x="34" y="3" height="13" width="13" color="#ca8d50"/>';
  if(w.kind!=='clear'||w.code===1)graphic+='<path fill="#fff" stroke="#a999b6" d="M15 33C5 33 5 19 16 19A12 12 0 0 1 39 21C49 19 51 33 40 33Z"/>';
  if(w.kind==='rain')graphic+='<path d="M20 36l-3 5m13-5-3 5m13-5-3 5" stroke="#7393c7" stroke-width="2.5"/>';
  if(w.kind==='snow')graphic+='<path d="M17 39h.5m10 0h.5m10 0h.5" stroke="#7393c7" stroke-width="4"/>';
  if(w.kind==='fog')graphic+='<path d="M6 38h22m-12 4h20" stroke="#9788a6"/>';
  $('weather-icon').innerHTML=graphic;
}
let refreshing=false,weatherAt=0;
async function refresh(){
  if(refreshing)return;
  refreshing=true;
  try{
    const res=await fetch('/api/environment?outfit='+real.outfit,{signal:AbortSignal.timeout(4500)});
    if(!res.ok)throw Error('offline');
    const e=await res.json(),w=e.weather;
    offset=Date.parse(e.now)-Date.now();clock();
    real={...e.scene,action:'idle'};
    if(w){
      weatherAt=Date.parse(w.at);
      $('fresh').textContent=w.at.slice(11,16)+(e.state==='cached'?' 缓存':' 更新');
      $('condition').textContent=w.name;
      $('temp').textContent=w.temp+'°C';
      $('details').textContent='体感 '+w.feels+'°C　湿度 '+w.humidity+'%';
      $('solar').textContent='风速 '+w.wind+' km/h'+(w.sunrise?'　日出 '+w.sunrise+'　日落 '+w.sunset:'');
      weatherIcon(w);
    }else{
      emptyWeather(e.state==='loading'?'查询中…':'天气暂不可用');
    }
    modeLabel();
    if(!turn&&!preview&&!micState.match(/pending|recording/)&&!actionTimer&&actor)standby();
  }catch{
    emptyWeather('服务未连接');note('请检查七宫陪伴桌面版是否正在运行。');
  }finally{refreshing=false}
}
function emptyWeather(text){
  $('fresh').textContent='';$('details').textContent='';$('solar').textContent='';
  $('condition').textContent=text;$('temp').textContent='—';$('weather-icon').replaceChildren();weatherAt=0;
}
refresh();setInterval(refresh,15000);setTimeout(refresh,2500);
setInterval(()=>{if(weatherAt&&Date.now()+offset-weatherAt>1800000){emptyWeather('天气暂不可用');refresh()}},1000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()});

class SpeechPlayback {
  constructor(context, onStart, onIdle) {
    this.context = context;
    this.onStart = onStart;
    this.onIdle = onIdle;
    this.analyser = context.createAnalyser();
    this.analyser.fftSize = 512;
    this.analyser.connect(context.destination);
    this.samples = new Float32Array(this.analyser.fftSize);
    this.queue = [];
    this.generation = 0;
    this.running = false;
    this.source = null;
  }

  level() {
    if (!this.source) return null;
    this.analyser.getFloatTimeDomainData(this.samples);
    let energy = 0;
    for (const value of this.samples) energy += value * value;
    return Math.min(.99, Math.sqrt(energy / this.samples.length) * 6.5);
  }

  articulation() {
    if(!this.source||!this.driver)return null;
    const output=this.context.getOutputTimestamp?.();
    const clock=output?.contextTime>0?output.contextTime:this.context.currentTime;
    const time=Math.max(0,clock-this.started);
    return {voice:this.driver.sample(time),motion:this.driver.motion,time,timed:this.driver.timed};
  }

  add(encoded, text, motion, timing) {
    this.queue.push({ encoded, text, motion, timing });
    if (!this.running) void this.pump();
  }

  stop() {
    this.generation++;
    this.queue = [];
    const current = this.source;
    this.source = null;
    this.driver = null;
    if (current) current.stop();
    this.running = false;
  }

  async pump() {
    const generation = this.generation;
    this.running = true;
    try {
      while (this.queue.length && generation === this.generation) {
        const { encoded, text, motion, timing } = this.queue.shift();
        const bytes = Uint8Array.from(atob(encoded), char => char.charCodeAt(0));
        const buffer = await this.context.decodeAudioData(bytes.buffer);
        if (generation !== this.generation) return;
        const driver = window.QigongJapanese?.create(buffer.getChannelData(0),buffer.sampleRate,timing);
        const source = this.context.createBufferSource();
        source.buffer = buffer;
        source.connect(this.analyser);
        await this.onStart(text, buffer.duration, motion);
        if (generation !== this.generation) {
          source.disconnect();
          return;
        }
        this.source = source;
        await new Promise(resolve => {
          source.onended = resolve;
          this.driver=driver;
          this.started=this.context.currentTime;
          source.start(this.started);
        });
        source.disconnect();
        if (this.source === source) {this.source = null;this.driver=null}
      }
    } catch {
      if (generation === this.generation) {
        this.source = null;
        this.queue = [];
        note("浏览器没能播放这段语音。");
      }
    } finally {
      if (generation === this.generation) {
        this.running = false;
        this.onIdle();
      }
    }
  }
}



function showLine(text,motion){
  clearTimeout(actionTimer);actionTimer=0;
  if(motion.action==='bed'&&turn){
    if(turn.bedStart===undefined){
      turn.bedStart=performance.now();
      sleeping=true;modeLabel();
      showActor({...withPins(motion),restart:true});
      caption(text||turn.pending?.text||'晚安。');
    }
    return;
  }
  // Queued speech may carry a snapshot from before an environmental update.
  const view=withPins(motion);
  if(view.outfit!=='normal')showActor(view);
  else if(!isDaily)showActor({...view,action:'idle'});
  else if(motion.backgroundChange&&!turn?.boardSpeech)showActor({...view,action:'think'});
  caption(text);
}
function prepare(){
  if(!voice.checked||!window.AudioContext)return;
  sound ||= new AudioContext();
  sound.resume().catch(()=>note('请点击页面，允许浏览器播放语音。'));
  playback ||= new SpeechPlayback(sound,(text,duration,motion)=>{
    if(!turn)return;
    status('正在播报',true);
    if(motion.action==='bed'){showLine(text,motion);return}
    const view=withPins(motion);
    if(view.outfit==='normal'){
      // A single utterance can arrive as many TTS packets. Enter once.
      if(!turn.boardSpeech){
        turn.boardSpeech=true;
        showActor({...view,action:dailyLineAction(view.action),speaking:true});
      }
      if(text)caption(text);
      return;
    }
    if(text)showLine(text,motion);
  },()=>{if(turn?.done)complete(turn)});
  actor?.audio(()=>playback.level(),()=>playback.articulation());
}

const mic=new Microphone(pcm=>{
  micUi('');send({pcm});
},state=>{
  micUi(state);
  if(state==='recording'){
    recordedFromSleep=sleeping;
    wake();status('正在录音',true);caption('我在听…');showActor(turnPose('listen','hearing'));
  }else if(state==='waiting'){
    if(!turn&&!preview&&!sleeping&&dressed().outfit==='normal')showActor(turnPose('listen','waiting'));
    status(sleeping?'睡着了 · 等待说话':'等待说话');
  }
  else status('连接麦克风');
},msg=>{
  micUi('');auto.checked=false;standby();note(msg);
});
function micUi(state){
  micState=state;
  $('mic').disabled=state==='pending';
  $('mic').querySelector('span').textContent=state==='recording'?'结束并发送':state==='waiting'?'手动录音':'开始录音';
  $('mic').querySelector('use').setAttribute('href',state==='recording'?'#i-stop':'#i-mic');
  $('interrupt').disabled=!(turn||state==='recording'||state==='pending');
}
function stopMic(){clearTimeout(retry);mic.stop();micUi('')}
function resumeMic(){
  clearTimeout(retry);
  if(auto.checked&&!preview&&!$('chat').hidden&&!turn&&!micState){
    retry=setTimeout(()=>{
      if(auto.checked&&!preview&&!$('chat').hidden&&!turn&&!micState)mic.start(true);
    },450);
  }
}
function cancel(){
  clearTimeout(actionTimer);actionTimer=0;
  clearTimeout(subtitleTimer);
  if(turn){
    turn.controller.abort();
    fetch('/api/cancel',{method:'POST',body:JSON.stringify({id:turn.id}),keepalive:true}).catch(()=>{});
    turn=null;
  }
  playback?.stop();
  $('interrupt').disabled=true;
}
function complete(ctx){
  if(turn!==ctx)return;
  if(ctx.sleep&&!ctx.error){
    // Wait for both the final audio chunk and the bow, whichever is later.
    if(ctx.bedStart===undefined)showLine(ctx.pending.text,ctx.pending.motion);
    // The board-style player presents one cell at a time. A delayed browser
    // frame must not make the UI cut off the last part of the bow.
    const remaining=nightOutfit==='normal'
      ? (actor?.resting()?0:40)
      : seasonalBedtimeMs-(performance.now()-ctx.bedStart);
    if(remaining>1&&!document.hidden&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
      status('道晚安',true);
      clearTimeout(actionTimer);
      actionTimer=setTimeout(()=>{actionTimer=0;complete(ctx)},Math.ceil(remaining));
      return;
    }
  }
  turn=null;
  $('interrupt').disabled=true;
  if(ctx.error){playback?.stop();note(ctx.error);caption(ctx.error);standby()}
  else if(ctx.sleep){
    sleeping=true;standby();
  }else{
    if(ctx.done&&ctx.line&&!ctx.hadAudio)caption(ctx.line.textContent);
    if(isDaily&&ctx.line&&dressed().outfit==='normal'){
      status('等待对话');
      if(ctx.hadAudio)actor?.endSpeech();
      else showActor(dressed(dailyLineAction(ctx.pending?.motion.action)));
      // Program 5 rests for 480 ms before resuming capture.
      actionTimer=setTimeout(()=>{
        actionTimer=0;
        if(!turn&&!preview&&micState!=='recording')standby();
      },ctx.hadAudio?480:3000);
    }else if(ctx.hadAudio||!ctx.line)standby();
    else{
      status('等待对话');
      actionTimer=setTimeout(()=>{actionTimer=0;if(!turn&&!preview&&micState!=='recording')standby()},3000);
    }
  }
  resumeMic();
}
function process(ctx,m){
  switch(m.event){
    case 'transcript':
      wake();ctx.user=m.text;add('user',m.text);
      status('正在思考',true);showActor(turnPose('think','thinking'));break;
    case 'text':
      ctx.line ||= add('assistant','');
      ctx.line.textContent+=m.text;log.scrollTop=log.scrollHeight;
      ctx.sleep ||= m.motion.action==='bed';ctx.pending=m;
      if(m.motion.action==='bed'){
        nightOutfit=ctx.outfit;
        if(ctx.voice){
          // The room fades in during TTS preparation. Start the wave only
          // once, in sync with the first speech packet.
          showActor({...withPins(m.motion),action:ctx.waitInPlace?'idle':'think',face:'gentle'});
          caption(m.text);status('准备播报',true);
        }else showLine(m.text,m.motion);
        break;
      }
      if(m.motion.wardrobe||m.motion.backgroundChange){
        // Commit only acknowledged changes, independently of optional voice playback.
        if(m.motion.wardrobe){
          manualOutfit=m.motion.wardrobe==='auto'?null:m.motion.wardrobe;
          real.outfit=m.motion.automatic;
        }
        if(m.motion.backgroundChange){
          const {backgroundChange:id,backgroundLabel:label,background,sky,effect,windy}=m.motion;
          const view={background,sky,effect,windy};
          manualBackground=id==='auto'?null:{id,label,view};
          if(!manualBackground)Object.assign(real,view);
        }
        rememberPins();modeLabel();showLine(m.text,m.motion);ctx.first=true;
        status(ctx.voice?'准备播报':m.motion.backgroundChange?'背景已更新':'换装完成',true);
      }else if(!ctx.voice){showLine(m.text,m.motion);status('正在回复',true)}
      else if(!ctx.hadAudio&&!ctx.first){
        caption(m.text);ctx.first=true;status('准备播报',true);
        if(syncMode&&dressed().outfit==='normal')showActor(turnPose('think','ready'));
      }
      break;
    case 'audio':
      ctx.hadAudio=true;playback.add(m.data,m.text,m.motion,m.timing);break;
    case 'voiceUnavailable':
      note(m.text);
      if(ctx.pending&&!ctx.hadAudio){ctx.voice=false;showLine(ctx.pending.text,ctx.pending.motion)}
      break;
    case 'done':
      ctx.done=true;
      if(ctx.line)ctx.line.textContent=m.text;
      history.push({role:'user',content:ctx.user},{role:'assistant',content:m.text});
      if(history.length>18)history.splice(0,2);
      if(!playback?.running)complete(ctx);
      break;
    case 'error':case 'unheard':
      ctx.error=m.text||'刚才没听清，再说一次吧。';complete(ctx);break;
  }
}
async function send(value){
  const fromSleep=nightOutfit==='pajamas'&&(sleeping||Boolean(value.pcm&&recordedFromSleep));
  recordedFromSleep=false;
  stopMic();cancel();note('');wake();
  const ctx=turn={id:crypto.randomUUID(),outfit:dressed().outfit,controller:new AbortController(),user:value.text||'',voice:voice.checked&&!!sound};
  $('interrupt').disabled=false;
  if(ctx.user)add('user',ctx.user);
  // A direct goodnight command needs no brief thought gesture between
  // the resting pose and the wave. The server still decides the reply.
  ctx.waitInPlace=ctx.outfit==='normal'&&/^(?:七宫[，,、\s]*)?(?:晚安|我要睡觉了|我先睡啦)[呀啦哦啊~～！!。\s]*$/.test(ctx.user);
  status(ctx.user?'正在思考':'正在识别',true);
  if(!ctx.waitInPlace){
    caption(ctx.user?'让我想想…':'我听到了…');
    showActor(turnPose('think','thinking'));
  }
  try{
    const res=await fetch('/api/turn',{method:'POST',headers:{'Content-Type':'application/json'},
      signal:ctx.controller.signal,body:JSON.stringify({...value,id:ctx.id,voice:ctx.voice,history,outfit:real.outfit,manualOutfit,manualBackground:manualBackground?.id??null,fromSleep})});
    if(!res.ok)throw Error((await res.json()).error);
    const reader=res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buf='';
    while(turn===ctx){
      const {done,value}=await reader.read();
      if(done||ctx!==turn)break;
      const parts=(buf+value).split('\n');buf=parts.pop();
      for(const s of parts)if(s.trim()&&ctx===turn)process(ctx,JSON.parse(s));
    }
    if(ctx===turn&&!ctx.done)throw Error('对话中断了，请再试一次。');
  }catch(error){
    if(ctx===turn){ctx.error=error.message==='Failed to fetch'?'本地服务未连接。':error.message;complete(ctx)}
  }
}
function typed(text){
  if(!text.trim())return;
  prepare();send({text:text.trim()});
}
$('unpin').onclick=()=>typed(restoreCommand());
$('chat-form').onsubmit=e=>{e.preventDefault();typed(input.value);input.value='';input.focus()};
document.querySelectorAll('.prompts button').forEach(b=>b.onclick=()=>typed(b.textContent));
$('interrupt').onclick=()=>{
  stopMic();cancel();wake();standby('interrupt');caption('我在这里。');note('已打断，可以接着说。');resumeMic();
};
$('mic').onclick=()=>{
  if(micState==='recording'){mic.finish();return}
  prepare();cancel();stopMic();note('');mic.start(false);
};
auto.onchange=()=>{
  if(auto.checked){
    prepare();note('听到人声后开始，安静约 2 秒自动发送。');
    if(!turn&&!micState)mic.start(true);
  }else{
    stopMic();note('连续对话已关闭。');if(!turn){standby();caption(sleeping?'晚安。':'我在这里。')}
  }
};
voice.onchange=()=>{
  if(voice.checked){prepare();fetch('/api/prepare',{method:'POST'}).catch(()=>{})}
  else if(turn){cancel();wake();standby();resumeMic();note('播报已关闭。')}
};
window.addEventListener('pagehide',()=>{stopMic();cancel()});
window.addEventListener('pageshow',()=>resumeMic());
let beforeBedPreview=null;
function resetPreview(){
  $('wake').hidden=true;beforeBedPreview=null;
  preview=null;$('mode').textContent='实时环境';$('mode').classList.remove('preview');
  for(const b of document.querySelectorAll('#choices button'))b.setAttribute('aria-pressed','false');
  caption(sleeping?'晚安，明天见哦。':'今天想和我聊点什么呢？');standby();refresh();
}
function tab(scenes){
  $('chat').hidden=scenes;$('scenes').hidden=!scenes;
  $('chat-tab').setAttribute('aria-pressed',String(!scenes));$('scene-tab').setAttribute('aria-pressed',String(scenes));
  if(scenes){stopMic();cancel();note('仅预览画面，时间和天气仍显示真实数据。');standby()}
  else{resetPreview();note('');resumeMic()}
}
$('scene-tab').onclick=()=>tab(true);
$('chat-tab').onclick=()=>{if($('chat').hidden)tab(false)};
$('reset').onclick=()=>{manualOutfit=null;manualBackground=null;rememberPins();resetPreview()};
$('wake').onclick=()=>{
  if(preview?.action!=='bed')return;
  $('wake').hidden=true;
  for(const b of document.querySelectorAll('#choices button'))b.setAttribute('aria-pressed','false');
  preview={...(beforeBedPreview||dressed()),outfit:preview.outfit,action:'listen',restart:true};
  beforeBedPreview=null;
  $('mode').textContent='预览 · 唤醒';
  showActor(preview);status('预览中');caption('我醒啦。');
};
for(const [i,[title,items]] of previews.entries()){
  const h=document.createElement('h2');h.textContent=title;
  const grid=document.createElement('div');grid.className='options';
  $('choices').append(h,grid);
  if(i===2)actionHeader=h;
  items.forEach((item,index)=>{
    const btn=document.createElement('button');
    if(i===2&&item[2]!=='normal')seasonalButtons.push(btn);
    btn.textContent=item[1];btn.dataset.pose=item[3];btn.setAttribute('aria-pressed','false');
    if(i===0&&index<8){
      btn.className='picture';
      btn.style.backgroundImage='url(/art/views.png)';
      btn.style.backgroundPosition=(index%4)*100/3+'% '+(index<4?'18%':'88%');
    }
    btn.onclick=()=>{
      for(const b of document.querySelectorAll('#choices button'))b.setAttribute('aria-pressed',String(b===btn));
      const view=sample(item);
      $('wake').hidden=view.action!=='bed';
      if(view.action==='bed'){
        if(preview?.action!=='bed')beforeBedPreview=preview||dressed();
        view.outfit=preview?.outfit||dressed().outfit;
      }else beforeBedPreview=null;
      // Only scene buttons should replace the backdrop during a daily gesture.
      if(i!==0&&view.outfit==='normal'){
        const {background,sky,effect,windy}=preview||dressed();
        Object.assign(view,{background,sky,effect,windy});
      }
      preview={...view,restart:true};
      $('mode').textContent='预览 · '+item[1];$('mode').classList.add('preview');
      showActor(preview);status('预览中');caption(item[4]||item[1]);
    };
    grid.append(btn);
  });
}
add('assistant','嗨，混世魔王！我在呀。\n今天想和我聊点什么呢？');
try{
  actor=await hero;
  if(playback)actor.audio(()=>playback.level(),()=>playback.articulation());
  if(new URLSearchParams(location.search).get('preview')==='goodnight'&&!turn&&!micState&&!preview){
    tab(true);
    document.querySelector('#choices [data-pose="bed"]').click();
  }else if(preview)showActor(preview);
  else if(!turn&&!micState)standby();
  else if(pendingView)showActor(pendingView);
  pendingView=null;
  window.companion={inspect:()=>({...actor.inspect(),manualOutfit,manualBackground:manualBackground?.id??null,sleeping,micState,playing:!!playback?.running,busy:!!turn,preview:!!preview})};
}catch(e){status('素材加载失败');note(e.message)}
