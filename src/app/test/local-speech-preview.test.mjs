import assert from 'node:assert/strict';
import {test} from 'node:test';
import { koreanLocalSpeechStatus, installKoreanLocalSpeech, startLocalSpeechPreview } from '../public/js/local-speech-preview.js';
const next = () => new Promise(resolve=>setImmediate(resolve));
const track = {kind:'audio',readyState:'live'};
const given = (availability) => class {
  processLocally;
  static async available(opts){ assert.deepEqual(opts,{langs:['ko-KR'],processLocally:true});return availability; }
};
// The actual API exposes a prototype accessor; mock it the same way.
class Ready {
  get processLocally(){return this.local;}
  set processLocally(value){this.local=value;}
  static async available(opts){assert.deepEqual(opts,{langs:['ko-KR'], processLocally:true});return 'available';}
  static async install(opts){assert.equal(opts.processLocally,true);return true;}
  start(v){assert.equal(this.processLocally,true);assert.equal(v,track);Ready.instance=this;this.onstart();}
  abort(){this.aborted=true;}
}

test('only available on-device recognition starts on the recording track and emits real incremental results', async()=>{
  const updates=[], states=[];
  const stop=startLocalSpeechPreview(track,{onState:s=>states.push(s),onText:(a,b)=>updates.push([a,b])},Ready);
  await next();
  const engine=Ready.instance;
  assert.equal(engine.lang,'ko-KR');
  assert.deepEqual(states,['listening']);
  const result=(t,isFinal)=>Object.assign([{transcript:t}],{isFinal});
  engine.onresult({results:[result('브레이크 패드',true),result('두 개',false)]});
  engine.onresult({results:[result('브레이크 패드',true),result('두 개',true)]});
  assert.deepEqual(updates,[['브레이크 패드','두 개'],['브레이크 패드 두 개','']]);
  stop();
  assert.equal(engine.aborted,true);
  assert.equal(engine.onresult,null);
});

test('missing language pack, unsupported browser, and stop-before-probe never start a recognizer', async()=>{
  class Missing extends Ready {static async available(){return 'downloadable';} start(){assert.fail('not installed');}}
  const status=[];
  const listener={onState:s=>status.push(s),onText:()=>assert.fail('unexpected text')};
  const stop=startLocalSpeechPreview(track,listener,Missing);
  await next();stop();
  assert.deepEqual(status,['downloadable']);
  assert.equal(await koreanLocalSpeechStatus(given('available')),'unavailable');
  assert.equal(await installKoreanLocalSpeech(Ready),true);
  const abort=startLocalSpeechPreview(track,listener,Ready);
  abort(); await next();
  assert.deepEqual(status,['downloadable']);
});
