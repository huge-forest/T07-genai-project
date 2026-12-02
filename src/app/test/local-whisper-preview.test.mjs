import assert from 'node:assert/strict';
import {test} from 'node:test';
import {Readable} from 'node:stream';
import {register} from '../routes/local-speech.mjs';
import {Router} from '../lib/http.mjs';
import {withWorkspace} from '../lib/db.mjs';
const router=new Router(); register(router);
const owner={role:'admin',user:{id:'local'},workspace:{id:'demo'}};
function req(method, {remote='127.0.0.1',headers={},role='admin',body=Buffer.alloc(0)}={}) {
 const q=Readable.from([body]);q.headers={host:'127.0.0.1:1234',...headers};q.socket={remoteAddress:remote};
 return withWorkspace({...owner,role},()=>router.match(method,'/api/live/local-preview').route.handler({req:q,ip:remote}));
}
test('Whisper preview rejects non-loopback, forwarded, cross-origin and unauthorized audio before decoder',async()=>{
 const old=[process.env.ACHA_LOCAL_SPEECH_PYTHON,process.env.ACHA_LOCAL_SPEECH_MODEL];
 process.env.ACHA_LOCAL_SPEECH_PYTHON=process.execPath;
 process.env.ACHA_LOCAL_SPEECH_MODEL=process.execPath;
 try {
   assert.equal(req('GET').enabled,true);
   assert.equal(req('GET',{remote:'192.0.2.1'}).enabled,false);
   assert.equal(req('GET',{headers:{'x-forwarded-for':'demo'}}).enabled,false);
   assert.equal(req('GET',{headers:{host:'not-local.invalid'}}).enabled,false);
   await assert.rejects(()=>req('POST',{remote:'192.0.2.1'}),e=>e.status===404);
   await assert.rejects(()=>req('POST'),e=>e.status===403);
   await assert.rejects(()=>req('POST',{role:'viewer'}),e=>e.status===403);
   await assert.rejects(()=>req('POST',{headers:{'sec-fetch-site':'same-origin',origin:'http://127.0.0.1:1234','content-type':'application/octet-stream'}}),e=>e.status===400);
 } finally {
   for(const [i,key] of ['ACHA_LOCAL_SPEECH_PYTHON','ACHA_LOCAL_SPEECH_MODEL'].entries()) old[i]===undefined ? delete process.env[key] : process.env[key]=old[i];
 }
});
