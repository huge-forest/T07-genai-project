// 가짜 로컬 데모의 실제 앱 화면을 조작해 세로형 사용 영상을 기록한다.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';

const base = new URL(process.env.APP_URL || 'http://127.0.0.1:5627');
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(base.hostname));
const meta = await (await fetch(new URL('/api/meta', base))).json();
assert.equal(meta.demo, true, '가짜 데모에서만 촬영한다.');
const out = path.resolve(process.env.CAPTURE_DIR || 'artifacts/montage-video');
await mkdir(out, { recursive: true });
const browser = await chromium.launch({headless:true, ...(process.env.E2E_CHROMIUM_PATH ? {executablePath:process.env.E2E_CHROMIUM_PATH} : {})});
const context = await browser.newContext({viewport:{width:520,height:654}, locale:'ko-KR', serviceWorkers:'block'});
await context.route('**/*', r => new URL(r.request().url()).origin === base.origin ? r.continue() : r.abort());
const app = await context.newPage();
const stage = await browser.newPage({viewport:{width:720,height:1280}, deviceScaleFactor:1});
const notes = [];
const chapters = [
  ['오늘의 홈', '남은 할 일과 새 통화를 확인합니다.'],
  ['통화 · 주문 열기', '메뉴에서 통화 · 주문을 선택합니다.'],
  ['주문카드 확인', '목록에서 확인할 통화를 누릅니다.'],
  ['전사 전문 읽기', '전사 탭에서 실제로 오간 말을 확인합니다.'],
  ['연결된 할 일', '이 통화에서 이어서 할 일을 입력하고 저장합니다.']
];
const shell = `<meta charset="utf-8"><style>
*{box-sizing:border-box}body{margin:0;font-family:"Noto Sans CJK KR","Apple SD Gothic Neo",sans-serif;background:#132343;color:white}
header{height:112px;display:flex;align-items:center;gap:14px;margin:0 34px;border-bottom:1px solid #3b4a65}
b{font-size:34px}header small{margin-left:auto;color:#ccdaed;font-size:21px;font-weight:600}
.mark{width:34px;height:34px;background:#c7f6c7;border-radius:9px;display:flex;align-items:center;justify-content:center;gap:3px}
.mark i{width:3px;border-radius:3px;background:#132343;height:11px}.mark i:nth-child(2){height:19px}
h1{margin:32px 34px;font-size:56px;line-height:1.25;letter-spacing:-2px}
figure{position:absolute;overflow:hidden;left:30px;top:252px;width:660px;height:830px;margin:0;background:white;border-radius:20px}
#screen{width:100%;height:100%;display:block}#point{position:absolute;display:none;width:30px;height:30px;border-radius:50%;border:3px solid #0066ff;background:#0066ff35;transform:translate(-50%,-50%);box-shadow:0 0 0 3px #ffffffaa}
footer{position:absolute;top:1110px;left:34px;right:34px}#desc{font-size:28px;line-height:1.5;margin:0 0 30px;letter-spacing:-1px}
#track{height:4px;background:#42516c;border-radius:2px}#fill{height:4px;background:#a6ebb4}
</style><header><span class=mark><i></i><i></i><i></i></span><b>아차</b><small>사용 가이드 · 예시 데이터</small></header><h1></h1><figure><img id=screen><i id=point></i></figure><footer><p id=desc></p><div id=track><div id=fill></div></div></footer>`;
const frameRate = 10;
const target = path.join(out, 'acha-usage.mp4');
let encoder;
let encoding;
let cursor = null;
let previous = null;
let previousWrapper = null;
let frames = 0;
async function chapter(index) {
  cursor = null;
  previous = null;
  await stage.evaluate(({title, desc, percent}) => {
    document.querySelector('h1').textContent = title;
    document.querySelector('#desc').textContent = desc;
    document.querySelector('#fill').style.width = percent + '%';
  }, {title:chapters[index][0],desc:chapters[index][1],percent:(index+1)*20});
  notes.push({title:chapters[index][0], start:frames/frameRate});
}
async function capture(count) {
  for(let i=0;i<count;i++){
    const screen = await app.screenshot({type:'jpeg',quality:92});
    const point = cursor ? cursor.x+','+cursor.y : '';
    if(!previous || previous.point!==point || !previous.screen.equals(screen)){
      await stage.evaluate(async ({source,marker})=>{
        const img=document.querySelector('#screen');
        img.src=source; await img.decode();
        const p=document.querySelector('#point');p.style.display=marker?'block':'none';
        if(marker){p.style.left=(marker.x/520*100)+'%';p.style.top=(marker.y/654*100)+'%';}
      },{source:'data:image/jpeg;base64,'+screen.toString('base64'),marker:cursor});
      previousWrapper=await stage.screenshot({type:'jpeg',quality:94});
      previous={screen,point};
    }
    if(!encoder.stdin.write(previousWrapper))await once(encoder.stdin,'drain');
    frames++;
  }
}
async function click(target) {
  await target.scrollIntoViewIfNeeded();
  const b=await target.boundingBox();assert.ok(b);
  cursor={x:Math.max(5,Math.min(515,b.x+Math.min(b.width/2,95))),y:b.y+b.height/2};
  await capture(7);
  await target.click();
  cursor=null;
  await capture(5);
}
async function proof(index) {
  await stage.screenshot({path:path.join(out,`scene-${index+1}.png`)});
}
try {
  await stage.setContent(shell);
  await app.goto(base.href);
  await app.locator('#homePlayHg').waitFor();
  encoder=spawn('ffmpeg',['-hide_banner','-loglevel','error','-y','-f','image2pipe','-framerate',String(frameRate),'-vcodec','mjpeg','-i','pipe:0','-r','30','-pix_fmt','yuv420p','-c:v','libx264','-preset','veryfast','-crf','19','-movflags','+faststart',target],{stdio:['pipe','inherit','inherit']});
  encoding=once(encoder,'exit');
  await chapter(0);await capture(30);await proof(0);
  await chapter(1);await click(app.locator('#mobileNav'));await capture(12);await proof(1);
  await click(app.locator('[data-route="orders"]'));
  const rows=app.locator('#centerCanvas [data-open-order]');
  await rows.first().waitFor();
  await chapter(2);await capture(12);
  const preferred=rows.filter({hasText:/그랜저/}).first();
  const chosen=await preferred.count()?preferred:rows.first();
  await click(chosen);
  const transcript=app.locator('.wds-tabs [data-tab="transcript"]');
  await transcript.waitFor();await capture(35);await proof(2);
  await chapter(3);await click(transcript);await capture(32);await proof(3);
  await chapter(4);await click(app.locator('.wds-tabs [data-tab="tasks"]'));
  const taskInput = app.locator('#homeNewTaskInput');
  const taskTitle = '부품 재고 확인 후 회신';
  await taskInput.waitFor();
  await taskInput.scrollIntoViewIfNeeded();
  await capture(8);
  await taskInput.fill('부품 재고 확인');await capture(6);
  await taskInput.fill(taskTitle);await capture(12);
  await click(app.locator('#homeAddTaskForm button'));
  await app.getByText(taskTitle, {exact:true}).first().waitFor();
  await capture(32);await proof(4);
  encoder.stdin.end();const [code]=await encoding;assert.equal(code,0);
  await writeFile(path.join(out,'capture.json'),JSON.stringify({demo:true,width:720,height:1280,duration:frames/frameRate,chapters:notes},null,2));
  console.log(target);
} finally {
  if(encoder && encoder.exitCode===null && !encoder.killed) encoder.kill();
  await browser.close();
}
