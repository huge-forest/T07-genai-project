import {createHash} from 'node:crypto';
import {db, globalDb, newId, nowIso, parseJson, tx} from '../lib/db.mjs';
import {requestAccess, requireRole} from '../lib/auth.mjs';
import {HttpError, readJson} from '../lib/http.mjs';
import {limit} from '../lib/security.mjs';
import {duplicateKnowledge, proposeKnowledge, reviewKnowledge} from '../lib/knowledge.mjs';
import {CARD_STATUS_LABEL,CALL_STATUS_LABEL,maskPhone} from '../lib/repo.mjs';
import {dueSortKey} from '../lib/due-sort.mjs';

const categories = ['자동차','병원·치과','인테리어·시공','부동산','물류·유통'];
const defaults = [
  ['parts','자동차','자동차 부품·정비 표준팩',[['데루등','테일램프'],['쇼바','쇼크업소버']]],
  ['import','자동차','수입차 하체·전장팩',[['렘포더','Lemförder'],['DPF','매연저감장치']]],
  ['dental','병원·치과','치과 예약·상담 용어팩',[['지대주','임플란트 어버트먼트'],['인레이','치아 부분 보철']]],
  ['construction','인테리어·시공','인테리어 현장 용어팩',[['빠데','퍼티'],['메지','줄눈']]],
  ['property','부동산','부동산 상담 용어팩',[['전입','전입신고'],['등기부','등기사항증명서']]],
  ['shipping','물류·유통','배송·입고 용어팩',[['파렛트','팔레트'],['까대기','수작업 하역']]],
].map(([id,category,title,entries])=>({id,category,title,entries,description:''}));
const bad = message => new HttpError(400,'invalid',message);
function field(value, max) {
  if(typeof value !== 'string' || !value.trim() || value.trim().length > max) throw bad('입력한 내용과 길이를 확인해 주세요.');
  return value.trim();
}
// Only reviewed public terminology can leave a workspace. Never include notes, contact fields or source passages.
const sensitive = s => /[@*]|\d[\s.()-]*\d[\s.()-]*\d[\s.()-]*\d|\d{2,3}\s*[가-힣]\s*\d|https?:|주민번호|연락처|전화번호/i.test(s);
function restrictedTerm(row) {
  return Boolean(row && (row.kind === '거래처' || row.phone || row.contact_name ||
    sensitive(row.term+' '+(row.standard ?? '')) ||
    /(?:\d[\d,.]*|[일이삼사오육칠팔구십백천만억]+)\s*(?:억\s*원|만\s*원|원)(?![가-힣])/u.test(row.term+' '+(row.standard ?? ''))));
}
function shareable(row) {
  return row && row.status === 'approved' && ['현장말','오인식','차종'].includes(row.kind) &&
    row.term && row.standard && !restrictedTerm(row);
}
function catalogDb() {
  return requestAccess().demo ? db() : globalDb();
}
function catalog() {
  return [...defaults,...catalogDb().prepare('SELECT * FROM knowledge_packs ORDER BY rowid DESC').all().map(p=>({...p,entries:JSON.parse(p.entries)}))];
}
function tasks(callId=null) {
  const saved=db().prepare('SELECT id,title,call_id AS callId,done FROM operation_tasks WHERE (? IS NULL OR call_id=?) ORDER BY created_at,id').all(callId,callId);
  const byId=new Map(saved.map(t=>[t.id,t]));
  const cards=db().prepare("SELECT call_id,ask_back FROM cards WHERE (status='draft' OR callback=1) AND (? IS NULL OR call_id=?)").all(callId,callId);
  for(const card of cards){
    const questions=parseJson(card.ask_back,[]);
    if(!Array.isArray(questions))continue;
    for(const question of questions){
      if(typeof question!=='string'||!question.trim())continue;
      const title=question.trim();
      const id='follow_'+createHash('sha256').update(JSON.stringify([card.call_id,title])).digest('hex');
      if(!byId.has(id))byId.set(id,{id,title,callId:card.call_id,done:0,extracted:true});
      else byId.get(id).extracted=true;
    }
  }
  return [...byId.values()];
}
export function register(router) {
  router.get('/api/operations/orders',()=>{
    const rows=db().prepare(`SELECT c.id,c.title,c.caller_number,c.audio_file IS NOT NULL AND c.audio_file <> '' AS has_audio,c.status AS call_status,k.status,
      COALESCE(k.customer,c.customer) AS customer,k.car_model,k.plate,k.items,k.call_type,k.quote_amount,k.urgent
      FROM calls c LEFT JOIN cards k ON k.call_id=c.id ORDER BY c.recorded_at DESC,c.id DESC`).all();
    return {orders:rows.map(row=>({
      id:row.id,hasAudio:Boolean(row.has_audio),phone:maskPhone(row.caller_number)||'번호 미확인',customerName:row.customer,
      carModel:row.car_model,plate:row.plate,
      itemTitle:parseJson(row.items,[]).map(item=>item.part).filter(Boolean).join(', ')||row.title||'통화',
      itemSpec:row.call_type||'',price:row.quote_amount,status:CARD_STATUS_LABEL[row.status]||CALL_STATUS_LABEL[row.call_status],
      aiReviewed:row.status!=='draft',urgent:Boolean(row.urgent)
    }))};
  });
  router.get('/api/tasks',({query})=>({tasks:tasks(query.callId??null)}));
  router.post('/api/tasks',async({req,ip})=>{
    requireRole('admin','reception'); limit('write',ip);
    const body=await readJson(req,4096), title=field(body.title,200), id=newId('task');
    if(body.callId && !db().prepare('SELECT id FROM calls WHERE id=?').get(field(body.callId,100))) throw bad('연결할 통화를 찾지 못했습니다.');
    db().prepare('INSERT INTO operation_tasks(id,title,call_id,created_at) VALUES(?,?,?,?)').run(id,title,body.callId??null,nowIso());
    return {id};
  });
  router.patch('/api/tasks/:id',async({req,params,ip})=>{
    requireRole('admin','reception'); limit('write',ip);
    const body=await readJson(req,1024);
    if(typeof body.done!=='boolean') throw bad('완료 상태를 확인해 주세요.');
    const updated=db().prepare('UPDATE operation_tasks SET done=? WHERE id=?').run(Number(body.done),params.id);
    if(!updated.changes){
      const task=params.id.startsWith('follow_') && tasks().find(item=>item.id===params.id);
      if(!task)throw new HttpError(404,'missing','할일을 찾지 못했습니다.');
      db().prepare('INSERT INTO operation_tasks(id,title,call_id,done,created_at) VALUES(?,?,?,?,?)').run(task.id,task.title,task.callId,Number(body.done),nowIso());
    }
    return {done:body.done};
  });
  router.get('/api/calendar',({query})=>{
    const events=[];
    for(const c of db().prepare('SELECT c.id,c.title,c.recorded_at,k.due,k.shipped_at FROM calls c LEFT JOIN cards k ON c.id=k.call_id').iterate()){
      const add=(iso,type,badge)=>{if(iso && iso.slice(0,10)>=query.from && iso.slice(0,10)<=query.to) events.push({date:iso.slice(0,10),time:iso.slice(11,16),type,badge,title:c.title??badge,orderId:c.id});};
      const kst=iso=>iso && Number.isFinite(Date.parse(iso)) ? new Date(Date.parse(iso)+9*3600000).toISOString():null;
      add(kst(c.recorded_at),'call','통화'); add(dueSortKey(c.due,c.recorded_at),'parts','납기'); add(kst(c.shipped_at),'release','출고');
    }
    return {events:events.sort((a,b)=>(a.date+a.time).localeCompare(b.date+b.time))};
  });
  router.get('/api/knowledge-packs',()=>{
    const installed=new Set(db().prepare('SELECT id FROM installed_packs').all().map(p=>p.id));
    const rows=db().prepare('SELECT * FROM glossary').all();
    return {packs:catalog().map(({id,category,title,entries,description})=>({id,category,title,desc:description,count:entries.length,samples:entries.slice(0,3).map(e=>e.join(' → ')),installed:installed.has(id)})),shareableIds:rows.filter(shareable).map(row=>row.id),restrictedIds:rows.filter(restrictedTerm).map(row=>row.id),canPublish:requestAccess().role==='admin'};
  });
  router.post('/api/knowledge-packs',async({req,ip})=>{
    requireRole('admin'); limit('write',ip);
    const b=await readJson(req,16384), title=field(b.title,80), description=field(b.description||'선별한 현장 용어를 공유합니다.',300);
    if(!categories.includes(b.category)||sensitive(title+' '+description)||!Array.isArray(b.ids)||!b.ids.length||b.ids.length>100) throw bad('게시할 용어와 공개 정보를 확인해 주세요.');
    const lookup=db().prepare('SELECT * FROM glossary WHERE id=?');
    const entries=[...new Set(b.ids)].map(id=>{const row=lookup.get(field(id,100));if(!shareable(row))throw bad('공개할 수 없는 용어입니다.');return [row.term,row.standard];});
    const id=newId('pack');
    catalogDb().prepare('INSERT INTO knowledge_packs VALUES(?,?,?,?,?)').run(id,b.category,title,description,JSON.stringify(entries));
    return {id};
  });
  router.post('/api/knowledge-packs/:id/install',async({params,ip,req})=>{
    const {user}=requireRole('admin');limit('write',ip);
    await readJson(req,1024);
    const pack=catalog().find(p=>p.id===params.id);
    if(!pack) throw new HttpError(404,'missing','용어팩을 찾지 못했습니다.');
    return tx(d=>{
      if(!d.prepare('INSERT OR IGNORE INTO installed_packs VALUES(?)').run(pack.id).changes)return {added:0};
      let added=0;
      for(const [term,standard] of pack.entries){
        const body={kind:'현장말',term,standard};
        if(duplicateKnowledge(d,body))continue;
        const {id,revisionId}=proposeKnowledge(d,body,user.id,{legacy:true});
        reviewKnowledge(d,id,revisionId,user.id,{decision:'approve'});added++;
      }
      return {added};
    });
  });
}
