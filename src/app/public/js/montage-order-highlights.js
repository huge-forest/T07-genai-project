import { buildMarks } from './pages/call-util.js';

const orderKinds = new Set(['part','qty','car','urgent']);
const quantity = /(?<![\p{L}\p{N}])(?:\d{1,3}|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)\s*(?:세트|박스|개|짝|통|장|대)(?=$|[^\p{L}\p{N}]|(?:이요|요|입니다|이고|이랑|하고|만|씩|가|를)(?![가-힣]))/gu;
const dueWindow = /(?:오늘|내일|모레)(?:\s*(?:오전|오후|아침|저녁|까지))?|(?:오전|오후)\s*(?:\d{1,2}|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)\s*시(?:\s*반)?/gu;

export function orderTranscriptMarks(text, card) {
  if (!card) return [];
  const src = String(text ?? '');
  const hits = buildMarks(card).filter(m=>
    orderKinds.has(m.kind) && m.text.length >= 2 && m.text.length <= 24 &&
    ((m.kind!=='part' && m.kind!=='qty') || ![...m.text.matchAll(quantity)].some(q=>q[0]!==m.text)),
  );
  const actual = hits.filter(m=>src.toLowerCase().includes(m.text.toLowerCase()));
  if (actual.some(m=>m.kind==='part'||m.kind==='qty') || /(?:주문|수량|부품)/.test(src)) {
    for (const hit of src.matchAll(quantity)) actual.push({text:hit[0],kind:'qty'});
  }
  if (card.due && /(?:까지|납기|배송|보내|도착|찾으러|받을)/.test(src)) {
    for (const hit of src.matchAll(dueWindow)) actual.push({text:hit[0],kind:'urgent'});
  }
  return actual;
}
