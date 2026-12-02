/** Correct only exact approved dictionary terms. One pass; no guessing or chaining. */
export function correctLocalPreview(text, glossary=[]) {
  const src=String(text??'').slice(0,1000);
  const rules=new Map();
  for(const {term,standard,kind} of glossary){
    if(kind!=='오인식'&&kind!=='현장말')continue;
    // No numbers, contact info, punctuation or entire utterances.
    if(!/^[\p{L}][\p{L}\p{M} ]{1,27}$/u.test(term)||!/^[\p{L}][\p{L}\p{M} ]{1,34}$/u.test(standard)||term===standard)continue;
    const orderValue=/^(?:(?:한|두|세|네|다섯|여섯|일곱|여덟|아홉|열|스무|하나|둘|셋|넷)\s*(?:개|장|세트|박스|대|통|짝|시|건)|(?:오늘|내일|모레|이번\s*주|오전|오후|[월화수목금토일]요일)(?:$|[가-힣 ]))/u;
    if(orderValue.test(term)||orderValue.test(standard))continue;
    const key=term.replace(/ /g,'');
    if(!rules.has(key))rules.set(key,standard);
  }
  if(!rules.size)return {text:src,corrections:[]};
  const terms=[...rules.keys()].sort((a,b)=>b.length-a.length).slice(0,400);
  const alternatives=terms.map(term=>[...term].join(' ?'));
  const pattern=new RegExp('(?<![\\p{L}\\p{N}])(?:'+alternatives.join('|')+')(?=$|[^\\p{L}\\p{N}]|(?:을|를|은|는|이|가|도|요|만|까지)(?![\\p{L}\\p{N}]))','gu');
  const corrections=[];
  const result=src.replace(pattern,term=>{
    const to=rules.get(term.replace(/ /g,''));
    if(to===term)return term;
    if(corrections.length<6 && !corrections.some(c=>c.from===term))corrections.push({from:term,to});
    return to;
  });
  return {text:result.slice(0,1000),corrections};
}
