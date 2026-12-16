// Runs OpenAI's Whisper speech-to-text model inside the browser (transformers.js + ONNX Runtime),
// on the GPU through WebGPU when available, otherwise on the CPU (WebAssembly).
// Audio never leaves the computer. The model weights are downloaded once from the Hugging Face hub
// and then kept in the browser cache, so later sessions start offline.
import { pipeline, env } from '@huggingface/transformers';

env.allowLocalModels = false;
let asr = null;

self.onmessage = async ({ data }) => {
  if (data.type === 'load') {
    try {
      asr = null;
      asr = await pipeline('automatic-speech-recognition', data.model, {
        device: data.device,
        dtype: data.dtype,
        progress_callback: (p) => self.postMessage({ type: 'progress', p }),
      });
      // one tiny run compiles the GPU kernels now instead of on the first real command
      await asr(new Float32Array(16000), data.opts);
      self.postMessage({ type: 'ready' });
    } catch (e) {
      self.postMessage({ type: 'error', message: String(e?.message ?? e) });
    }
    return;
  }
  if (data.type === 'run') {
    if (!asr) { self.postMessage({ type: 'result', id: data.id, text: '', ms: 0 }); return; }
    const t0 = performance.now();
    try {
      const out = await asr(data.audio, data.opts);
      self.postMessage({ type: 'result', id: data.id, text: out.text ?? '', ms: Math.round(performance.now() - t0) });
    } catch (e) {
      self.postMessage({ type: 'error', id: data.id, message: String(e?.message ?? e) });
    }
  }
};
