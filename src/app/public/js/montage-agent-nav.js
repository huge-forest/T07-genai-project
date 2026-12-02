// Only explicit requests to open a known screen may move the workspace.
const destinations = [
  ['home', '홈', '홈(?: 화면)?|오늘의 홈|(?:오늘의 )?할\\s*일(?: 목록)?'],
  ['orders', '통화 · 주문', '통화\\s*[·ㆍ/와]\\s*주문|통화(?: 목록| 기록)?|주문(?: 목록| 화면)?'],
  ['calendar', '일정', '(?:오늘 |이번 주 )?일정(?: 화면| 목록)?|캘린더'],
  ['vehicles', '차량 · 고객', '차량\\s*[·ㆍ/과]\\s*고객(?: DB)?|차량(?: 목록| DB)?|고객(?: 목록| DB)?|거래처(?: 목록| 화면)?'],
  ['knowledge', '공유 지식', '공유\\s*지식(?: 화면)?|용어집'],
].map(([route, label, nouns]) => ({
  route, label,
  pattern: new RegExp('^(?:아차[,.]?\\s*|지금\\s*|그럼\\s*)?(?:' + nouns + ')(?:\\s*(?:으로|로|을|를))?\\s*(?:이동(?:해|해줘|해 줘|해 주세요)?|가(?:줘| 줘| 주세요|자)?|넘어가(?:줘| 줘| 주세요)?|열어(?:줘| 줘| 주세요|주세요)?|띄워(?:줘| 줘| 주세요|주세요)?|보여(?:줘| 줘| 주세요|주세요)?|바꿔(?:줘| 줘| 주세요|주세요)?)\\s*[.!?]*$', 'iu'),
}));

export function workspaceDestination(prompt) {
  const text = String(prompt).normalize('NFKC').trim().replace(/\s+/g, ' ');
  const match = destinations.find(item => item.pattern.test(text));
  return match ? { route: match.route, label: match.label } : null;
}
