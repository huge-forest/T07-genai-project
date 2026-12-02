// Source tags are distinct from user corrections and text-only estimates.
export const SPEAKER_LABELS = Object.freeze({ staff: '우리 쪽', customer: '고객', unknown: '화자 미확인' });
const sourceRole = new Map([
  ['staff', 'staff'], ['agent', 'staff'], ['dealer', 'staff'], ['대리점', 'staff'], ['접수 담당자', 'staff'], ['우리 쪽', 'staff'],
  ['customer', 'customer'], ['shop', 'customer'], ['정비소', 'customer'], ['고객', 'customer'],
]);
const staffPhrases = /(?:무엇을\s*도와드릴까요|재고\s*(?:한번\s*)?(?:확인해\s*보겠습니다|확인해\s*드릴게요|확인하고\s*연락드릴게요)|(?:출고|발송|보내)해?\s*드리겠습니다|(?:차대번호|차량번호)\s*(?:좀\s*)?알려\s*주시겠어요)/;
const customerPhrases = /(?:정비소|카센터)(?:입니다|인데요)|재고\s*(?:좀\s*)?확인해\s*주(?:세요|시겠어요)|(?:주문|배송)\s*(?:좀\s*)?(?:부탁드립니다|부탁드려요|해\s*주세요)|(?:보내|발송해)\s*주(?:세요|실\s*수\s*있나요)/;
export function validSpeakerRole(value) {
  return typeof value === 'string' && Object.hasOwn(SPEAKER_LABELS, value);
}
export function speakerIdentity(segment) {
  const explicit = segment?.speakerRole;
  if (validSpeakerRole(explicit)) return { role: explicit, label: SPEAKER_LABELS[explicit], basis: 'confirmed' };
  const source = String(segment?.speaker ?? '').trim();
  const role = sourceRole.get(source.toLowerCase());
  if (role) return { role, label: SPEAKER_LABELS[role], basis: 'source' };
  const body = String(segment?.text ?? '');
  const staff = staffPhrases.test(body), customer = customerPhrases.test(body);
  // Never alternate speakers or infer a role for a generic acknowledgment.
  if (staff !== customer) {
    const role = staff ? 'staff' : 'customer';
    return { role, label: SPEAKER_LABELS[role], basis: 'estimate' };
  }
  return { role:'unknown', label:source || SPEAKER_LABELS.unknown, basis:source ? 'unmapped' : 'unknown' };
}
