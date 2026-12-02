// Isolated local browser/API/SQLite test, with fictional utterances only.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { once } from 'node:events';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { chromium } from 'playwright';

const tmp=await mkdtemp(path.join(os.tmpdir(),'acha-speaker-browser-'));
Object.assign(process.env,{DATA_DIR:tmp,DEMO_MODE:'1',AI_PROVIDER:'fixture',ALLOW_PAID_AI:'0',ANTHROPIC_API_KEY:''});
delete process.env.CALLNOTE_FORCE_MAIN;
const { demoAccess }=await import('../lib/auth.mjs');
const { db, withWorkspace }=await import('../lib/db.mjs');
const { buildRouter,createApp }=await import('../server.mjs');
const id='call_speaker_browser_fixture';
const segments=[
  {start:0,end:1.5,speaker:'대리점',text:'안녕하세요, 무엇을 도와드릴까요?'},
  {start:2,end:4,speaker:'정비소',text:'G80 몰딩 두 개 주문 부탁드려요.'},
  {start:5,end:6,text:'네, 잠시만요.'},
  {start:7,end:8,text:'재고 확인하고 연락드릴게요.'},
];
const now=new Date().toISOString();
await withWorkspace(demoAccess(),()=>db().prepare("INSERT INTO calls(id,created_at,recorded_at,source,status,transcript,segments,is_fake) VALUES(?,?,?,'upload','ready',?,?,1)").run(id,now,now,segments.map(s=>s.text).join(' '),JSON.stringify(segments)));
const {router}=await buildRouter();
const server=http.createServer(createApp(router));
server.listen(0,'127.0.0.1');
await once(server,'listening');
const base='http://127.0.0.1:'+server.address().port;
let browser;
try {
  browser=await chromium.launch({headless:true,...(process.env.E2E_CHROMIUM_PATH?{executablePath:process.env.E2E_CHROMIUM_PATH}:{})});
  const page=await browser.newPage({viewport:{width:1440,height:900},serviceWorkers:'block'});
  await page.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
  await page.goto(base+'/#/calls/'+id+'?tab=transcript');
  const row=i=>page.locator('[data-line="'+i+'"]');
  for (const [i,label] of ['우리 쪽','고객','화자 미확인','우리 쪽 · 추정'].entries()) {
    const text=row(i).locator('.transcript-speaker');
    await text.waitFor();
    assert.equal(await text.textContent(),label);
  }
  if(process.env.ACHA_SPEAKER_SCREENSHOT) await page.locator('.transcript-panel').screenshot({path:process.env.ACHA_SPEAKER_SCREENSHOT});
  await row(2).locator('[data-edit-speaker]').click();
  await row(2).getByLabel('화자').selectOption('customer');
  const response=page.waitForResponse(r=>r.url().endsWith('/transcript/speaker')&&r.request().method()==='PATCH');
  await row(2).getByRole('button',{name:'저장'}).click();
  assert.equal((await response).status(),200);
  await row(2).getByText('고객',{exact:true}).waitFor();
  await page.reload();
  await row(2).getByText('고객',{exact:true}).waitFor();
  assert.match(await row(2).textContent(),/네, 잠시만요/);
  console.log('PASS: explicit/unknown/estimate labels; persisted user correction after reload');
} finally {
  await browser?.close();
  await new Promise(resolve=>server.close(resolve));
  await rm(tmp,{recursive:true,force:true});
}
