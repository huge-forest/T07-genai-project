import assert from 'node:assert/strict';
import {test} from 'node:test';
import {startLocalWhisperPreview} from '../public/js/local-whisper-preview.js';

test('streaming preview updates a live draft, commits on a pause and stops cleanly',async t=>{
  let port;
  class Node {connect(){} disconnect(){}}
  class Context {
    sampleRate=16000;state='running';destination={};
    audioWorklet={addModule:async()=>{}};
    createMediaStreamSource(){return new Node();}
    createGain(){return Object.assign(new Node(),{gain:{value:1}});}
    async resume(){}
    async close(){this.state='closed';}
  }
  class Worklet extends Node {constructor(){super();port=this.port={};}}
  let number=0;
  t.mock.method(globalThis,'fetch',async()=>new Response(JSON.stringify({text:['브레이크','브레이크 패드','두 개','두 개 부탁합니다'][number++]}),{status:200}));
  Object.defineProperty(globalThis,'AudioContext',{configurable:true,value:Context});
  Object.defineProperty(globalThis,'AudioWorkletNode',{configurable:true,value:Worklet});
  const seen=[];
  const stop=startLocalWhisperPreview({}, {onState(){},onText:(f,i)=>seen.push([f,i])},{user:{id:'local'},workspace:{id:'test'}});
  const turn=()=>new Promise(r=>setImmediate(r));
  try{
    await turn();
    const emit=(frames,amp)=>{for(let i=0;i<frames;i++)port.onmessage({data:new Int16Array(3200).fill(amp).buffer});};
    emit(5,500);await turn();
    assert.deepEqual(seen.at(-1),['','브레이크']);
    emit(3,0);await turn();
    assert.deepEqual(seen.at(-1),['브레이크 패드','']);
    emit(5,500);await turn();
    assert.deepEqual(seen.at(-1),['브레이크 패드','두 개']);
    emit(3,0);await turn();
    assert.deepEqual(seen.at(-1),['브레이크 패드\n두 개 부탁합니다','']);
  }finally{
    stop();
    delete globalThis.AudioContext;
    delete globalThis.AudioWorkletNode;
  }
  assert.equal(port.onmessage,null);
});
