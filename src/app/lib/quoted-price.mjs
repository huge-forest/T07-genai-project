// 모델이 고른 금액을 원문에서 대조한 후, 원 단위 정수로 변환한다.
// 복수 가격을 더하거나 가격 범위로부터 임의의 견적을 만들지 않는다.
export function quotedPrice(transcript, literal) {
  if (typeof literal !== 'string' || !literal.trim() || literal.length > 48) return null;
  const phrase = literal.trim();
  const digits = '영일이삼사오육칠팔구';
  const units = { 십: 10, 백: 100, 천: 1000, 만: 10000, 억: 100000000 };
  const index = transcript.indexOf(phrase);
  if (index < 0 || /[\p{L}\d,.-]/u.test(transcript[index - 1] || '')) return null;
  if (!/^[0-9,영공일이삼사오육칠팔구십백천만억\s]+원$/u.test(phrase)) return null;
  const parts = phrase.slice(0, -1).replaceAll(' ', '').match(/[\d,]+|./gu) || [];
  let sum = 0, section = 0, number = null, lastSmall = Infinity, lastLarge = Infinity;
  for (const token of parts) {
    const unit = units[token];
    if (unit == null) {
      if (number !== null) return null;
      if (token === '공') number = 0;
      else if (digits.includes(token)) number = digits.indexOf(token);
      else if (/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(token)) number = Number(token.replaceAll(',', ''));
      else return null;
    } else if (unit < 10000) {
      if (unit >= lastSmall) return null;
      section += (number ?? 1) * unit;
      lastSmall = unit;
      number = null;
    } else {
      if (unit >= lastLarge) return null;
      sum += (section + (number ?? (section ? 0 : 1))) * unit;
      lastLarge = unit;
      lastSmall = Infinity;
      number = null;
      section = 0;
    }
  }
  const amount = sum + section + (number ?? 0);
  return parts.length && Number.isSafeInteger(amount) ? amount : null;
}
