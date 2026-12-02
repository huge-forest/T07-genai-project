// 실제 UI, API 및 임시 SQLite의 통합 검수. 음원과 모델 응답은 가짜 테스트 자료만 사용한다.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { makeWav } from '../test/fixtures/worker-helpers.mjs';
import { OFFLINE_WORKER_LINES, FIXTURE_MODEL } from '../lib/ai-fixture.mjs';

const dataDir = await mkdtemp(path.join(os.tmpdir(), 'acha-workspace-fixture-'));
const workerToken = 'workspace-browser-test-only';
const output = path.resolve(process.env.MONTAGE_QA_OUTPUT || 'artifacts/montage-workspace-qa');
Object.assign(process.env, {
  DATA_DIR: dataDir,
  DEMO_MODE: '1',
  AI_PROVIDER: 'fixture',
  ALLOW_PAID_AI: '0',
  ANTHROPIC_API_KEY: '',
  WORKER_TOKEN: workerToken,
  AUTH_MAIL_MODE: 'outbox',
});
delete process.env.PUBLIC_BASE_URL;
delete process.env.CALLNOTE_FORCE_MAIN;

const checks = [];
const errors = [];
const blocked = [];
let server, browser, page, base;
async function request(url, data) {
  const response = await fetch(base + url, data === undefined ? undefined : {
    method: 'POST',
    headers: { authorization: 'Bearer ' + workerToken, 'content-type': 'application/json' },
    body: JSON.stringify(data),
  });
  const body = await response.json();
  assert.ok(response.ok, url + ' ' + JSON.stringify(body));
  return body;
}
async function visible(locator) {
  await locator.waitFor({ state: 'visible' });
}
async function navigate(name, content) {
  await page.locator('[data-route="' + name + '"]').click();
  await visible(page.locator('#centerCanvas').getByText(content, { exact: true }).first());
}
async function screenshot(name) {
  await page.screenshot({ path: path.join(output, name + '.png'), animations: 'disabled' });
}
async function report(error) {
  await writeFile(path.join(output, 'report.json'), JSON.stringify({
    status: error ? 'failed' : 'passed',
    scope: '실제 브라우저, 앱 HTTP API, 임시 SQLite. 합성 WAV와 모의 전사 일꾼 및 AI 응답 사용.',
    checks, errors, blocked, ...(error ? { message: error.message } : {}),
  }, null, 2) + '\n');
}

await mkdir(output, { recursive: true });
try {
  const { buildRouter, createApp } = await import('../server.mjs');
  const { demoAccess } = await import('../lib/auth.mjs');
  const { withWorkspace } = await import('../lib/db.mjs');
  const { seedDemo } = await import('../lib/seed.mjs');
  await withWorkspace(demoAccess(), () => seedDemo());
  const { router } = await buildRouter();
  server = http.createServer(createApp(router));
  const listening = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await listening;
  base = 'http://127.0.0.1:' + server.address().port;
  assert.equal((await request('/api/meta')).aiProvider, 'fixture');

  browser = await chromium.launch({
    headless: true,
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
    ...(process.env.E2E_CHROMIUM_PATH ? { executablePath: process.env.E2E_CHROMIUM_PATH } : {}),
  });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block',
  });
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === base) return route.continue();
    blocked.push(url.origin);
    return route.abort();
  });
  page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(base);
  await visible(page.getByRole('heading', { name: '오늘의 홈' }));
  await visible(page.locator('.agent-pane'));
  await screenshot('desktop-home');

  const taskTitle = '가짜 매장: 다음 날 부품 확인';
  const taskForm = page.locator('#homeAddTaskForm');
  await taskForm.getByRole('textbox').fill(taskTitle);
  await taskForm.getByRole('button', { name: '추가' }).click();
  const task = page.getByRole('checkbox').filter({ hasText: taskTitle });
  await visible(task);
  await task.focus();
  await page.keyboard.press('Space');
  await page.waitForFunction(title => [...document.querySelectorAll('[data-toggle-task]')]
    .some(el => el.textContent.includes(title) && el.getAttribute('aria-checked') === 'true'), taskTitle);
  await page.reload();
  await visible(task);
  assert.equal(await task.getAttribute('aria-checked'), 'true');
  checks.push('홈 할일 추가 · 키보드 완료 · 새로고침 유지');

  await navigate('calendar', '월간');
  await page.locator('[data-cal-view="week"]').click();
  await visible(page.locator('[data-cal-view="week"].active'));
  await navigate('vehicles', '차량 · 고객');
  await page.locator('#vehicleQuery').fill('가짜검색값-결과없음');
  assert.equal(await page.locator('#centerCanvas tbody tr:visible').count(), 0);
  await navigate('knowledge', '공유 지식');
  await page.locator('[data-know-tab="market"]').click();
  await visible(page.locator('[data-know-tab="market"].active'));
  await navigate('orders', '통화 · 주문');
  await page.locator('[data-orders-view="board"]').click();
  await visible(page.locator('[data-orders-view="board"].active'));
  await visible(page.locator('.board-card').first());
  await screenshot('desktop-board');
  checks.push('일정 전환 · 차량 검색 · 공유 지식 탭 · 주문 보드');

  await page.locator('#openUploadBtn').click();
  const upload = page.locator('#uploadModal');
  const submit = upload.getByRole('button', { name: '올리고 주문카드 만들기' });
  await upload.locator('input[type=file]').setInputFiles({
    name: '가짜-아차-QA.wav', mimeType: 'audio/wav', buffer: makeWav(6),
  });
  assert.equal(await submit.isDisabled(), true);
  await upload.getByRole('checkbox').check();
  const received = page.waitForResponse(res => res.url().endsWith('/api/calls/upload') && res.request().method() === 'POST');
  await submit.click();
  const acceptance = await received;
  assert.equal(acceptance.status(), 201);
  const { callId } = await acceptance.json();
  const worker = 'workspace-browser-fixture';
  const lease = await request('/api/worker/claim', { worker });
  assert.equal(lease.callId, callId);
  const segments = OFFLINE_WORKER_LINES.map((text, i) => ({ text, start: i, end: i + 1 }));
  await request('/api/worker/jobs/' + lease.jobId + '/result', {
    worker, text: OFFLINE_WORKER_LINES.join('\n'), segments, durationSec: 6, engine: 'fixture-worker',
  });
  const details = '/api/calls/' + encodeURIComponent(callId);
  let processed;
  const extractionDeadline = Date.now() + 10_000;
  do {
    processed = await request(details);
    if (processed.status === 'ready' || processed.status === 'failed') break;
    await new Promise(resolve => setTimeout(resolve, 50));
  } while (Date.now() < extractionDeadline);
  assert.equal(processed.status, 'ready', processed.error);
  assert.equal(processed.card?.aiModel, FIXTURE_MODEL, processed.card?.aiError);
  await visible(page.locator('[data-action="edit"]'));
  checks.push('업로드 동의 · 실제 접수 · 모의 전사 결과 → 카드 생성');

  await page.locator('[data-action="edit"]').click();
  await page.locator('[data-edit] [name=quoteAmount]').fill('187500');
  await page.locator('[data-edit]').getByRole('button', { name: '저장' }).click();
  await visible(page.getByText('187,500원', { exact: true }));
  assert.equal((await request(details)).card.quoteAmount, 187500);
  await screenshot('desktop-order');
  await page.locator('.wds-tabs [data-tab="transcript"]').click();
  const line = page.locator('[data-line="1"]');
  await visible(line);
  await line.locator('[data-seek]').click();
  await page.waitForFunction(() => {
    const audio = document.getElementById('realAudio');
    return !audio.paused && audio.currentTime >= 1;
  });
  await page.locator('[data-action="play"]').click();
  const newLine = '가짜별정비소 주문 담당자가 두 개로 확인했습니다.';
  await line.locator('[data-edit-line]').click();
  await line.getByRole('textbox').fill(newLine);
  await line.getByRole('button', { name: '저장' }).click();
  await visible(line.getByText(newLine, { exact: true }));
  assert.equal((await request(details)).segments[1].text, newLine);
  await page.reload();
  await visible(line.getByText(newLine, { exact: true }));
  await screenshot('desktop-transcript');
  checks.push('견적 저장 · 원음 위치 재생 · 전사 수정 · 새로고침 유지');

  const prompt = '가짜별정비소 앞범퍼 주문을 요약해 주세요';
  await page.locator('#agentInput').fill(prompt);
  const answered = page.waitForResponse(res => res.url().endsWith('/api/assistant') && res.request().method() === 'POST');
  await page.locator('#agentInput').press('Enter');
  const assistantRes = await answered;
  assert.ok(assistantRes.ok());
  const assistant = await assistantRes.json();
  assert.equal(assistantRes.request().postDataJSON().callId, callId);
  assert.ok(assistant.thread.messages.at(-1).contextCallIds.includes(callId));
  assert.ok(assistant.answer);
  await visible(page.locator('#chatStream').getByText(assistant.answer, { exact: true }));
  await page.getByRole('button', { name: '발주 할일 추가', exact: true }).click();
  await page.getByRole('button', { name: '할일에 추가', exact: true }).click();
  await visible(page.getByRole('button', { name: '추가 완료', exact: true }));
  await page.locator('.wds-tabs [data-tab="tasks"]').click();
  await visible(page.locator('#centerCanvas [data-toggle-task]').filter({ hasText: /발주 여부 확인/ }));
  checks.push('AI 요청 · 해당 통화 대화 · 할일 제안 및 연결 저장');

  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 820 });
    await page.goto(base + '/#/calls/' + encodeURIComponent(callId));
    await visible(page.locator('.order-document'));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await page.locator('#mobileAgent').click();
    await visible(page.locator('#agentInput'));
    assert.equal(await page.locator('#mobileAgent').getAttribute('aria-expanded'), 'true');
    await page.keyboard.press('Escape');
    await page.locator('#mobileNav').click();
    await page.locator('[data-route=home]').click();
    await visible(page.getByRole('heading', { name: '오늘의 홈' }));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await screenshot('mobile-' + width);
    checks.push(width + 'px 상세 화면 · AI 패널 · 홈 이동 및 가로 넘침 없음');
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator('#recordBtn').click();
  await upload.getByRole('checkbox').check();
  await upload.getByRole('button', { name: '마이크 녹음 시작' }).click();
  await visible(page.getByRole('button', { name: '녹음 중지' }));
  await page.waitForTimeout(1250);
  const recorded = page.waitForResponse(res => res.url().endsWith('/api/calls/upload') && res.request().method() === 'POST');
  await page.getByRole('button', { name: '녹음 중지' }).click();
  const recordingAcceptance = await recorded;
  assert.equal(recordingAcceptance.status(), 201);
  assert.notEqual((await recordingAcceptance.json()).callId, callId);
  checks.push('브라우저 가짜 마이크 녹음 · 서버 접수');
  assert.deepEqual(errors, []);
  assert.deepEqual(blocked, []);
  await report();
  console.log('Montage workspace browser checks passed:', checks);
} catch (error) {
  await page?.screenshot({ path: path.join(output, 'failure.png') }).catch(() => {});
  await report(error);
  throw error;
} finally {
  await browser?.close();
  server?.closeAllConnections();
  if (server?.listening) await new Promise(resolve => server.close(resolve));
  await rm(dataDir, { recursive: true, force: true });
}
