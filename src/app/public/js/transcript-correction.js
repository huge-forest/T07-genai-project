// 문장 전체나 연락처를 용어집에 넣지 않고, 한 낱말을 바꾼 교정만 제안한다.
export function changedTerm(original, replacement) {
  const words = text => text.trim().split(/\s+/u);
  const before = words(original);
  const after = words(replacement);
  if (before.length !== after.length) return null;
  const differences = before.flatMap((word, i) => word === after[i] ? [] : [i]);
  if (differences.length !== 1) return null;
  const index = differences[0];
  const strip = word => word.replace(/^[\p{P}]+|[\p{P}]+$/gu, '');
  const term = strip(before[index]);
  const standard = strip(after[index]);
  const word = /^[\p{L}\p{M}]{1,40}$/u;
  if (!word.test(term) || !word.test(standard) || term === standard) return null;
  return { term, standard };
}
