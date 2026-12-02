import { api, getMeta } from './api.js';
import { html, render } from './ui.js';
import { setupIntake } from './montage-intake.js';
import { setupAgent } from './montage-agent.js';
import { initOperations } from './montage-operations.js';
import { createOrders } from './montage-orders.js';

const $ = (id) => document.getElementById(id);
const canvas = $('centerCanvas');
const routePaths = {
  home: '/',
  orders: '/calls',
  calendar: '/calendar',
  vehicles: '/vehicles',
  knowledge: '/knowledge',
};
let operations,
  orders,
  intake,
  agent,
  noticeTimer,
  timer,
  renderSeq = 0;
function route() {
  const [path, query] = location.hash.slice(1).split('?');
  const params = new URLSearchParams(query);
  if (!path || path === '/' || path === '/today') return { name: 'home', params };
  if (path === '/live' || path === '/upload')
    return { name: 'home', intake: path === '/live' ? 'recordBtn' : 'openUploadBtn', params };
  if (path === '/assistant' || path === '/ask')
    return { name: params.has('call') ? 'orders' : 'home', callId: params.get('call'), ask: true, params };
  if (path === '/glossary') return { name: 'knowledge', params };
  if (path === '/customers') return { name: 'vehicles', params };
  if (path === '/calls' && params.get('recording') === '1') return { name: 'orders', recording: true, params };
  if (path === '/board') return { name: 'orders', view: 'board', params };
  if (path.startsWith('/calls/')) {
    try {
      return { name: 'orders', callId: decodeURIComponent(path.slice(7)), params };
    } catch {
      return { name: 'orders', params };
    }
  }
  for (const [name, value] of Object.entries(routePaths)) if (value === path) return { name, params };
  return null;
}
function navigate(name, values = {}) {
  const query = new URLSearchParams(values);
  location.hash = (routePaths[name] || '/') + (query.size ? '?' + query : '');
}
function openCall(id, tab = 'card', seconds) {
  const p = new URLSearchParams();
  if (tab !== 'card') p.set('tab', tab);
  if (seconds != null && Number.isFinite(Number(seconds))) p.set('t', seconds);
  const hash = '#/calls/' + encodeURIComponent(id) + (p.size ? '?' + p : '');
  if (hash === location.hash) void draw();
  else location.hash = hash;
}
export function notify(message, undo) {
  clearTimeout(noticeTimer);
  $('snackbarText').textContent = message;
  const action = $('snackbarUndo');
  action.style.display = typeof undo === 'function' ? '' : 'none';
  action.onclick = () => {
    $('snackbar').classList.remove('show');
    Promise.resolve(undo()).catch((e) => notify(e.message));
  };
  $('snackbar').classList.add('show');
  noticeTimer = setTimeout(() => $('snackbar').classList.remove('show'), 5000);
}
async function refreshCounts() {
  const [counts, pending] = await Promise.allSettled([
    operations?.counts(),
    api.get('/api/calls', { status: 'draft', limit: 1 }),
  ]);
  if (counts.status === 'fulfilled' && counts.value) {
    $('lnbTaskCount').textContent = counts.value.tasks ?? '–';
    $('lnbGlossaryCount').textContent = counts.value.glossary ?? '–';
  }
  if (pending.status === 'fulfilled') $('lnbPendingOrders').textContent = pending.value.total;
}
function showError(root, error) {
  render(
    root,
    html`<section class="wds-card workspace-empty">
      <p>${error.message}</p>
      <button type="button" class="wds-btn wds-btn-outlined wds-btn-sm">다시 시도</button>
    </section>`,
  );
  root.querySelector('button').onclick = () => location.reload();
}
function closePanels() {
  document.body.classList.remove('nav-open', 'agent-open');
  $('mobileNav').setAttribute('aria-expanded', 'false');
  $('mobileAgent').setAttribute('aria-expanded', 'false');
}
async function draw() {
  const next = route();
  if (!next) {
    location.replace('/workspace-tools.html' + location.search + location.hash);
    return;
  }
  const seq = ++renderSeq;
  closePanels();
  document.querySelectorAll('.lnb-item').forEach((b) => {
    b.classList.toggle('active', b.dataset.route === next.name);
    if (b.dataset.route === next.name) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  orders.leave(next.callId);
  const page = document.createElement('div');
  canvas.replaceChildren(page);
  $('view').focus({ preventScroll: true });
  page.textContent = '불러오는 중…';
  const label = {
    home: '오늘의 홈 · 할일',
    orders: '통화 · 주문',
    calendar: '일정',
    vehicles: '차량 · 고객',
    knowledge: '공유 지식',
  }[next.name];
  agent({ route: next.name, callId: next.callId || null, view: next.view, label });
  try {
    if (next.recording && intake?.mount) intake.mount(page);
    else if (next.name === 'orders') await orders.render(next, page);
    else await operations.render(next.name, page, next.params);
    if (seq !== renderSeq) return;
    $('view').scrollTop = 0;
    if (next.intake) $(next.intake).click();
    if (next.ask) {
      if (window.matchMedia('(max-width:920px)').matches) $('mobileAgent').click();
      if (next.params.has('q'))
        $('agentInput').value = next.params.get('q').slice(0, $('agentInput').maxLength);
      $('agentInput').focus();
    }
  } catch (error) {
    if (seq === renderSeq) showError(page, error);
  }
}
function workerStatus(meta) {
  const pill = document.querySelector('.server-pill');
  pill.lastElementChild.textContent = meta.worker?.online ? '연결됨' : '연결 대기';
  pill.querySelector('.server-dot').style.background = meta.worker?.online ? '' : 'var(--label-assistive)';
}
async function start() {
  if (!route()) {
    location.replace('/workspace-tools.html' + location.search + location.hash);
    return;
  }
  const meta = await getMeta(true);
  if (!Object.hasOwn(meta, 'access')) throw new Error('작업공간에 연결할 수 없습니다.');
  if (!meta.access) {
    const account = await api.get('/api/auth/me');
    const target = account.user
      ? '/workspaces'
      : '/login?next=' + encodeURIComponent(location.hash.slice(1) || '/');
    location.replace('/workspace-tools.html#' + target);
    return;
  }
  const workspaceLabel = document.querySelector('.lnb-section-label');
  workspaceLabel.textContent = meta.access.workspace?.name || '워크스페이스';
  const ctx = { api, meta, openCall, notify, navigate, refreshCounts };
  operations = await initOperations(ctx);
  orders = createOrders({ ...ctx, operations });
  agent = setupAgent(ctx);
  intake = setupIntake(ctx);
  workerStatus(meta);
  timer = setInterval(async () => {
    if (!document.hidden) {
      const latest = await getMeta(true);
      if (!latest.worker) return;
      meta.worker = latest.worker;
      workerStatus(meta);
    }
  }, 30000);
  window.addEventListener('pagehide', () => clearInterval(timer), { once: true });
  document.querySelector('.workspace-skip').onclick = (e) => {
    e.preventDefault();
    $('view').focus();
  };
  if (meta.demo) {
    const notice = document.createElement('small');
    notice.className = 'typo-caption-1';
    notice.textContent = '가짜 통화 체험 공간';
    document.querySelector('.lnb-footer').prepend(notice);
  }
  $('brandHome').onclick = () => navigate('home');
  $('brandHome').setAttribute('role', 'button');
  $('brandHome').tabIndex = 0;
  $('brandHome').onkeydown = (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      navigate('home');
    }
  };
  for (const [id, klass] of [
    ['mobileNav', 'nav-open'],
    ['mobileAgent', 'agent-open'],
  ]) {
    $(id).onclick = () => {
      const open = !document.body.classList.contains(klass);
      closePanels();
      document.body.classList.toggle(klass, open);
      $(id).setAttribute('aria-expanded', String(open));
    };
  }
  document.querySelectorAll('[data-route]').forEach(
    (b) =>
      (b.onclick = () => {
        closePanels();
        navigate(b.dataset.route);
      }),
  );
  document
    .querySelectorAll('[data-close-modal]')
    .forEach((b) => b.addEventListener('click', () => $(b.dataset.closeModal).classList.remove('open')));
  document.querySelectorAll('.modal-backdrop').forEach((b) =>
    b.addEventListener('click', (e) => {
      if (e.target === b) b.classList.remove('open');
    }),
  );
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      document.querySelectorAll('.modal-backdrop.open').forEach((b) => b.classList.remove('open'));
      closePanels();
    }
  });
  window.addEventListener('hashchange', draw);
  for (const event of ['ahmatda:session-expired', 'ahmatda:workspace-changed', 'ahmatda:explicit-logout'])
    window.addEventListener(event, () => location.reload(), { once: true });
  await draw();
  void refreshCounts();
}
start().catch((e) => showError(canvas, e));
