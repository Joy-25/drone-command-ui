// Voice input behind one small interface, so the speech-to-text engine can be swapped:
//   - default: Whisper running locally in the browser (src/whisper-worker.js); audio stays on the computer
//   - inside a Claude artifact: the platform's `dictation` capability (Anthropic speech-to-text)
//   - fallback: the browser's Web Speech API, only if neither of the above can run
//
// createVoice({ onText(text, final), onState(state, info) }) ->
//   { engine, label, start(), stop(), active(), models?, model?, setModel?(id) } or null.
// States: 'loading' (info = { pct, text }), 'listening', 'transcribing', 'idle' (info = reason).

// Order = preference. Download sizes are for the GPU weights (fp16 encoder + 4-bit decoder),
// read from the Hugging Face hub; the CPU (8-bit) weights are smaller.
export const WHISPER_MODELS = [
  { id: 'onnx-community/whisper-small.en', label: 'Whisper small, English: accurate (410 MB, one-time)' },
  { id: 'onnx-community/whisper-base.en', label: 'Whisper base, English: fastest (165 MB, one-time)' },
  { id: 'onnx-community/whisper-large-v3-turbo', label: 'Whisper large-v3 turbo: largest (1.5 GB, one-time, GPU)', gpuOnly: true, multilingual: true },
];

export async function createVoice({ onText, onState }) {
  // 1. Claude artifact dictation (only inside the Claude-hosted page)
  if (window.claude?.use) {
    const d = await window.claude.use('dictation').catch(() => null);
    if (d) {
      let settled = '';
      d.onFinal(({ text }) => { settled += text; onText(settled.trimStart(), true); });
      d.onPartial(({ text }) => { if (text) onText(`${settled}${settled ? ' ' : ''}${text}`.trimStart(), false); });
      d.onState(({ state, reason }) => onState(state === 'idle' ? 'idle' : 'listening', reason));
      return {
        engine: 'claude-dictation',
        label: 'Claude dictation (Anthropic speech-to-text)',
        start() { settled = ''; return d.start().catch((e) => { onState('idle', e.code); }); },
        stop: () => d.stop(),
        active: () => d.active(),
      };
    }
  }

  // 2. Whisper in the browser
  if (navigator.mediaDevices?.getUserMedia && window.MediaRecorder && typeof WebAssembly === 'object') {
    return createWhisper({ onText, onState });
  }

  // 3. Browser Web Speech API
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (SR) {
    const rec = new SR();
    rec.lang = 'en-US';
    rec.interimResults = true;
    rec.continuous = false;
    let listening = false;
    rec.onresult = (e) => {
      let text = '';
      let final = true;
      for (const r of e.results) { text += r[0].transcript; final = final && r.isFinal; }
      onText(text.trim(), final);
    };
    rec.onstart = () => { listening = true; onState('listening'); };
    rec.onend = () => { listening = false; onState('idle', 'stopped'); };
    rec.onerror = (e) => { onState('idle', e.error); };
    return {
      engine: 'web-speech',
      label: 'Browser speech recognition',
      start() { try { rec.start(); } catch { /* already started */ } return Promise.resolve(); },
      stop() { rec.stop(); return Promise.resolve(); },
      active: () => listening,
    };
  }
  return null;
}

async function gpuInfo() {
  try {
    const a = await navigator.gpu?.requestAdapter();
    return a ? { webgpu: true, f16: a.features.has('shader-f16') } : { webgpu: false, f16: false };
  } catch { return { webgpu: false, f16: false }; }
}

async function createWhisper({ onText, onState }) {
  const gpu = await gpuInfo();
  const models = WHISPER_MODELS.map((m) => ({ ...m, disabled: m.gpuOnly && !gpu.webgpu }));
  const saved = localStorage.getItem('whisperModel');
  let model = models.find((m) => m.id === saved && !m.disabled) ?? models.find((m) => !m.disabled);

  const device = gpu.webgpu ? 'webgpu' : 'wasm';
  const dtypeFor = (m) => (!gpu.webgpu ? { encoder_model: 'q8', decoder_model_merged: 'q8' }
    // the fp16 decoders of the .en models do not load in current ONNX Runtime; 4-bit decoders do (tested)
    : gpu.f16 ? { encoder_model: 'fp16', decoder_model_merged: m.multilingual ? 'q4f16' : 'q4' }
    : { encoder_model: 'fp32', decoder_model_merged: 'q4' });
  const optsFor = (m) => (m.multilingual ? { language: 'english', task: 'transcribe' } : {});

  const worker = new Worker(new URL('./whisper-worker.js', import.meta.url), { type: 'module' });
  let loadedId = null; // model the worker has ready
  let loading = null; // { id, promise, settle } while a model loads
  const files = {}; // download progress per file
  let runId = 0;
  const pending = new Map();

  worker.onmessage = ({ data }) => {
    if (data.type === 'progress') {
      const p = data.p;
      if (p.status === 'progress' && p.total && p.file) { // skip the overall entry, which has no file name
        files[p.file] = { loaded: p.loaded, total: p.total };
        const all = Object.values(files);
        const done = all.reduce((s, f) => s + f.loaded, 0);
        const total = all.reduce((s, f) => s + f.total, 0);
        onState('loading', { pct: Math.round((100 * done) / total), text: `Downloading the speech model: ${(done / 1e6).toFixed(0)} of ${(total / 1e6).toFixed(0)} MB (one time only)` });
      }
      return;
    }
    if (data.type === 'ready' || (data.type === 'error' && data.id == null)) {
      loading?.settle(data);
      return;
    }
    const cb = pending.get(data.id);
    if (cb) { pending.delete(data.id); cb(data); }
  };

  function ensureLoaded() {
    if (loadedId === model.id) return Promise.resolve();
    if (loading?.id === model.id) return loading.promise;
    const m = model;
    for (const k of Object.keys(files)) delete files[k];
    let settle;
    const promise = new Promise((resolve, reject) => {
      settle = (d) => { if (d.type === 'ready') { loadedId = m.id; resolve(); } else reject(new Error(d.message)); };
    }).finally(() => { if (loading?.id === m.id) loading = null; });
    loading = { id: m.id, promise, settle };
    onState('loading', { pct: 0, text: `Loading ${m.label}…` });
    worker.postMessage({ type: 'load', model: m.id, device, dtype: dtypeFor(m), opts: optsFor(m) });
    return promise;
  }

  const transcribe = (audio) => new Promise((resolve) => {
    const id = ++runId;
    pending.set(id, resolve);
    worker.postMessage({ type: 'run', id, audio, opts: optsFor(model) }, [audio.buffer]);
  });

  async function decode(blob) {
    const ctx = new AudioContext({ sampleRate: 16000 }); // decodeAudioData resamples to 16 kHz for Whisper
    try { return (await ctx.decodeAudioData(await blob.arrayBuffer())).getChannelData(0); }
    finally { ctx.close(); }
  }
  // drop non-speech tags such as [BLANK_AUDIO] or (music)
  const clean = (t) => t.replace(/\[[^\]]*\]|\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();

  let rec = null;
  let stream = null;
  let chunks = [];
  let busy = false;
  let timer = null;

  async function partial() {
    if (busy || loadedId !== model.id || !chunks.length || !rec) return;
    busy = true;
    try {
      const audio = await decode(new Blob(chunks, { type: rec.mimeType }));
      if (audio.length > 8000) {
        const r = await transcribe(audio);
        if (rec && r.type === 'result') onText(clean(r.text), false);
      }
    } catch { /* a partial recording may not decode yet; the final pass covers it */ }
    busy = false;
  }

  async function finish() {
    clearInterval(timer);
    stream?.getTracks().forEach((t) => t.stop());
    const blob = new Blob(chunks, { type: rec?.mimeType });
    rec = null;
    if (!chunks.length) { onState('idle', 'no-speech'); return; }
    try {
      onState('transcribing');
      await ensureLoaded();
      while (busy) await new Promise((r) => setTimeout(r, 30));
      const r = await transcribe(await decode(blob));
      if (r.type !== 'result') throw new Error(r.message);
      const text = clean(r.text);
      onText(text, true);
      onState('idle', text ? 'stopped' : 'no-speech', { ms: r.ms });
    } catch (e) {
      onState('idle', 'model-error', { message: e.message });
    }
  }

  return {
    engine: 'whisper',
    get label() { return `${model.label}, on this computer (${device === 'webgpu' ? 'GPU' : 'CPU'})`; },
    models,
    get model() { return model.id; },
    setModel(id) {
      const m = models.find((x) => x.id === id && !x.disabled);
      if (m) { model = m; localStorage.setItem('whisperModel', id); }
    },
    preload: () => ensureLoaded(),
    async start() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
      } catch {
        onState('idle', 'not-allowed');
        return;
      }
      chunks = [];
      rec = new MediaRecorder(stream);
      rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      rec.onstop = finish;
      rec.start(250);
      onState('listening');
      // the model can download while the operator is already speaking
      ensureLoaded().then(() => { if (rec) onState('listening'); }).catch((e) => onState('loading', { pct: 0, text: `Model failed to load: ${e.message}` }));
      timer = setInterval(partial, 1000);
    },
    stop() { if (rec?.state === 'recording') rec.stop(); return Promise.resolve(); },
    active: () => rec?.state === 'recording',
  };
}
