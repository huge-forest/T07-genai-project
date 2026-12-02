import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

async function run() {
  const { values } = parseArgs({ options: { port: { type: 'string', default: '5600' } } });
  const port = Number(values.port);
  if (!/^\d{1,5}$/.test(values.port) || port > 65535) {
    throw new Error('--port에 0~65535 사이의 번호를 지정해 주세요. 0은 빈 포트를 자동으로 선택합니다.');
  }

  const dataDir = await mkdtemp(path.join(tmpdir(), 'acha-demo-'));
  try {
    const host = '127.0.0.1';
    // Windows의 Path 표기를 포함해 실행과 FFmpeg에 필요한 OS 설정만 전달한다.
    const osKeys = new Set(['PATH', 'PATHEXT', 'SYSTEMROOT', 'WINDIR', 'TMP', 'TEMP', 'TMPDIR']);
    const osEnv = Object.fromEntries(Object.entries(process.env)
      .filter(([key]) => osKeys.has(key.toUpperCase())));
    const child = spawn(process.execPath, [fileURLToPath(new URL('../server.mjs', import.meta.url))], {
      stdio: 'inherit',
      env: {
        ...osEnv,
        HOST: host,
        PORT: String(port),
        PUBLIC_BASE_URL: port ? `http://${host}:${port}` : '',
        DATA_DIR: dataDir,
        DEMO_MODE: '1',
        AUTH_MAIL_MODE: 'outbox',
        AI_PROVIDER: 'fixture',
        ALLOW_PAID_AI: '0',
        TRUST_PROXY: '0',
      },
    });
    let stopping = false;
    const stop = () => {
      if (stopping) return;
      stopping = true;
      child.kill();
    };
    const stopEvents = ['SIGINT', 'SIGTERM'];
    if (process.connected) stopEvents.push('disconnect');
    for (const event of stopEvents) process.on(event, stop);

    try {
      const code = await new Promise((resolve, reject) => {
        child.once('error', reject);
        child.once('close', resolve);
      });
      if (!stopping) process.exitCode = code ?? 1;
    } finally {
      for (const event of stopEvents) process.off(event, stop);
      if (process.connected) process.disconnect();
    }
  } finally {
    await rm(dataDir, { recursive: true, force: true, maxRetries: 5 });
  }
}

try {
  await run();
} catch (error) {
  console.error(`아차 샘플 실행 오류: ${error.message}`);
  process.exitCode = 1;
}
