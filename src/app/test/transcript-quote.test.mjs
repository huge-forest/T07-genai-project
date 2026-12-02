// 가짜 데이터로 녹취 교정과 견적 금액 저장을 검증한다.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'fake-card-edits-'));
process.env.DEMO_MODE = '1';
const { db, withWorkspace } = await import('../lib/db.mjs');
const { demoAccess } = await import('../lib/auth.mjs');
const { correctTranscript } = await import('../routes/calls.mjs');
const cards = await import('../lib/cards.mjs');
const { cardView, getCardRow } = await import('../lib/repo.mjs');
const now = new Date().toISOString();
after(() => fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true }));

function insertCall(id, transcript = '', segments = []) {
  db().prepare(`INSERT INTO calls(id,created_at,recorded_at,source,status,transcript,segments,is_fake)
    VALUES(?,?,?,'seed','ready',?,?,1)`).run(id, now, now, transcript, JSON.stringify(segments));
}

test('받아쓰기 교정은 선택한 문장만 바꾸고 원문 위치·카드·수정 이력을 보존한다', async () => {
  const id = 'fake_correction';
  const segments = [{ start: 0, end: 2, text: '가짜 부품' }, { start: 3, end: 5, text: '가짜 부품', speaker: 'A' }];
  insertCall(id, '시작 가짜 부품 / 가짜 부품 끝', segments);
  db().prepare("INSERT INTO cards(call_id,status,created_at,updated_at) VALUES(?,'confirmed',?,?)").run(id, now, now);
  const body = { index: 1, expectedText: '가짜 부품', text: '가짜 도어' };
  assert.deepEqual(correctTranscript(id, body), { index: 1, segment: { ...segments[1], text: body.text } });
  assert.throws(() => correctTranscript(id, body), e => e.status === 409);
  assert.throws(() => withWorkspace({ ...demoAccess(), role: 'viewer' }, () => correctTranscript(id, body)), e => e.status === 403);
  const call = db().prepare('SELECT * FROM calls WHERE id=?').get(id);
  assert.equal(call.transcript, '시작 가짜 부품 / 가짜 도어 끝');
  assert.deepEqual(JSON.parse(call.segments)[0], segments[0]);
  assert.equal(db().prepare('SELECT status FROM cards WHERE call_id=?').get(id).status, 'confirmed');
  const audits = db().prepare("SELECT before_json FROM audit_log WHERE entity_id=? AND action='correct_transcript'").all(id);
  assert.deepEqual(audits.map(row => JSON.parse(row.before_json)), [{ index: 1, text: body.expectedText }]);
});

test('사람이 입력한 견적의 금액·리비전·빈 값 보존', () => {
  const id = 'fake_quote_amount';
  insertCall(id);
  db().prepare('INSERT INTO cards(call_id,created_at,updated_at) VALUES(?,?,?)').run(id, now, now);
  assert.equal(cardView(getCardRow(id)).quoteAmount, null);
  const edited = cards.updateCardFields(id, { quoteAmount: 135000, expectedRevision: 0 });
  assert.equal(edited.quoteAmount, 135000);
  assert.equal(edited.revision, 1);
  assert.throws(() => cards.updateCardFields(id, { quoteAmount: 1, expectedRevision: 0 }), e => e.code === 'card_conflict');
  for (const quoteAmount of [-1, 3.2, '1000', false]) {
    assert.throws(() => cards.updateCardFields(id, { quoteAmount }), e => e.code === 'bad_quote_amount');
  }
  assert.equal(cards.updateCardFields(id, { note: '가짜 메모' }).quoteAmount, 135000);
  assert.equal(cards.updateCardFields(id, { quoteAmount: 0 }).quoteAmount, 0);
  assert.equal(cards.updateCardFields(id, { quoteAmount: null }).quoteAmount, null);
});
