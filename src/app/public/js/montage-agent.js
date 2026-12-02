import { workspaceDestination } from './montage-agent-nav.js';

// 각 화면에서 시작한 대화, 초안, 후속 작업은 그 화면의 통화에 고정한다.
export function setupAgent({ api, meta, openCall, notify, navigate, refreshCounts }) {
  const get = id => document.getElementById(id);
  const stream = get('chatStream'), chips = get('agentQuickChips');
  const input = get('agentInput'), form = get('agentForm');
  const conversations = new Map();
  const writable = ['admin', 'reception'].includes(meta.access?.role);
  let current;
  let movement;

  const element = (tag, cls, text) => {
    const node = document.createElement(tag);
    node.className = cls;
    if (text) node.textContent = text;
    return node;
  };
  function button(text, action, cls = 'wds-chip') {
    const node = element('button', cls, text);
    node.type = 'button';
    node.onclick = action;
    return node;
  }
  async function messageDraft(callId, kind, title) {
    const draft = await api.get('/api/assistant/callback', { callId, kind });
    return {
      text: '주문카드에서 고객에게 안내할 내용을 정리했습니다. 받는 사람과 문안을 확인해 주세요.',
      card: { title: [draft.call.customer || draft.call.title, title].filter(Boolean).join(' · '), body: draft.text, sms: true },
      citations: [{ callId, title: '근거 주문카드 열기' }],
    };
  }
  function render() {
    const c = current;
    stream.replaceChildren();
    chips.replaceChildren();
    for (const m of c.messages) {
      const node = element('div', m.user ? 'msg-user' : 'msg-ai');
      const body = element('div', m.user ? '' : 'msg-ai-text', m.text);
      body.style.whiteSpace = 'pre-line';
      node.append(body);
      for (const source of m.citations || []) {
        const knowledge = source.kind === 'knowledge' && source.knowledgeId;
        if (!knowledge && !source.callId) continue;
        const hasTime = source.at != null && Number.isFinite(Number(source.at));
        const action = knowledge
          ? () => navigate('knowledge', { id: source.knowledgeId })
          : () => openCall(source.callId, hasTime || source.kind === 'segment' ? 'transcript' : 'card', hasTime ? Number(source.at) : undefined);
        const label = (source.title || (knowledge ? '공유 지식' : '통화')) + (source.quote ? ' · ' + source.quote : '');
        node.append(button(label, action, 'wds-btn wds-btn-text wds-btn-sm'));
      }
      if (m.card) {
        const card = element('div','ai-action-card');
        const foot = element('div','ai-action-foot');
        card.append(element('div','ai-action-head',m.card.title), element('div','ai-action-body',m.card.body), foot);
        const copy = button('복사', async () => {
          try { await navigator.clipboard.writeText(m.card.body); notify('복사했습니다.'); }
          catch { notify('문안을 선택해 복사해 주세요.'); }
        }, 'wds-btn wds-btn-outlined wds-btn-sm');
        foot.append(copy);
        if (m.card.sms) {
          const compose = element('a', 'wds-btn wds-btn-primary wds-btn-sm', '문자 앱에서 열기');
          compose.href = 'sms:?body=' + encodeURIComponent(m.card.body);
          foot.append(compose);
        }
        if (m.card.task && writable) {
          const save = button(m.card.saved ? '추가 완료' : '할일에 추가', async () => {
            if (m.card.saving || m.card.saved) return;
            m.card.saving = save.disabled = true;
            try {
              await api.post('/api/tasks', { callId: c.callId, title: m.card.body });
              m.card.saved = true;
              notify('홈 할일에 추가했습니다.');
              refreshCounts?.();
            } catch (error) { notify(error.message); }
            finally { m.card.saving = false; if (c === current) render(); }
          }, 'wds-btn wds-btn-primary wds-btn-sm');
          save.disabled = Boolean(m.card.saved || m.card.saving);
          foot.append(save);
        }
        node.append(card);
      }
      stream.append(node);
    }
    if (c.busy) stream.append(element('div','msg-ai-text','답변을 준비하고 있습니다…'));
    for (const prompt of c.prompts) {
      const chip = button(prompt, () => send(prompt));
      chip.disabled = c.busy;
      chips.append(chip);
    }
    form.querySelector('button').disabled = c.busy;
    stream.scrollTop = stream.scrollHeight;
  }
  async function showOpeningCard(c) {
    const opening = c.messages[0];
    try {
      const [context, queue] = await Promise.all([
        api.get('/api/assistant', c.callId ? {callId:c.callId} : {}),
        api.get('/api/tasks', c.callId ? {callId:c.callId} : {}),
      ]);
      const waiting = queue.tasks.filter(task => !task.done).length;
      opening.text = '완료 전 할일이 ' + waiting + '건 있습니다.';
      const selected = context.selected;
      if (selected) {
        if (c.callId && selected.id === c.callId) {
          c.callLabel = selected.title || selected.customer || c.label;
          if (c === current) get('agentContext').textContent = '@' + c.callLabel;
        }
        const draft = await api.get('/api/assistant/callback', {callId:selected.id});
        opening.card = { title:(selected.customer || selected.title || '고객') + ' 확인 문자 초안', body:draft.text, sms:true };
        opening.citations = [{ callId:selected.id, title:'근거 주문카드 열기' }];
      }
    } catch { /* 시작 안내를 유지하고 질문은 계속 받는다. */ }
    if (c === current) render();
  }
  async function quickAnswer(prompt) {
    const day = 86400000;
    const korea = new Date(Date.now() + 9 * 3600000);
    const date = offset => new Date(korea.getTime() + offset * day).toISOString().slice(0, 10);
    const list = (heading, rows, total = rows.length) => ({
      text: heading + ' ' + total + '건' + (total > 5 ? ' · 상위 5건 표시' : '') +
        rows.slice(0, 5).map(row => '\n• ' + row.title).join(''),
      citations: rows.slice(0, 5).filter(row => row.callId || row.knowledgeId),
    });
    if (prompt === '출고 안내 문자 작성') {
      const { calls } = await api.get('/api/calls', { status:'shipped', limit:1 });
      return calls.length ? messageDraft(calls[0].id, 'shipping', '출고 안내 문자 초안')
        : { text: '출고 완료된 주문이 아직 없습니다. 주문카드에서 출고를 완료하면 안내 문자를 준비할 수 있어요.' };
    }
    if (prompt === '오늘 긴급 할일 정리') {
      const [queue, history] = await Promise.all([api.get('/api/tasks'), api.get('/api/operations/orders')]);
      const urgent = new Set(history.orders.filter(order => order.urgent).map(order => order.id));
      return list('현재 긴급 주문에 연결된 미완료 할일', queue.tasks.filter(task => !task.done && urgent.has(task.callId)));
    }
    if (['최근 주문 요약', '미검토 통화 요약', '다시 연락할 거래처'].includes(prompt)) {
      const status = { '미검토 통화 요약':'draft', '다시 연락할 거래처':'callback' }[prompt];
      const { calls, total } = await api.get('/api/calls', { status, limit:5 });
      return list(prompt === '최근 주문 요약' ? '최근 통화 기록' : prompt === '미검토 통화 요약' ? '검토할 통화' : '재연락 대상 통화',
        calls.map(call => ({ callId:call.id, title:[call.card?.customer || call.customer, call.title].filter(Boolean).join(' · ') || '통화' })), total);
    }
    if (['내일 부품도착 정리', '이번 주 입고 요약'].includes(prompt)) {
      const tomorrow = prompt.startsWith('내일');
      const from = date(tomorrow ? 1 : -korea.getUTCDay());
      const to = tomorrow ? from : date(6 - korea.getUTCDay());
      const { events } = await api.get('/api/calendar', { from, to });
      return list((tomorrow ? from : from + ' ~ ' + to) + ' 부품 납기 일정',
        events.filter(event => event.type === 'parts').map(event => ({ callId:event.orderId, title:event.date + ' · ' + event.title })));
    }
    if (['최근 차량 이력 요약', '단골 고객 찾기'].includes(prompt)) {
      const { orders } = await api.get('/api/operations/orders');
      if (prompt.startsWith('최근')) return list('차량 정보가 있는 최근 통화',
        orders.filter(order => order.carModel || order.plate).map(order => ({
          callId:order.id, title:[order.plate, order.carModel, order.itemTitle].filter(Boolean).join(' · '),
        })));
      const customers = new Map();
      for (const order of orders) {
        if (!order.customerName) continue;
        const customer = customers.get(order.customerName) || { callId:order.id, name:order.customerName, count:0 };
        customer.count++;
        customers.set(customer.name, customer);
      }
      return list('통화 2건 이상인 거래처', [...customers.values()].filter(customer => customer.count >= 2)
        .sort((a,b) => b.count-a.count).map(customer => ({ callId:customer.callId, title:customer.name + ' · 통화 ' + customer.count + '건' })));
    }
    if (['최근 승인 용어 보기', '승인된 오인식 정리'].includes(prompt)) {
      const { items } = await api.get('/api/knowledge');
      const errorsOnly = prompt === '승인된 오인식 정리';
      return list(errorsOnly ? '승인된 오인식 교정' : '최근 수정된 승인 용어',
        items.filter(item => item.status === 'approved' && (errorsOnly ? item.kind === '오인식' : item.kind !== '거래처'))
          .sort((a,b) => b.updatedAt.localeCompare(a.updatedAt))
          .map(item => ({ kind:'knowledge', knowledgeId:item.id, title:[item.term, item.standard].filter(Boolean).join(' → ') })));
    }
    return null;
  }
  async function send(prompt) {
    const c = current;
    if (!c || c.busy || !prompt) return;
    const destination = workspaceDestination(prompt);
    if (destination) {
      const response = { text: destination.label + ' 화면을 열었어요.' };
      const question = { user:true, text:prompt };
      if (destination.route === c.route && !c.callId && !c.view) {
        c.messages.push(question, response);
        render();
      } else {
        movement = { route:destination.route, messages:[question,response] };
        navigate(destination.route);
      }
      return;
    }
    c.messages.push({ user: true, text: prompt });
    c.busy = true;
    render();
    try {
      const quick = !c.callId && c.prompts.includes(prompt) && await quickAnswer(prompt);
      if (quick) {
        c.messages.push(quick);
      } else if (c.callId && ['견적 문자 초안', '확인 문자 초안', '출고 안내 문자 작성'].includes(prompt)) {
        const kind = { '견적 문자 초안':'quote', '확인 문자 초안':'callback', '출고 안내 문자 작성':'shipping' }[prompt];
        c.messages.push(await messageDraft(c.callId, kind, prompt));
      } else if (c.callId && prompt === '발주 할일 추가') {
        c.messages.push({ text:'추가할 할일을 확인해 주세요.', card:{ title:'할일 추가 제안', body:(c.callLabel || c.label) + ' 발주 여부 확인', task:true } });
      } else {
        const result = await api.post('/api/assistant', { message:prompt, callId:c.callId, threadId:c.threadId });
        c.threadId = result.thread.id;
        c.messages.push({ text:result.answer, citations:result.citations });
      }
    } catch (error) {
      c.messages.push({ text:error.message });
      if (c === current && !input.value) input.value = prompt;
    } finally {
      c.busy = false;
      if (c === current) render();
    }
  }
  form.onsubmit = event => {
    event.preventDefault();
    if (!current || current.busy) return;
    const prompt = input.value.trim();
    if (prompt) { input.value = ''; void send(prompt); }
  };
  input.maxLength = 300;
  input.onkeydown = event => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
      event.preventDefault();
      form.requestSubmit();
    }
  };
  const names = { home:'오늘의 홈 · 할일', orders:'통화 · 주문 전체', calendar:'일정', vehicles:'차량 · 고객 DB', knowledge:'공유 지식' };
  const prompts = {
    home:['오늘 긴급 할일 정리','미검토 통화 요약','출고 안내 문자 작성'],
    orders:['최근 주문 요약','미검토 통화 요약'],
    calendar:['내일 부품도착 정리','이번 주 입고 요약'],
    vehicles:['최근 차량 이력 요약','단골 고객 찾기'],
    knowledge:['최근 승인 용어 보기','승인된 오인식 정리'],
  };
  return ({ route, callId = null, view = null, label }) => {
    const key = JSON.stringify([route,callId]);
    const name = (label || names[route] || '작업공간').replace(/^@/,'');
    const old = current;
    const fresh = !conversations.has(key);
    if (fresh) conversations.set(key, {
      route, callId, label:name, prompts:callId ? ['견적 문자 초안', ...(writable ? ['발주 할일 추가'] : []), '통화 3줄 요약'] : (prompts[route] || prompts.home),
      messages:[{text:callId ? name + ' 통화에서 어떤 내용을 확인할까요?' : '어떤 일을 도와드릴까요? 통화와 승인된 공유 지식에서 근거를 찾아드립니다.'}],
      busy:false, threadId:null, draft:'',
    });
    current = conversations.get(key);
    current.label = name;
    current.view = view;
    if (movement) {
      if (movement.route === route && !callId && !view) current.messages.push(...movement.messages);
      movement = undefined;
    }
    if (old !== current) {
      if (old) old.draft = input.value;
      input.value = current.draft;
    }
    if (fresh && (callId || route === 'home')) void showOpeningCard(current);
    get('agentContext').textContent = '@' + (current.callLabel || name);
    render();
  };
}
