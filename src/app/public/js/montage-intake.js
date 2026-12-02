import { speakerIdentity } from './transcript-speakers.js';
import { highlight, html, render } from './ui.js';
import { liveOrderMarks } from './montage-live-language.js';
import { koreanLocalSpeechStatus, installKoreanLocalSpeech, startLocalSpeechPreview } from './local-speech-preview.js';
import { startLocalWhisperPreview } from './local-whisper-preview.js';

// 녹음과 파일 업로드를 같은 작업공간의 받아쓰기 대기열로 보낸다.
export function setupIntake({ api, meta, openCall, notify, refreshCounts, navigate }) {
  const find = id => document.getElementById(id);
  const modal = find('uploadModal');
  const title = modal.querySelector('.dialog-head span');
  const drop = modal.querySelector('.dropzone');
  const input = find('audioFileInput');
  const record = find('recordBtn');
  const recordLabel = find('recordBtnLabel');
  const upload = find('openUploadBtn');
  if (!['admin', 'reception'].includes(meta.access?.role)) {
    for (const action of [record, upload]) {
      action.disabled = true;
      action.title = '관리자와 접수 담당자가 통화 녹음을 등록할 수 있습니다.';
    }
    return;
  }
  const demo = meta.demo === true;
  const maxBytes = (meta.limits?.maxUploadMB || 10) * 1024 * 1024;
  const maxSeconds = meta.limits?.maxAudioSec || 600;
  const box = document.createElement('div');
  box.style.cssText = 'display:grid;gap:12px;margin-top:12px';
  box.innerHTML = `<label class="typo-label-2"><input type="checkbox"> ${demo
    ? '실제 고객 정보가 없는 연습용 녹음임을 확인했습니다.'
    : '녹음에 참여한 사람에게 알리고 녹음 및 처리에 필요한 동의를 받았습니다.'}</label>
    <div role="status" aria-live="polite" class="typo-caption-1"></div>
    <button type="button" class="wds-btn wds-btn-primary wds-btn-full"></button>`;
  modal.querySelector('.dialog-body').append(box);
  const consent = box.querySelector('input');
  const status = box.querySelector('[role=status]');
  const submit = box.querySelector('button');
  let mode = 'upload', file = null, recordedAt = null, recorder = null, busy = false;
  let timer, liveClock, captureToken = 0, stopPreview, configuration = 0;
  const setup = document.createElement('div');
  setup.className = 'speech-pack-setup';
  setup.hidden = true;
  setup.innerHTML = '<p class="typo-caption-1" data-speech-setup>녹음과 별도로, 기기에서 실시간 전사를 표시할 수 있어요.</p><button type="button" class="wds-btn wds-btn-outlined wds-btn-sm">한국어 전사 준비</button>';
  box.before(setup);
  const installButton = setup.querySelector('button');
  const setupText = setup.querySelector('p');
  const preview = document.createElement('section');
  preview.className = 'wds-card recording-transcript-preview';
  preview.hidden = true;
  preview.setAttribute('aria-label','녹음 중 실시간 전사');
  preview.innerHTML = `<header class="recording-transcript-head">
    <div><span class="recording-live-kicker"><span class="rec-dot" aria-hidden="true"></span> <span data-live-mode>녹음 중</span> <time data-live-clock>00:00</time></span><h2>실시간 전사</h2></div>
    <button type="button" class="wds-btn wds-btn-outlined wds-btn-sm">녹음 종료</button>
  </header><div class="recording-transcript-text" tabindex="0" aria-label="받아쓴 내용">
    <p data-live-empty>말하면 여기에 받아쓰기 시작해요.</p>
    <div data-live-final></div><span data-live-interim></span>
  </div>
  <div class="recording-language">
    <div class="recording-legend" aria-label="주문 요소 표시"><mark class="hl hl-part">품목</mark><mark class="hl hl-qty">수량</mark><mark class="hl hl-urgent">납기</mark></div>
    <div class="recording-correction" data-live-correction hidden></div>
  </div><p role="status" data-live-state>한국어 전사를 준비하는 중…</p>`;
  const captureTitle = preview.querySelector('[data-live-mode]');
  const correction = preview.querySelector('[data-live-correction]');
  const stopButton = preview.querySelector('button');
  let activeSession = false;
  const previewState = preview.querySelector('[data-live-state]');
  const clock = preview.querySelector('[data-live-clock]');
  const placeholder = preview.querySelector('[data-live-empty]');
  let displayedFinal = '';
  const finalText = preview.querySelector('[data-live-final]');
  const interimText = preview.querySelector('[data-live-interim]');
  const stateLabels = {
    listening:'이 기기에서 받아쓰는 중 · 녹음 후 최종 전사가 정리돼요.',
    behind:'실시간 전사가 잠시 밀리고 있어요. 녹음은 계속됩니다.',
    unavailable:'이 브라우저에서는 기기 내 실시간 전사를 사용할 수 없어요. 녹음은 계속되고, 끝난 뒤 받아씁니다.',
    downloadable:'한국어 전사 준비가 필요해요. 녹음은 계속되고, 끝난 뒤 받아씁니다.',
    downloading:'한국어 전사를 준비하고 있어요. 녹음은 계속됩니다.',
    'no-speech':'아직 음성을 인식하지 못했어요. 녹음은 계속됩니다.',
    ended:'실시간 전사가 끝났어요. 녹음은 계속됩니다.',
  };
  stopButton.onclick = () => { if (recorder?.state==='recording') recorder.stop(); };
  let whisperEnabled = false;
  async function speechSetup() {
    const serial = ++configuration;
    setup.hidden = true;
    const local = await api.get('/api/live/local-preview').catch(()=>({enabled:false}));
    const state = local.enabled ? 'available' : await koreanLocalSpeechStatus();
    if (serial === configuration) whisperEnabled = Boolean(local.enabled);
    if (serial!==configuration || mode!=='record' || !modal.classList.contains('open')) return;
    setup.hidden = state === 'unavailable';
    installButton.hidden = state==='available' || state==='downloading';
    setupText.textContent = state==='available' ? '기기 내 한국어 실시간 전사를 사용할 수 있어요.' :
      state==='downloading' ? '한국어 전사를 준비하고 있어요.' :
      '한국어를 한 번 준비하면 녹음 중 받아쓰기와 함께 사용할 수 있어요.';
  }
  installButton.onclick = async () => {
    installButton.disabled = true;
    setupText.textContent = '기기 내 한국어 전사를 준비하는 중…';
    const ready = await installKoreanLocalSpeech();
    installButton.disabled = false;
    if (ready) void speechSetup();
    else setupText.textContent = '한국어 전사를 준비하지 못했어요. 녹음 후 전사는 그대로 사용할 수 있어요.';
  };
  function endPreview(clear = true) {
    clearInterval(liveClock);
    stopPreview?.();
    stopPreview = null;
    if (clear) {
      activeSession = false;
      preview.hidden = true;
      displayedFinal = finalText.textContent = interimText.textContent = '';
    }
  }
  function update() {
    submit.textContent = mode === 'record' ? '마이크 녹음 시작' : '올리고 주문카드 만들기';
    submit.disabled = busy || !consent.checked || (mode === 'upload' && !file);
    consent.disabled = input.disabled = busy;
    upload.disabled = busy || Boolean(recorder);
    record.disabled = busy;
    record.classList.toggle('is-recording', Boolean(recorder));
    record.classList.toggle('wds-btn-danger-soft', Boolean(recorder));
    record.classList.toggle('wds-btn-primary', !recorder);
    recordLabel.textContent = recorder ? '녹음 중지' : '새 통화 녹음';
    drop.style.display = mode === 'record' ? 'none' : '';
    title.textContent = mode === 'record' ? '새 통화 녹음' : '통화 녹음 업로드';
  }
  function show(nextMode) {
    mode = nextMode;
    file = null;
    recordedAt = null;
    consent.checked = false;
    input.value = '';
    status.textContent = '';
    update();
    modal.classList.add('open');
    consent.focus();
    if (mode==='record') void speechSetup(); else { ++configuration; setup.hidden=true; }
  }
  function choose(next) {
    if (!next || busy || mode !== 'upload') return;
    file = next.size && next.size <= maxBytes ? next : null;
    status.textContent = file ? next.name : '빈 파일이거나 업로드 용량 한도를 초과했습니다.';
    update();
  }
  async function send() {
    if (busy || !file || !consent.checked) return;
    busy = true;
    update();
    const form = new FormData();
    form.append('file', file, file.name);
    form.append('recordedAt', recordedAt || new Date().toISOString());
    form.append(demo ? 'fakeConfirm' : 'recordingConsent', 'yes');
    status.textContent = '녹음을 전송하고 있습니다.';
    try {
      const result = await api.upload('/api/calls/upload', form, fraction => {
        status.textContent = fraction >= 1 ? '녹음을 접수하고 있습니다.' : '녹음 전송 ' + Math.round(fraction * 100) + '%';
      });
      modal.classList.remove('open');
      file = null;
      notify(result.status === 'duplicate' ? '이미 접수한 통화를 엽니다.' : '녹음을 접수했습니다.');
      openCall(result.callId, 'card');
      activeSession = false;
      refreshCounts?.();
    } catch (err) {
      status.textContent = err.message;
      modal.classList.add('open');
    } finally {
      busy = false;
      update();
    }
  }
  async function capture() {
    if (busy || !consent.checked) return;
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      status.textContent = '이 환경에서 마이크를 사용할 수 없습니다. HTTPS에서 열거나 녹음 파일을 올려 주세요.';
      return;
    }
    busy = true;
    update();
    const token = ++captureToken;
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (token !== captureToken || !modal.classList.contains('open')) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      const mimeType = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus']
        .find(type => MediaRecorder.isTypeSupported(type));
      const active = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      const chunks = [];
      let size = 0, failed = false;
      active.ondataavailable = ({ data }) => {
        size += data.size;
        if (size <= maxBytes) chunks.push(data);
        else if (active.state === 'recording') active.stop();
      };
      active.onerror = () => { failed = true; };
      active.onstop = () => {
        clearTimeout(timer);
        endPreview(false);
        captureTitle.textContent = '녹음 완료';
        stopButton.disabled = true;
        previewState.textContent = '주문 카드를 만들고 있어요.';
        stream.getTracks().forEach(track => track.stop());
        recorder = null;
        if (token !== captureToken) return;
        mode = 'upload';
        const type = active.mimeType || chunks[0]?.type || '';
        const ext = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm';
        file = new File(chunks, '통화녹음.' + ext, { type });
        if (failed || !file.size || size > maxBytes) {
          file = null;
          modal.classList.add('open');
          previewState.textContent = '이 녹음을 저장하지 못했어요.';
          status.textContent = size > maxBytes ? '녹음 용량 한도를 초과했습니다.' : '녹음을 저장하지 못했습니다. 마이크를 확인해 주세요.';
        }
        update();
        if (file) void send();
      };
      active.start(1000);
      recorder = active;
      recordedAt = new Date().toISOString();
      timer = setTimeout(() => { if (active.state === 'recording') active.stop(); }, maxSeconds * 1000);
      modal.classList.remove('open');
      activeSession = true;
      preview.hidden = false;
      placeholder.hidden = false;
      stopButton.disabled = false;
      captureTitle.textContent = '녹음 중';
      displayedFinal = finalText.textContent = interimText.textContent = '';
      correction.hidden = true;
      correction.replaceChildren();
      if (location.hash === '#/calls?recording=1') {
        const mount = document.querySelector('[data-recording-mount]');
        if (mount) mount.replaceChildren(preview);
      } else navigate('orders', {recording:'1'});
      const started = performance.now();
      const tick = () => {
        const seconds = Math.floor((performance.now() - started)/1000);
        clock.textContent = [Math.floor(seconds/60),seconds%60].map(n=>String(n).padStart(2,'0')).join(':');
      };
      tick();
      liveClock = setInterval(tick,250);
      previewState.textContent = '한국어 전사를 준비하는 중…';
      const events = {
        onState: state => { previewState.textContent = stateLabels[state] || stateLabels.unavailable; },
        onText:(final,interim,detail) => {
          const scroll = finalText.parentElement;
          const atEnd = scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop < 32;
          if(displayedFinal!==final) {
            displayedFinal=final;
            if (whisperEnabled) render(finalText, html`${final.split('\n').filter(Boolean).map(text => {
              const speaker=speakerIdentity({text});
              return html`<div class="live-transcript-turn transcript-role-${speaker.role}"><span class="transcript-speaker">${speaker.label}${speaker.basis === 'estimate' ? ' · 추정' : ''}</span><div>${highlight(text,liveOrderMarks(text))}</div></div>`;
            })}`);
            else render(finalText,highlight(final,liveOrderMarks(final)));
          }
          if(interimText.textContent!==interim)render(interimText,highlight(interim,liveOrderMarks(interim)));
          const exact=detail?.corrections?.at(-1);
          const fix=exact || detail?.revision;
          if (fix) {
            const clip=s=>String(s).length>45?String(s).slice(0,45)+'…':String(s);
            render(correction, html`<strong>${exact ? '용어집 교정' : '전사 초안 갱신'}</strong><del>${clip(fix.from)}</del><span aria-hidden="true">→</span><span>${clip(fix.to)}</span>`);
            correction.hidden = false;
          }
          placeholder.hidden=Boolean(final||interim);
          if(atEnd)scroll.scrollTop=scroll.scrollHeight;
        },
      };
      stopPreview = whisperEnabled
        ? startLocalWhisperPreview(stream, events, meta.access)
        : startLocalSpeechPreview(stream.getAudioTracks()[0], events);

    } catch (err) {
      stream?.getTracks().forEach(track => track.stop());
      status.textContent = err.name === 'NotAllowedError' ? '마이크 권한을 허용해 주세요.' : '마이크를 시작하지 못했습니다. 입력 장치를 확인해 주세요.';
    } finally {
      busy = false;
      update();
    }
  }
  upload.onclick = () => show('upload');
  record.onclick = () => {
    if (!recorder) show('record');
    else if (recorder.state === 'recording') recorder.stop();
  };
  drop.ondragover = event => event.preventDefault();
  drop.ondrop = event => { event.preventDefault(); choose(event.dataTransfer.files[0]); };
  input.onchange = () => choose(input.files[0]);
  consent.onchange = update;
  submit.onclick = () => mode === 'record' ? capture() : send();
  window.addEventListener('pagehide', () => {
    ++captureToken;
    endPreview();
    if (recorder?.state === 'recording') recorder.stop();
  });
  drop.querySelector('.typo-caption-1').textContent = 'mp3, m4a, wav, webm 등 · 최대 ' + maxBytes / 1048576 + 'MB';
  update();
  return {
    mount(root) {
      root.className = 'recording-order-page';
      render(root,html`<nav class="breadcrumb-bar" aria-label="현재 위치"><a href="#/calls">통화 · 주문</a><span>새 통화 녹음</span></nav>
        <header class="page-header"><div><h1>새 통화 녹음</h1><p>받아쓴 내용과 주문 요소를 녹음 중에 확인하세요.</p></div></header>
        <div data-recording-mount></div>`);
      const anchor = root.querySelector('[data-recording-mount]');
      if(activeSession)anchor.append(preview);
      else {
        render(anchor,html`<section class="wds-card recording-empty"><p>현재 진행 중인 녹음이 없어요.</p><button type="button" class="wds-btn wds-btn-primary">새 통화 녹음</button></section>`);
        anchor.querySelector('button').onclick=()=>show('record');
      }
    },
  };
}
