import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { stat } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const child = fork(fileURLToPath(new URL('./start-demo.mjs', import.meta.url)), ['--port', '0'], {
  stdio: ['ignore', 'pipe', 'inherit', 'ipc'],
  env: {
    ...process.env,
    HOST: '0.0.0.0',
    PORT: '1',
    DATA_DIR: '',
    DEMO_MODE: '0',
    AI_PROVIDER: 'anthropic',
    ALLOW_PAID_AI: '1',
    ANTHROPIC_API_KEY: 'fake-key-for-isolation-check',
  },
});
const exited = once(child, 'exit');
const lines = createInterface({ input: child.stdout });
let browser;
let dataDir;

try {
  const ready = new Promise(resolve => {
    lines.on('line', line => {
      console.log(line);
      const match = /^\[callnote\] (http:\/\/127\.0\.0\.1:\d+) · commit \S+ · data (.+)$/.exec(line);
      if (match) resolve(match.slice(1));
    });
  });
  const timeout = AbortSignal.timeout(30_000);
  const [base, folder] = await Promise.race([
    ready,
    exited.then(([code]) => { throw new Error(`샘플 서버 종료 (${code})`); }),
    once(timeout, 'abort').then(() => { throw new Error('샘플 서버 기동 시간 초과'); }),
  ]);
  dataDir = folder;
  const health = await fetch(base + '/healthz');
  assert.equal(health.status, 200);
  assert.equal((await health.json()).ok, true);
  const meta = await (await fetch(base + '/api/meta')).json();
  assert.equal(meta.demo, true);
  assert.equal(meta.aiProvider, 'fixture');

  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => new URL(route.request().url()).origin === base
    ? route.continue() : route.abort());
  await page.goto(base + '/orders.html');
  await page.waitForURL(base + '/#/calls');
  await page.getByRole('heading', { name: '통화 · 주문' }).waitFor();
  await page.locator('[data-open-order]').first().waitFor();
  await page.locator('[data-route="home"]').click();
  await page.getByRole('heading', { name: '오늘의 홈' }).waitFor();
  await page.locator('.agent-pane').waitFor();
  const title = '가짜 샘플 작업 저장 확인';
  const form = page.locator('#homeAddTaskForm');
  await form.getByRole('textbox').fill(title);
  await form.getByRole('button', { name: '추가' }).click();
  const task = page.getByRole('checkbox').filter({ hasText: title });
  await task.waitFor();
  await page.reload();
  await task.waitFor();
  await page.locator('[data-route="orders"]').click();
  await page.locator('[data-orders-view="board"]').click();
  await page.locator('.board-card').first().waitFor();
  assert.deepEqual(errors, []);
} finally {
  if (child.connected) child.disconnect();
  await browser?.close();
  const [code] = await exited;
  lines.close();
  if (dataDir) {
    assert.equal(code, 0);
    await assert.rejects(stat(dataDir), { code: 'ENOENT' });
  }
}
console.log(`아차 샘플 실행·화면·종료 확인 (${process.platform})`);
