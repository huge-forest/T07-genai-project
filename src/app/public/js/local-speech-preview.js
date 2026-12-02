const options = { langs:['ko-KR'], processLocally:true };
const implementation = () => globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;

export async function koreanLocalSpeechStatus(SR = implementation()) {
  if (!SR || typeof SR.available !== 'function' || !('processLocally' in SR.prototype)) return 'unavailable';
  try { return await SR.available(options); }
  catch { return 'unavailable'; }
}

// Call only from an explicit download button. Audio is never sent to Chrome's cloud recognizer.
export async function installKoreanLocalSpeech(SR = implementation()) {
  if (!SR || typeof SR.install !== 'function' || !('processLocally' in SR.prototype)) return false;
  try { return await SR.install(options); }
  catch { return false; }
}

export function startLocalSpeechPreview(track, { onState, onText }, SR = implementation()) {
  let cancelled = false;
  let engine;
  let committed = '';
  let restarts = 0;
  let restart;
  function listen() {
    if (cancelled || track.readyState !== 'live') return;
    const active = new SR();
    engine = active;
    // Set before start; do not retry without processLocally or use start() without our audio track.
    active.processLocally = true;
    active.lang = 'ko-KR';
    active.continuous = true;
    active.interimResults = true;
    let currentFinal = '';
    let failed = false;
    active.onstart = () => { if (!cancelled && active === engine) onState('listening'); };
    active.onresult = event => {
      if (cancelled || active !== engine || failed) return;
      const partial = [];
      const final = [];
      for (const item of Array.from(event.results)) {
        const text = item[0]?.transcript?.trim();
        if (text) (item.isFinal ? final : partial).push(text);
      }
      currentFinal = final.join(' ').slice(-3000);
      onText([committed,currentFinal].filter(Boolean).join(' ').slice(-3000),partial.join(' ').slice(-1000));
    };
    active.onerror = event => {
      if (cancelled || active !== engine) return;
      failed = true;
      onState(event.error === 'no-speech' ? 'no-speech' : 'unavailable');
    };
    active.onend = () => {
      if (cancelled || active !== engine) return;
      committed = [committed,currentFinal].filter(Boolean).join(' ').slice(-3000);
      if (!failed && track.readyState === 'live' && restarts++ < 2) restart = setTimeout(listen,150);
      else if (!failed) onState('ended');
    };
    try { active.start(track); }
    catch { failed = true; onState('unavailable'); }
  }
  void koreanLocalSpeechStatus(SR).then(state=>{
    if (cancelled) return;
    if (state === 'available' && track?.kind === 'audio' && track.readyState === 'live') listen();
    else onState(state==='downloadable'||state==='downloading' ? state : 'unavailable');
  });
  return () => {
    cancelled = true;
    clearTimeout(restart);
    if (engine) {
      engine.onresult = engine.onend = engine.onerror = engine.onstart = null;
      try { engine.abort(); } catch { /* already ended */ }
    }
  };
}
