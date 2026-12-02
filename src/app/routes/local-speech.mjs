// Optional desktop-only preview. Audio is piped to an offline model; it is never written or queued.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from '../lib/config.mjs';
import { requireRole } from '../lib/auth.mjs';
import { HttpError,readBody } from '../lib/http.mjs';
import { dictionaryForAi } from '../lib/repo.mjs';
import { correctLocalPreview } from '../lib/local-preview-language.mjs';
const tool=fileURLToPath(new URL('../tools/local-speech-preview.py',import.meta.url));
const cap=16000*2*6;
const loopback=new Set(['127.0.0.1','::1','::ffff:127.0.0.1']);
const localHost=/^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?$/i;
let busy=false;

function settings(req) {
  const python=process.env.ACHA_LOCAL_SPEECH_PYTHON || '';
  const model=process.env.ACHA_LOCAL_SPEECH_MODEL || '';
  if (!loopback.has(config.host) || !loopback.has(req.socket.remoteAddress) ||
      !localHost.test(req.headers.host || '') ||
      req.headers.forwarded || req.headers['x-forwarded-for'] || req.headers['x-forwarded-host'] ||
      !isAbsolute(python) || !isAbsolute(model) || !existsSync(python) || !existsSync(model)) return null;
  return {python,model};
}
let worker;
function decode({python,model},pcm) {
  if(worker && (worker.python!==python || worker.model!==model)) worker.child.kill();
  if(!worker || worker.python!==python || worker.model!==model) {
    const child=spawn(python,['-u',tool,model],{stdio:['pipe','pipe','ignore'],windowsHide:true,
      env:{PATH:process.env.PATH,HF_HUB_OFFLINE:'1',TRANSFORMERS_OFFLINE:'1',PYTHONDONTWRITEBYTECODE:'1'}});
    const state={child,python,model,out:'',job:null,idle:null};
    worker=state;
    const fail=()=>{
      clearTimeout(state.idle);
      if(worker===state)worker=null;
      if(state.job){clearTimeout(state.job.timer);state.job.reject(new Error('worker'));state.job=null;}
      if(child.exitCode===null && !child.killed) child.kill();
    };
    child.once('error',fail);child.once('close',fail);child.stdin.on('error',fail);
    child.stdout.setEncoding('utf8');
    child.stdout.on('data',part=>{
      state.out+=part;
      if(state.out.length>4096){fail();return;}
      const end=state.out.indexOf('\n');
      if(end<0)return;
      try{
        const {text}=JSON.parse(state.out.slice(0,end));
        if(typeof text!=='string' || !state.job)throw new Error('invalid');
        state.out=state.out.slice(end+1);
        const {timer,resolve}=state.job;
        clearTimeout(timer);state.job=null;
        state.idle=setTimeout(()=>{if(worker===state)worker=null;child.kill();},60000);state.idle.unref();
        resolve(text.slice(0,1000));
      }catch{fail();}
    });
  }
  const state=worker;
  clearTimeout(state.idle);
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{
      if(worker===state)worker=null;
      state.job=null;
      state.child.kill('SIGKILL');
      reject(new Error('timeout'));
    },12000);
    state.job={timer,resolve,reject};
    state.child.stdin.write(pcm.toString('base64')+'\n');
  });
}
export function register(r) {
  r.get('/api/live/local-preview',({req})=>{
    requireRole('admin','reception');
    return {enabled:Boolean(settings(req))};
  });
  r.post('/api/live/local-preview',async({req})=>{
    requireRole('admin','reception');
    const conf=settings(req);
    if(!conf)throw new HttpError(404,'preview_off','기기 내 Whisper 미리보기가 꺼져 있습니다.');
    if(req.headers['sec-fetch-site']!=='same-origin'||req.headers.origin!=='http://'+req.headers.host ||
      req.headers['content-type']!=='application/octet-stream')throw new HttpError(403,'preview_origin','로컬 앱에서만 사용할 수 있습니다.');
    if(busy)throw new HttpError(429,'preview_busy','이전 문장을 처리하고 있습니다.');
    busy=true;
    try{
      const pcm=await readBody(req,cap);
      if(pcm.length<32000||pcm.length%2)throw new HttpError(400,'preview_audio','녹음 조각을 읽을 수 없습니다.');
      try{
        const raw=await decode(conf,pcm);
        return raw?correctLocalPreview(raw,dictionaryForAi().glossary):{text:'',corrections:[]};
      }
      catch{throw new HttpError(503,'preview_worker','기기 내 미리보기를 사용할 수 없습니다.');}
    }finally{busy=false;}
  });
}
