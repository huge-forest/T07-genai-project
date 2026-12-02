import assert from 'node:assert/strict';
import {after,test} from 'node:test';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {Readable} from 'node:stream';

const dir=mkdtempSync(path.join(tmpdir(),'operations-test-'));
process.env.DATA_DIR=dir;
const {withWorkspace,db}=await import('../lib/db.mjs');
const {Router}=await import('../lib/http.mjs');
const {register}=await import('../routes/operations.mjs');
const {collectCardTerms}=await import('../lib/knowledge.mjs');
const router=new Router();
register(router);
after(()=>rmSync(dir,{recursive:true,force:true}));
const owner={workspace:{id:'ws_aaaaaaaaaaaaaaaaaaa'},user:{id:'u_test'},role:'admin'};
const guest={...owner,workspace:{id:'ws_bbbbbbbbbbbbbbbbbbb'},role:'viewer'};

function request(access,method,url,body,query={}) {
  return withWorkspace(access,()=>{
    const match=router.match(method,url);
    const req=Readable.from([Buffer.from(JSON.stringify(body??{}))]);
    req.headers={'content-type':'application/json'};
    return match.route.handler({req,params:match.params,query,ip:'test'});
  });
}

test('할일은 작업공간별로 보존하고 용어팩은 승인된 표기만 공유한다',async()=>{
  const {id}=await request(owner,'POST','/api/tasks',{title:'재고 확인'});
  await request(owner,'PATCH','/api/tasks/'+id,{done:true});
  assert.equal((await request(owner,'GET','/api/tasks')).tasks[0].done,1);
  assert.deepEqual((await request(guest,'GET','/api/tasks')).tasks,[]);
  await assert.rejects(async()=>request(guest,'POST','/api/tasks',{title:'추가'}));
  const pack='/api/knowledge-packs/parts/install';
  assert.equal((await request(owner,'POST',pack)).added,2);
  assert.equal((await request(owner,'POST',pack)).added,0);
  const market=await request(owner,'GET','/api/knowledge-packs');
  const selection={title:'정비 용어',description:'부품 명칭',category:'자동차',ids:market.shareableIds};
  await request(owner,'POST','/api/knowledge-packs',selection);
  assert.equal((await request(guest,'GET','/api/knowledge-packs')).packs.at(-1).count,2);
  await assert.rejects(()=>request(owner,'POST','/api/knowledge-packs',{...selection,ids:['unknown']}));
});
test('AI가 출처와 함께 제안한 부품 표기는 멱등하며 개인정보는 제외한다',()=>{
  withWorkspace(owner,()=>{
    const d=db(),call={id:'c_fake',segments:JSON.stringify([{text:'오일필타'}])};
    d.prepare("INSERT INTO calls(id,source,status,created_at,recorded_at,segments) VALUES(?,'seed','ready','2026-10-01','2026-10-01',?)").run(call.id,call.segments);
    const values={items:[{part:'오일필터'}],fixes:[{heard:'오일필타',fixed:'오일필터'},{heard:'이름',fixed:'담당자'}]};
    collectCardTerms(d,call,values);collectCardTerms(d,call,values);
    assert.deepEqual({...d.prepare('SELECT count(*) AS n,status,source_seg_index FROM glossary WHERE source_call_id=?').get(call.id)},{n:1,status:'pending',source_seg_index:0});
  });
});

test('달력은 한국 날짜의 납기와 통화를 표시하고 카드 확인 질문은 체크 상태를 유지한다',async()=>{
  const call='c_fake_schedule';
  withWorkspace(owner,()=>{
    const d=db(),now='2026-12-01T17:05:00Z';
    d.prepare("INSERT INTO calls(id,created_at,recorded_at,source,status,title,caller_number) VALUES(?,?,?,'seed','ready','가짜 정비 문의','01000000000')").run(call,now,now);
    d.prepare("INSERT INTO cards(call_id,created_at,updated_at,due,ask_back,quote_amount) VALUES(?,?,?,'내일 10:15',?,12000)").run(call,now,now,JSON.stringify(['재고 재확인']));
  });
  const {events}=await request(owner,'GET','/api/calendar',null,{from:'2026-12-02',to:'2026-12-03'});
  assert.deepEqual(events.map(e=>[e.type,e.date,e.time]),[['call','2026-12-02','02:05'],['parts','2026-12-03','10:15']]);
  const order=(await request(owner,'GET','/api/operations/orders')).orders.find(o=>o.id===call);
  assert.equal(order.price,12000);
  assert.equal(order.phone,'010-****-0000');
  const {tasks}=await request(owner,'GET','/api/tasks',null,{callId:call});
  assert.equal(tasks[0].title,'재고 재확인');
  await request(owner,'PATCH','/api/tasks/'+tasks[0].id,{done:true});
  assert.equal((await request(owner,'GET','/api/tasks',null,{callId:call})).tasks[0].done,1);
});

test('마켓에서 개인정보와 거래처 단가를 별도로 분류하고 강제 선택도 막는다', async()=>{
  const who={...owner,workspace:{id:'ws_ccccccccccccccccccc'}};
  withWorkspace(who,()=>{
    const add=db().prepare("INSERT INTO glossary(id,kind,term,standard,status,created_at,updated_at) VALUES(?,?,?,?,?,'2026-12-02','2026-12-02')");
    add.run('g_phone','현장말','050-0000-0000','문의 연락','approved');
    add.run('g_price','현장말','5만 원','거래처 단가','approved');
    add.run('g_customer','거래처','테스트정비소','정비소','approved');
    add.run('g_pending','오인식','브렠','브레이크','pending');
    add.run('g_good','현장말','앞 브레이크 패드','브레이크 패드','approved');
  });
  const market=await request(who,'GET','/api/knowledge-packs');
  assert.deepEqual([...market.restrictedIds].sort(),['g_customer','g_phone','g_price']);
  assert.deepEqual(market.shareableIds,['g_good']);
  assert.ok(!JSON.stringify(market).includes('050-0000-0000'));
  await assert.rejects(()=>request(who,'POST','/api/knowledge-packs',{
    title:'현장 용어',category:'자동차',ids:['g_good','g_price'],
  }),/공개할 수 없는/);
});
