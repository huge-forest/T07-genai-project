import assert from 'node:assert/strict';
import {test} from 'node:test';
import {orderTranscriptMarks} from '../public/js/montage-order-highlights.js';
import {highlight} from '../public/js/ui.js';

test('제품과 수량의 실제 전사 근거만 형광 표시하고 연락처는 표시하지 않는다',()=>{
  const text='앞범퍼 두 개 부탁드려요. 가상정비소입니다.';
  const card={items:[{part:'앞범퍼'}],customer:'가상정비소',highlights:[{text:'가상정비소',kind:'customer'},{text:'사이드미러',kind:'part'}]};
  const result=highlight(text,orderTranscriptMarks(text,card)).s;
  assert.match(result, /<mark class="hl hl-part">앞범퍼<\/mark>/);
  assert.match(result, /<mark class="hl hl-qty">두 개<\/mark>/);
  assert.doesNotMatch(result, />가상정비소<\/mark>|사이드미러/);
});
test('납기 표현은 납기 확인 문장에서만 표시한다',()=>{
  assert.deepEqual(orderTranscriptMarks('내일 오전까지 보내 주세요.',{due:'내일 오전'}),[{text:'내일 오전',kind:'urgent'}]);
  assert.deepEqual(orderTranscriptMarks('오늘은 안 바빠요.',{due:'오늘'}),[]);
  assert.ok(orderTranscriptMarks('디스크 두 장이요',{items:[{part:'디스크'}]}).some(m=>m.text==='두 장'));
  assert.ok(!orderTranscriptMarks('장난 두 개념', {items:[{part:'장난'}]}).some(m=>m.kind==='qty'));
  assert.deepEqual(orderTranscriptMarks('두 개 준비됐어요.',null),[]);
});
