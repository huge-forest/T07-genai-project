// Only known order terms and their evidence. Do not infer or mutate quantity or deadlines.
const parts = /브레이크\s*(?:패드|디스크|액)|유리\s*(?:하단\s*)?몰딩|몰딩|오일\s*필터|에어\s*필터|라디에이터|와이퍼|쇼크업소버|배터리|미러|펜더|범퍼/gu;
const count = /(?<![\p{N}])(?:\d{1,3}|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)\s*(?:세트|박스|개|짝|통|장|대)(?=$|[^\p{L}\p{N}]|(?:이요|요|만|씩|를|가|로|이고|입니다)(?![가-힣]))/gu;
const date = /(?:오늘|내일|모레|이번\s*주\s*[월화수목금토일]요일)(?:\s*(?:오전|오후|아침|저녁))?(?:\s*까지)?|(?:오전|오후)\s*(?:\d{1,2}|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)\s*시(?:\s*반)?(?:\s*까지)?/gu;

export function liveOrderMarks(text) {
  const src=String(text??'');
  const result=Array.from(src.matchAll(parts),m=>({text:m[0],kind:'part'}));
  if(result.length || /주문|수량|부품|보내|필요|부탁|주세요/u.test(src))
    for(const m of src.matchAll(count))result.push({text:m[0],kind:'qty'});
  if(/까지|납기|배송|보내|도착|받을/u.test(src))
    for(const m of src.matchAll(date))result.push({text:m[0],kind:'urgent'});
  return result;
}
