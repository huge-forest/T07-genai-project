const FRAME_MS = 200; // Recording worklet emits 3200 samples at 16 kHz.
const MIN_FRAMES = 5;
const MAX_FRAMES = 28;
const UPDATE_FRAMES = 4;
const TRAIL_FRAMES = 3;
const MAX_PENDING = 3;

function voice(buffer) {
  const pcm = new Int16Array(buffer);
  let energy = 0;
  for (const sample of pcm) energy += sample * sample;
  return Math.sqrt(energy / Math.max(1, pcm.length)) >= 125;
}

export function startLocalWhisperPreview(stream, {onState,onText}, access) {
  let ended=false, context, source, capture, gain, controller, active=null, serial=0;
  let retryTimer, failures=0;
  let recent=[], latest=null;
  const pending=[], lines=[];
  function paint(draft='',detail){
    onText(lines.join('\n').slice(-12000),draft,detail);
  }
  async function pump(){
    if(ended || controller || retryTimer)return;
    const job=pending[0] || latest;
    if(!job)return;
    if(pending[0]===job)pending.shift();else latest=null;
    const length=job.frames.reduce((n,part)=>n+part.byteLength,0);
    if(length<32000)return;
    const pcm=new Uint8Array(length);
    let n=0;
    for(const buffer of job.frames){const bytes=new Uint8Array(buffer);pcm.set(bytes,n);n+=bytes.length;}
    controller=new AbortController();
    try{
      const result=await fetch('/api/live/local-preview',{
        method:'POST',headers:{
          'Content-Type':'application/octet-stream',
          'X-Ahmatda-Actor':access.user.id,
          'X-Ahmatda-Workspace':access.workspace.id,
        },body:pcm,signal:controller.signal,credentials:'same-origin',
      });
      if(!result.ok)throw new Error('preview');
      const {text,corrections}=await result.json();
      if(ended)return;
      failures=0;
      onState('listening');
      const words=typeof text==='string'?text.trim():'';
      if(job.final){
        if(words)lines.push(words);
        if(lines.length>300)lines.shift();
        paint(active?.text,{corrections, revision:job.draft && words && !words.startsWith(job.draft)?{from:job.draft,to:words}:null});
      }else if(active?.id===job.id && words){
        const prior=active.text;
        active.text=words;
        paint(words,{corrections,revision:prior && !words.startsWith(prior)?{from:prior,to:words}:null});
      }
    }catch{
      if(!ended){
        onState('unavailable');
        failures++;
        if(job.final&&failures<3)pending.unshift(job);
        retryTimer=setTimeout(()=>{retryTimer=null;void pump();},Math.min(2500,FRAME_MS*2**failures));
      }
    }finally{
      controller=null;
      if(!ended&&!retryTimer)void pump();
    }
  }
  function receive(buffer){
    if(ended)return;
    const spoken=voice(buffer);
    if(!active){
      if(!spoken){recent=[buffer];return;}
      active={id:++serial,frames:[...recent],quiet:0,speech:0,text:'',lastUpdate:0};
      recent=[];
      onState('listening');
    }
    active.frames.push(buffer);
    active.quiet=spoken?0:active.quiet+1;
    active.speech+=Number(spoken);
    const count=active.frames.length;
    if(active.quiet>=TRAIL_FRAMES||count>=MAX_FRAMES){
      const job={ id:active.id, frames:active.frames, final:true, draft:active.text };
      if(latest?.id===job.id)latest=null;
      const qualified=count>=MIN_FRAMES && active.speech>=2;
      active=null;
      if(qualified){
        if(pending.length>=MAX_PENDING){pending.shift();onState('behind');}
        pending.push(job);
      }else paint();
      recent=spoken?[]:[buffer];
    }else if(count>=MIN_FRAMES && active.speech>=2 && count-active.lastUpdate>=UPDATE_FRAMES){
      active.lastUpdate=count;
      latest={id:active.id,frames:active.frames.slice(),final:false};
    }
    void pump();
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
      capture.port.onmessage=({data})=>receive(data);
      source.connect(capture);capture.connect(gain);gain.connect(context.destination);
      await context.resume();
      if(!ended)onState('listening');
    }catch{if(!ended)onState('unavailable');}
  })();
  return ()=>{
    ended=true;controller?.abort();clearTimeout(retryTimer);
    if(capture)capture.port.onmessage=null;
    source?.disconnect();capture?.disconnect();gain?.disconnect();
    if(context&&context.state!=='closed')void context.close().catch(()=>{});
    pending.length=lines.length=0;recent=[];latest=active=null;
  };
}
