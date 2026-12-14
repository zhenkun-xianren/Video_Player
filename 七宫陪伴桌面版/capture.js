class VoiceCapture extends AudioWorkletProcessor {
  constructor(){
    super();
    this.buffer=new Int16Array(2048);
    this.offset=0;
  }
  process(inputs){
    const channel=inputs[0]?.[0];
    if(channel)for(const value of channel){
      this.buffer[this.offset++]=Math.round(32767*Math.max(-1,Math.min(1,value)));
      if(this.offset===this.buffer.length){
        this.port.postMessage(this.buffer,[this.buffer.buffer]);
        this.offset=0;
        this.buffer=new Int16Array(2048);
      }
    }
    return true;
  }
}
registerProcessor('voice-capture',VoiceCapture);
