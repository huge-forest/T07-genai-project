const checks = {
  customer: '어느 거래처 주문인가요?',
  contact: '어느 번호로 연락하면 되나요?',
  carModel: '어느 차종에 맞는 부품인가요?',
  modelYear: '차량 연식이 어떻게 되나요?',
  plate: '차량번호를 확인해 주세요.',
  due: '언제까지 필요한 주문인가요?',
  delivery: '어떻게 전달하면 되나요?',
  urgent: '긴급 처리해야 하나요?',
  quoteAmount: '안내한 견적을 확인해 주세요.',
};
export function orderFieldReviewPrompt(field) {
  return Object.hasOwn(checks,field) ? checks[field] : '이 주문 항목을 다시 확인해 주세요.';
}
export function orderReviewCopy(warning) {
  const reason = warning.reason || warning.message || '';
  if (/^통화 원문에서 이 값의 근거를 찾지 못해 비웠습니다|^부품명이 차종으로 들어가 차종을 비웠습니다/u.test(reason))
    return orderFieldReviewPrompt(warning.field);
  return reason || orderFieldReviewPrompt(warning.field);
}
