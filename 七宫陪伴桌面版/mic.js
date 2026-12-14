// The microphone is opened only after a user gesture. No files are recorded.
export function encode(pcm){
  const bytes = new Uint8Array(pcm.buffer,pcm.byteOffset,pcm.byteLength);
  let s='';
  for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(s);
}

export class Microphone {
  constructor(onAudio,onState,onError){
    Object.assign(this,{onAudio,onState,onError,seq:0,session:null});
  }
  stop(){
    ++this.seq;
    const r=this.session;
    this.session=null;
    if(!r)return;
    r.request.abort();
    r.monitor.port.onmessage=null;
    r.monitor.disconnect();r.source.disconnect();r.silent.disconnect();
    for(const t of r.stream.getTracks())t.stop();
  }
  finish(){
    const r=this.session;
    if(!r)return;
    this.stop();
    const samples=new Int16Array(Math.min(r.frames,320000));
    let pos=0;
    for(const part of r.chunks){
      if(pos>=samples.length)break;
      samples.set(part.subarray(0,samples.length-pos),pos);pos+=part.length;
    }
    if(samples.length<4000)this.onError('录音太短，请再说一次。');
    else this.onAudio(encode(samples));
  }
  async start(automatic){
    this.stop();
    const id=this.seq;
    this.onState('pending');
    let stream;
    try{
      if(!navigator.mediaDevices?.getUserMedia)throw Error('no mic');
      this.context ||= new AudioContext({sampleRate:16000});
      const ctx=this.context;
      await ctx.resume();
      this.module ||= ctx.audioWorklet.addModule('/capture.js');
      await this.module;
      if(id!==this.seq)return;
      stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
      if(id!==this.seq){stream.getTracks().forEach(t=>t.stop());return}
      const source=ctx.createMediaStreamSource(stream);
      const monitor=new AudioWorkletNode(ctx,'voice-capture'),silent=ctx.createGain();
      silent.gain.value=0;
      const r=this.session={stream,monitor,silent,source,automatic,heard:false,frames:0,
        chunks:[],pending:[],request:new AbortController(),key:crypto.randomUUID()};
      stream.getAudioTracks()[0].onended=()=>{
        if(this.session===r){this.stop();this.onError('麦克风已断开，请重新连接。')}
      };
      monitor.port.onmessage=({data})=>{
        if(this.session!==r)return;
        if(automatic){
          r.pending.push(data);
          if(r.pending.length>24){this.stop();this.onError('人声检测速度过慢，请重试。');return}
          void this.detect(r);
        }else{
          r.chunks.push(data);r.frames+=data.length;
          if(r.frames>=320000)this.finish();
        }
      };
      source.connect(monitor).connect(silent).connect(ctx.destination);
      this.onState(automatic?'waiting':'recording');
    }catch(e){
      stream?.getTracks().forEach(t=>t.stop());
      if(id===this.seq){this.stop();this.onError('麦克风无法打开，请检查权限，也可以使用文字。')}
    }
  }
  async detect(r){
    if(r.busy)return;
    r.busy=true;
    try{
      while(this.session===r && r.pending.length){
        const pcm=r.pending.shift();
        const response=await fetch('/api/vad',{method:'POST',body:pcm,headers:{'X-Stream':r.key},signal:r.request.signal});
        if(!response.ok)throw Error('VAD');
        const {heard,end}=await response.json();
        if(this.session!==r)return;
        r.chunks.push(pcm);r.frames+=pcm.length;
        if(heard&&!r.heard){r.heard=true;this.onState('recording')}
        if(!r.heard&&r.frames>12288)r.frames-=r.chunks.shift().length;
        if(end||r.frames>=320000){this.finish();return}
      }
    }catch(err){
      if(this.session===r){this.stop();this.onError('本地人声检测不可用，请改用手动录音。')}
    }finally{r.busy=false}
  }
}
