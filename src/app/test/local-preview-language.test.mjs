import assert from 'node:assert/strict';
import { test } from 'node:test';
import { correctLocalPreview } from '../lib/local-preview-language.mjs';
import { liveOrderMarks } from '../public/js/montage-live-language.js';
import { highlight } from '../public/js/ui.js';

test('preview only normalizes approved exact dictionary words and preserves order quantities',()=>{
  const result=correctLocalPreview('휀 다가 두 개, 제고를 확인하고, 재고관리. 전화 010-1234-5678.',[
    {term:'휀다',standard:'펜더',kind:'현장말'},
    {term:'제고',standard:'재고',kind:'오인식'},
    {term:'재고관리',standard:'변경',kind:'거래처'},
    {term:'두 개',standard:'세 개',kind:'오인식'},
    {term:'010',standard:'일공일',kind:'오인식'},
  ]);
  assert.equal(result.text,'펜더가 두 개, 재고를 확인하고, 재고관리. 전화 010-1234-5678.');
  assert.deepEqual(result.corrections,[{from:'휀 다',to:'펜더'},{from:'제고',to:'재고'}]);
});
test('recording view highlights the stated part, quantity and due date, never markup or contact',()=>{
  const s='브레이크 패드 두 개, 내일 오전까지 보내 주세요. <script> 010-1234-5678';
  const marks=liveOrderMarks(s);
  assert.deepEqual(marks,[{text:'브레이크 패드',kind:'part'},{text:'두 개',kind:'qty'},{text:'내일 오전까지',kind:'urgent'}]);
  const out=highlight(s,marks).toString();
  assert.match(out,/<mark class="hl hl-part">브레이크 패드<\/mark>/);
  assert.match(out,/&lt;script&gt;/);
  assert.doesNotMatch(out,/<mark[^>]*>010/);
});
