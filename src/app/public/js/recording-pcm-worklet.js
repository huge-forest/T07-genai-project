// Consumes only the already-consented recording stream at 16 kHz; no audible output.
class RecordingPCM extends AudioWorkletProcessor {
  buffer = new Int16Array(3200);
  n = 0;
  process(inputs){
    const line=inputs[0]?.[0];
    if(!line)return true;
    for(let k=0;k<line.length;k++){
      this.buffer[this.n++]=Math.max(-32768,Math.min(32767,Math.round(line[k]*32768)));
      if(this.n===this.buffer.length){
        this.port.postMessage(this.buffer.buffer,[this.buffer.buffer]);
        this.buffer=new Int16Array(3200);
        this.n=0;
      }
    }
    return true;
  }
}
registerProcessor('recording-pcm',RecordingPCM);
