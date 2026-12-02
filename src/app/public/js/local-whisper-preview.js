export function startLocalWhisperPreview(stream, {onState,onText}, access) {
  let ended=false, context, source, capture, gain, controller;
  const buffers=[];
  let length=0, transcript='';
  const chunkSize=128000; // 4 seconds, 16 kHz, signed 16-bit.
  async function send(pcm){
    controller=new AbortController();
    try {
      const result=await fetch('/api/live/local-preview',{
        method:'POST',
        headers:{
          'Content-Type':'application/octet-stream',
          'X-Ahmatda-Actor':access.user.id,
          'X-Ahmatda-Workspace':access.workspace.id,
        },
        body:pcm,signal:controller.signal,credentials:'same-origin',
      });
      if(!result.ok){if(!ended)onState('unavailable');return;}
      const {text}=await result.json();
      if(ended)return;
      onState('listening');
      if(text?.trim()){
        transcript=[transcript,text.trim()].filter(Boolean).join(' ').slice(-3000);
        onText(transcript,'');
      }
    } catch {if(!ended) onState('unavailable');}
    finally{controller=null;}
  }
  void (async()=>{
    try{
      context=new AudioContext({sampleRate:16000});
      await context.audioWorklet.addModule('/js/recording-pcm-worklet.js');
      if(ended)return;
      if(context.sampleRate!==16000)throw Error('samplerate');
      source=context.createMediaStreamSource(stream);
      capture=new AudioWorkletNode(context,'recording-pcm');
      gain=context.createGain();
      gain.gain.value=0;
      capture.port.onmessage=({data})=>{
        if(ended)return;
        const part=new Uint8Array(data); buffers.push(part);length+=part.length;
        if(length<chunkSize)return;
        const pcm=new Uint8Array(length);
        let n=0;
        for(const item of buffers){pcm.set(item,n);n+=item.length;}
        buffers.length=0; length=0;
        if(!controller) void send(pcm);
      };
      source.connect(capture); capture.connect(gain);gain.connect(context.destination);
      await context.resume();
      if(!ended)onState('listening');
    }catch{if(!ended)onState('unavailable');}
  })();
  return ()=>{
    ended=true;
    controller?.abort();
    if(capture)capture.port.onmessage=null;
    source?.disconnect();capture?.disconnect();gain?.disconnect();
    if(context&&context.state!=='closed')void context.close().catch(()=>{});
    buffers.length=0;transcript='';
  };
}
