import assert from 'node:assert/strict';
import test from 'node:test';
import {workspaceDestination} from '../public/js/montage-agent-nav.js';

test('explicit Korean navigation recognizes only the five local destinations', () => {
  for (const [prompt, route] of [
    ['아차, 통화 목록 보여줘', 'orders'], ['주문 목록 열어줘', 'orders'], ['홈으로 이동해 줘', 'home'],
    ['오늘 일정 열어줘', 'calendar'], ['차량 · 고객 띄워줘', 'vehicles'], ['용어집으로 가 줘', 'knowledge'],
  ]) assert.equal(workspaceDestination(prompt)?.route, route, prompt);
});

test('questions, external destinations, and data changes stay in the normal assistant flow', () => {
  for (const prompt of [
    '최근 주문 요약', '일정에 추가해줘', '주문카드 확정해줘', '문자 보내줘', '일정 열지 마',
    '차량 견적을 보여줘', '주문 목록 열어줘 그리고 삭제해줘', 'https://example.com 열어줘',
  ]) assert.equal(workspaceDestination(prompt), null, prompt);
});
