// 녹음과 파일 업로드를 같은 작업공간의 받아쓰기 대기열로 보낸다.
export function setupIntake({ api, meta, openCall, notify, refreshCounts }) {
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
  let timer, captureToken = 0;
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
        stream.getTracks().forEach(track => track.stop());
        recorder = null;
        if (token !== captureToken) return;
        mode = 'upload';
        const type = active.mimeType || chunks[0]?.type || '';
        const ext = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm';
        file = new File(chunks, '통화녹음.' + ext, { type });
        modal.classList.add('open');
        if (failed || !file.size || size > maxBytes) {
          file = null;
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
      notify('마이크 녹음을 시작했습니다.');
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
    if (recorder?.state === 'recording') recorder.stop();
  });
  drop.querySelector('.typo-caption-1').textContent = 'mp3, m4a, wav, webm 등 · 최대 ' + maxBytes / 1048576 + 'MB';
  update();
}
