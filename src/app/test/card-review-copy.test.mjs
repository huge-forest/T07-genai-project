import assert from 'node:assert/strict';
import { test } from 'node:test';
import { orderReviewCopy, orderFieldReviewPrompt } from '../public/js/card-review-copy.js';
test('old technical review detail turns into one actionable question without exposing the discarded value', () => {
  assert.equal(orderReviewCopy({field:'customer',value:'unverified',reason:'통화 원문에서 이 값의 근거를 찾지 못해 비웠습니다 — 확인해 주세요'}),'어느 거래처 주문인가요?');
  assert.equal(orderReviewCopy({field:'carModel',reason:'부품명이 차종으로 들어가 차종을 비웠습니다 — 차량 정보를 확인해 주세요'}),orderFieldReviewPrompt('carModel'));
  assert.equal(orderReviewCopy({field:'qty',reason:'수량이 두 번 다르게 나옵니다.'}),'수량이 두 번 다르게 나옵니다.');
});
