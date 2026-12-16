// Builds docs/pipeline-full.pptx: the whole Language -> Motion pipeline, models and closed-loop checks.
// usage: node full.js <out.pptx> <path to apply_theme.js>
const pptxgen = require('pptxgenjs');
const { applyTheme } = require(process.argv[3]); // pptx skill scripts/apply_theme.js

const THEME = {
  name: 'Language to Motion',
  headFontFace: 'Calibri',
  bodyFontFace: 'Calibri',
  colors: {
    dk1: '1D2A30', lt1: 'FFFFFF', dk2: '5B6A6F', lt2: 'F2F4EF',
    accent1: '2747C7', accent2: 'D99A00', accent3: 'C4302B', accent4: '2F7D4A',
    accent5: '7B3FB8', accent6: '0F7C78', hlink: '2747C7', folHlink: '5B6A6F',
  },
};
// hex copies for hex-only options and readability
const INK = '1D2A30', MUTED = '5B6A6F', RULE = 'C9D0C7', WHITE = 'FFFFFF';
const BLUE = '2747C7', BLUE_T = 'E4E9FB', AMBER = 'B87400', AMBER_T = 'FBECC9', RED = 'C4302B', RED_T = 'FBE1DF';
const GREEN = '2F7D4A', GREEN_T = 'DCEFE2', VIOLET = '7B3FB8', VIOLET_T = 'EFE4F9', PAPER = 'F2F4EF';

const pres = new pptxgen();
pres.layout = 'LAYOUT_WIDE'; // 13.33 x 7.5 in
pres.theme = { headFontFace: THEME.headFontFace, bodyFontFace: THEME.bodyFontFace };
pres.title = 'Language to Motion: pipeline, models and closed-loop checks';

pres.defineSlideMaster({
  title: 'TITLE_ONLY',
  background: { color: WHITE },
  objects: [
    { placeholder: { options: { name: 'title', type: 'title', x: 0.6, y: 0.35, w: 12.1, h: 0.65, fontSize: 30, bold: true, color: INK, margin: 0, valign: 'top' }, text: '' } },
    { placeholder: { options: { name: 'sub', type: 'body', x: 0.6, y: 0.98, w: 12.1, h: 0.4, fontSize: 15, color: MUTED, margin: 0, valign: 'top' }, text: '' } },
  ],
  slideNumber: { x: 12.5, y: 7.05, w: 0.5, h: 0.3, fontSize: 10, color: MUTED },
});
pres.defineSlideMaster({ title: 'DARK', background: { color: INK }, objects: [] });

// ---------- drawing helpers ----------
let S; // current slide
const txt = (t, o) => S.addText(t, { margin: 0, isTextBox: true, fontSize: 12, color: INK, ...o });
const KIND = {
  plain: { fill: WHITE, line: INK },
  model: { fill: BLUE_T, line: BLUE },
  lab: { fill: WHITE, line: MUTED, dash: 'dash' },
  ok: { fill: GREEN_T, line: GREEN },
  assumed: { fill: AMBER_T, line: AMBER, dash: 'dash' },
  ask: { fill: RED_T, line: RED },
  human: { fill: VIOLET_T, line: VIOLET },
};
function box(x, y, w, h, title, lines = [], kind = 'plain', o = {}) {
  const k = KIND[kind];
  S.addShape(pres.shapes.ROUNDED_RECTANGLE, {
    x, y, w, h, rectRadius: 0.07, objectName: title,
    fill: { color: k.fill }, line: { color: k.line, width: 1.25, dashType: k.dash ?? 'solid' },
  });
  const fs = o.fs ?? 11.5;
  S.addText([
    { text: title, options: { bold: true, fontSize: o.tfs ?? 14, color: INK, breakLine: lines.length > 0 } },
    ...lines.map((l, i) => ({ text: l, options: { fontSize: fs, color: l.startsWith('(') ? MUTED : INK, breakLine: i < lines.length - 1 } })),
  ], { x: x + 0.1, y: y + 0.04, w: w - 0.2, h: h - 0.08, align: o.align ?? 'center', valign: 'middle', margin: 0, isTextBox: true, paraSpaceAfter: 2 });
}
function line(x1, y1, x2, y2, o = {}) {
  S.addShape(pres.shapes.LINE, {
    x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1),
    flipH: x2 < x1, flipV: y2 < y1,
    line: { color: o.color ?? INK, width: o.width ?? 1.25, dashType: o.dash ? 'dash' : 'solid', endArrowType: o.arrow === false ? 'none' : 'triangle' },
  });
}
// polyline through points, arrow on the last segment
function path(pts, o = {}) {
  for (let i = 0; i < pts.length - 1; i++) line(...pts[i], ...pts[i + 1], { ...o, arrow: i === pts.length - 2 ? o.arrow !== false : false });
}
const label = (t, x, y, w, o = {}) => txt(t, { x, y, w, h: 0.26, fontSize: 10.5, color: MUTED, align: 'center', ...o });
function legend(y) {
  const items = [['plain', 'working now'], ['model', 'swappable model'], ['human', 'operator'], ['lab', 'lab side, not connected yet']];
  let x = 0.6;
  for (const [k, t] of items) {
    const c = KIND[k];
    S.addShape(pres.shapes.ROUNDED_RECTANGLE, { x, y: y + 0.03, w: 0.32, h: 0.2, rectRadius: 0.04, fill: { color: c.fill }, line: { color: c.line, width: 1, dashType: c.dash ?? 'solid' } });
    txt(t, { x: x + 0.4, y, w: 2.4, h: 0.26, fontSize: 10.5, color: MUTED });
    x += 0.4 + t.length * 0.075 + 0.45;
  }
}
const slide = (section, title, sub) => {
  S = pres.addSlide({ masterName: 'TITLE_ONLY', sectionTitle: section });
  S.addText(title, { placeholder: 'title' });
  if (sub) S.addText(sub, { placeholder: 'sub' });
  return S;
};

// ---------- 1. title ----------
pres.addSection({ title: 'Overview' });
S = pres.addSlide({ masterName: 'DARK', sectionTitle: 'Overview' });
txt('Language → Motion', { x: 0.8, y: 1.7, w: 11.5, h: 1.1, fontSize: 54, bold: true, color: WHITE, fontFace: 'Calibri' });
txt('How a spoken command becomes a shaped flight: the pipeline, the models it uses, and how it checks itself before anything moves',
  { x: 0.8, y: 2.95, w: 10.5, h: 0.9, fontSize: 20, color: 'C9D3D6' });
const steps = ['speak', 'transcribe', 'parse', 'check', 'confirm', 'compute', 'fly'];
steps.forEach((t, i) => {
  const x = 0.8 + i * 1.72;
  S.addShape(pres.shapes.ROUNDED_RECTANGLE, { x, y: 5.0, w: 1.4, h: 0.5, rectRadius: 0.25, fill: { color: i === 4 ? 'D99A00' : '2C3D45' }, line: { color: i === 4 ? 'D99A00' : '5B6A6F', width: 1 }, objectName: `step ${t}` });
  txt(t, { x, y: 5.0, w: 1.4, h: 0.5, fontSize: 14, color: i === 4 ? INK : WHITE, align: 'center', valign: 'middle', bold: i === 4 });
  if (i < steps.length - 1) line(x + 1.42, 5.25, x + 1.7, 5.25, { color: '8A979B', width: 1 });
});
txt('The operator confirms every command before it is sent.', { x: 0.8, y: 5.75, w: 9, h: 0.35, fontSize: 14, color: 'D99A00' });
txt('Interface prototype for the UAV payload input-shaping project. Controllers follow arXiv:2607.26717 (LSU MIE).',
  { x: 0.8, y: 6.75, w: 11.5, h: 0.35, fontSize: 12, color: '8A979B' });

// ---------- 2. end-to-end ----------
slide('Overview', 'The whole loop on one page', 'Top row turns speech into checked parameters; bottom row confirms, computes and returns a recommendation to the operator.');
{
  const W = 2.55, H = 1.4, X = [0.6, 3.75, 6.9, 10.05], Y1 = 1.7, Y2 = 4.25;
  box(X[0], Y1, W, H, 'Operator', ['speaks a command', '(or types it)'], 'human');
  box(X[1], Y1, W, H, 'Speech to text', ['Whisper, in the browser', 'small / base / large-v3 turbo', '(WebGPU, audio stays local)'], 'model');
  box(X[2], Y1, W, H, 'Language parser', ['Claude Opus 5.5', 'or local LLM (Ollama qwen3:8b)', 'or rules (regex, offline)'], 'model');
  box(X[3], Y1, W, H, 'Self-check, two passes', ['check against requirements', 're-read the transcript if unclear', '(safe default or ask, never a guess)']);
  box(X[3], Y2, W, H, 'Review and edit', ['each phrase coloured like', 'the number it became', 'operator fixes and confirms'], 'human');
  box(X[2], Y2, W, H, 'JSON request', ['drone-shaper-request/v0.1', 'Δx Δy Δz, controller,', 'cable, mass, risk limit']);
  box(X[1], Y2, W, H, 'Compute engine', ['shaper design, Monte Carlo', 'swing range, risk ratio', '(MOCK until connected)'], 'lab');
  box(X[0], Y2, W, H, 'Recommendation', ['controller to use, swing', 'range α / β, risk vs limit'], 'plain');
  const m1 = Y1 + H / 2, m2 = Y2 + H / 2, G = 0.6;
  [['audio', 0], ['text', 1], ['values', 2]].forEach(([t, i]) => { line(X[i] + W, m1, X[i + 1], m1); label(t, X[i] + W - 0.2, m1 - 0.3, G + 0.4); });
  line(X[3] + W / 2, Y1 + H, X[3] + W / 2, Y2); label('flags + notes', X[3] + W / 2 + 0.08, (Y1 + H + Y2) / 2 - 0.13, 1.3, { align: 'left' });
  [['confirm', 3], ['send', 2], ['result', 1]].forEach(([t, i]) => { line(X[i], m2, X[i - 1] + W, m2); label(t, X[i - 1] + W - 0.2, m2 - 0.3, G + 0.4); });
  line(X[0] + W / 2, Y2, X[0] + W / 2, Y1 + H, { color: VIOLET, width: 1.75 });
  label('operator decides: fly, edit, or speak again', X[0] + W / 2 + 0.08, (Y1 + H + Y2) / 2 - 0.13, 3.2, { align: 'left', color: VIOLET, bold: true });
  path([[X[3] + 0.5, Y2], [X[3] + 0.5, Y1 + H + 0.45], [X[2] + W - 0.5, Y1 + H + 0.45], [X[2] + W - 0.5, Y1 + H]], { dash: true, color: MUTED });
  label('edit text: parse again', X[2] + W - 0.55, Y1 + H + 0.47, 2.0, { align: 'left' });
  txt('After confirmation, on the lab side: reference r(t) → input shaper → P-PID → UAV + suspended payload (feedback x, θ).',
    { x: 0.6, y: 6.05, w: 12.1, h: 0.35, fontSize: 13, color: MUTED, italic: true });
  legend(6.7);
}

// ---------- 3. speech ----------
pres.addSection({ title: 'Models' });
slide('Models', 'Speech to text: Whisper running in the browser', 'No server and no cloud call. The model downloads once from the Hugging Face hub, then works offline from the browser cache.');
{
  const W = 2.2, H = 1.2, Y = 1.75, X = [0.6, 3.1, 5.6, 8.1, 10.6];
  box(X[0], Y, W, H, 'Microphone', ['echo cancelling,', 'noise suppression'], 'human');
  box(X[1], Y, W, H, 'Recorder', ['MediaRecorder,', '250 ms chunks']);
  box(X[2], Y, W, H, 'Decode', ['resample to 16 kHz', 'mono, as Whisper expects']);
  box(X[3], Y, W, H, 'Whisper worker', ['transformers.js +', 'ONNX Runtime (WebGPU)'], 'model');
  box(X[4], Y, W, H, 'Transcript', ['partial every 1 s,', 'final pass on Stop']);
  for (let i = 0; i < 4; i++) line(X[i] + W, Y + H / 2, X[i + 1], Y + H / 2);

  const rows = [
    ['Model (choose in the page)', 'Download, once', 'Time for an 11 s command*', 'Use'],
    ['Whisper small, English', '410 MB', '0.7–0.8 s', 'default'],
    ['Whisper base, English', '165 MB', '0.6 s', 'fastest, slow laptops'],
    ['Whisper large-v3 turbo', '1.5 GB', '0.9 s', 'most robust, GPU only'],
  ].map((r, i) => r.map((c) => ({ text: c, options: { bold: i === 0, color: i === 0 ? WHITE : INK, fill: { color: i === 0 ? INK : (i % 2 ? WHITE : PAPER) } } })));
  S.addTable(rows, { x: 0.6, y: 3.35, w: 7.6, colW: [2.4, 1.4, 1.9, 1.9], fontSize: 12.5, fontFace: 'Calibri', border: { type: 'solid', pt: 0.75, color: RULE }, rowH: 0.42, margin: [0.04, 0.08, 0.04, 0.08] });
  txt('* Measured on the development laptop GPU with a synthetic voice; all three transcribed it word for word. Real speech and CPU-only machines will differ.',
    { x: 0.6, y: 5.5, w: 7.6, h: 0.5, fontSize: 10.5, color: MUTED });
  txt('Weights: fp16 encoder with a 4-bit decoder on GPU; 8-bit on CPU.', { x: 0.6, y: 6.1, w: 7.6, h: 0.3, fontSize: 11.5, color: MUTED });

  S.addShape(pres.shapes.ROUNDED_RECTANGLE, { x: 8.7, y: 3.35, w: 4.0, h: 3.1, rectRadius: 0.07, fill: { color: PAPER }, line: { color: PAPER }, objectName: 'why browser' });
  txt([
    { text: 'Why in the browser', options: { bold: true, fontSize: 15, breakLine: true } },
    { text: 'Audio never leaves the computer', options: { bullet: true, breakLine: true } },
    { text: 'Same page works locally and on GitHub Pages', options: { bullet: true, breakLine: true } },
    { text: 'Model can be swapped without touching the parser', options: { bullet: true, breakLine: true } },
    { text: 'Fallbacks: Claude dictation inside a Claude artifact; browser speech API only if nothing else runs', options: { bullet: true } },
  ], { x: 8.9, y: 3.5, w: 3.6, h: 2.8, fontSize: 13, valign: 'top', paraSpaceAfter: 6 });
}

// ---------- 4. parsers ----------
slide('Models', 'Language to parameters: three parsers behind one schema', 'Auto mode tries them in order and the page shows which one answered. All three return the same fields.');
{
  box(0.6, 2.75, 2.2, 1.5, 'Transcript', ['"fly ten meters in x,', 'then down twelve in z,', 'robust shaper"'], 'plain', { fs: 11 });
  const PX = 3.5, PW = 3.7;
  box(PX, 1.65, PW, 1.25, 'Claude API (cloud LLM)', ['claude-opus-5-5, structured output', 'against the schema, low effort'], 'model');
  box(PX, 3.25, PW, 1.25, 'Local LLM (offline)', ['Ollama, qwen3:8b by default', 'JSON-schema output, 60 s timeout'], 'model');
  box(PX, 4.85, PW, 1.25, 'Rules (offline)', ['regex-v1, under 1 ms, always works', 'also returns each phrase position'], 'model');
  line(2.8, 3.5, PX, 2.27);
  line(PX + PW / 2, 2.9, PX + PW / 2, 3.25); label('no key or error', PX + PW / 2 + 0.08, 2.94, 1.6, { align: 'left' });
  line(PX + PW / 2, 4.5, PX + PW / 2, 4.85); label('no local model', PX + PW / 2 + 0.08, 4.54, 1.6, { align: 'left' });
  const OX = 7.9;
  for (const y of [2.27, 3.87, 5.47]) line(PX + PW, y, OX, y);
  S.addShape(pres.shapes.ROUNDED_RECTANGLE, { x: OX, y: 1.65, w: 4.8, h: 4.45, rectRadius: 0.07, fill: { color: WHITE }, line: { color: INK, width: 1.25 }, objectName: 'schema' });
  txt([
    { text: 'Same output, every parser', options: { bold: true, fontSize: 15, breakLine: true } },
    { text: 'dx, dy, dz in metres (signed)', options: { bullet: true, breakLine: true } },
    { text: 'controller: none, non-robust, robust, minimax, GSA, Shapley-constrained GSA', options: { bullet: true, breakLine: true } },
    { text: 'cable length, payload mass', options: { bullet: true, breakLine: true } },
    { text: 'risk estimation on/off and acceptable risk ratio', options: { bullet: true, breakLine: true } },
    { text: 'notes: assumptions and corrections in plain words', options: { bullet: true, breakLine: true } },
    { text: 'then every parser\'s output goes through the two-pass self-check', options: { bullet: true, breakLine: true } },
    { text: 'phrase positions for the colour links (rules parser)', options: { bullet: true } },
  ], { x: OX + 0.2, y: 1.85, w: 4.4, h: 4.1, fontSize: 14, valign: 'top', paraSpaceAfter: 9 });
  txt('Full version (npm run dev): all three; keys stay on the server. Public static site: rules parser only.',
    { x: 0.6, y: 6.45, w: 12.1, h: 0.35, fontSize: 13, color: MUTED, italic: true });
}

// ---------- 5. closed-loop checks: two passes ----------
pres.addSection({ title: 'Reasoning' });
slide('Reasoning', 'Self-check: two passes, then a safe default or a question', 'Runs after every parse, whichever parser produced the values. Nothing is guessed silently, and an open question blocks Send.');
{
  const LX = 0.6, LW = 3.1, RX = 4.2, RW = 2.7;
  box(LX, 1.6, LW, 0.75, 'Pass 1: parsed values', ['rules, Claude or local model'], 'model', { fs: 11, tfs: 13 });
  box(LX, 2.65, LW, 1.0, 'Check each required input', ['missing? marked as a guess?', 'number never said? distance on no axis?', 'outside the allowed range?'], 'plain', { fs: 10.5, tfs: 13 });
  box(LX, 3.95, LW, 0.85, 'Pass 2: re-read the transcript', ['independent extractor: key-word windows,', 'ASR spellings, numbers in words'], 'plain', { fs: 10.5, tfs: 13 });
  S.addShape(pres.shapes.DIAMOND, { x: LX + 0.2, y: 5.05, w: LW - 0.4, h: 0.95, fill: { color: WHITE }, line: { color: INK, width: 1.25 }, objectName: 'safe default?' });
  txt('Safe default exists?', { x: LX + 0.7, y: 5.05, w: LW - 1.4, h: 0.95, fontSize: 12, bold: true, align: 'center', valign: 'middle' });
  box(LX, 6.3, LW, 0.75, 'Ask the operator', ['amber field; Send stays locked'], 'ask', { fs: 11, tfs: 13 });
  box(RX, 2.8, RW, 0.7, 'Confirmed', ['solid border'], 'ok', { fs: 11, tfs: 13 });
  box(RX, 4.0, RW, 0.7, 'Confirmed / found on 2nd read', [], 'ok', { tfs: 12.5 });
  box(RX, 5.08, RW, 0.9, 'Safe default (dashed)', ['robust shaper; lowest risk', 'limit, 1 %'], 'assumed', { fs: 11, tfs: 13 });
  box(RX, 6.3, RW, 0.75, 'Operator reviews and sends', [], 'human', { tfs: 13 });
  const cx = LX + LW / 2;
  line(cx, 2.35, cx, 2.65); line(cx, 3.65, cx, 3.95); line(cx, 4.8, cx, 5.05); line(cx, 6.0, cx, 6.3);
  label('problem', cx + 0.08, 3.68, 1.0, { align: 'left' }); label('still unclear', cx + 0.08, 4.82, 1.2, { align: 'left' }); label('no', cx + 0.08, 6.02, 0.4, { align: 'left' });
  line(LX + LW, 3.15, RX, 3.15); label('passes', LX + LW, 2.88, RX - LX - LW);
  line(LX + LW, 4.35, RX, 4.35); label('agrees', LX + LW, 4.08, RX - LX - LW);
  line(LX + LW - 0.2, 5.53, RX, 5.53); label('yes', LX + LW, 5.26, RX - LX - LW);
  line(LX + LW, 6.67, RX, 6.67); label('answer', LX + LW, 6.4, RX - LX - LW);
  path([[RX + RW, 3.15], [RX + RW + 0.25, 3.15], [RX + RW + 0.25, 6.67], [RX + RW, 6.67]]);
  line(RX + RW, 4.35, RX + RW + 0.25, 4.35, { arrow: false }); line(RX + RW, 5.53, RX + RW + 0.25, 5.53, { arrow: false });

  const head = ['Heard', 'What the two passes decide'];
  const data = [
    ['"2 m in x … GSA shaper, risk below 5%"', 'all confirmed on the first check'],
    ['"with the input shaper" (no type)', 'still no type on the 2nd read → safe default: robust'],
    ['no risk limit said', 'safe default: lowest risk limit, 1 %'],
    ['"risk below five percent"', 'parser missed it → 5 % found on the 2nd read'],
    ['"row bust shipper" (speech recognition)', 'robust shaper found on the 2nd read'],
    ['"no shaper … no, robust shaper"', 'speaker changed mind → 2nd read confirms robust'],
    ['"Y direction for two minutes"', 'a time, not a distance → ask, 2 m filled in'],
    ['model returns 30 m, speaker said 3 m', 'reads disagree → ask, 3 m suggested'],
    ['"then fly in y" (no distance)', 'no safe default for a distance → ask'],
  ];
  const rows = [head, ...data].map((r, i) => r.map((c, j) => ({ text: c, options: { bold: i === 0, color: i === 0 ? WHITE : INK, fill: { color: i === 0 ? INK : (i % 2 ? WHITE : PAPER) } } })));
  S.addTable(rows, { x: 7.55, y: 1.6, w: 5.2, colW: [2.45, 2.75], fontSize: 12, fontFace: 'Calibri', border: { type: 'solid', pt: 0.75, color: RULE }, margin: [0.03, 0.06, 0.03, 0.06] });
  txt('Safe defaults and limits are provisional (move ≤ 30 m, cable 0.2–1.8 m, mass 0.2–1.0 kg, risk ≤ 20 %); to be agreed with Adrian. 14 automated tests cover these cases.',
    { x: 7.55, y: 6.5, w: 5.2, h: 0.6, fontSize: 10.5, color: MUTED, italic: true });
}

// ---------- 6. compute + control ----------
pres.addSection({ title: 'Compute and control' });
slide('Compute and control', 'From the request to the control loop', 'The interface stops at a JSON request. The lab\'s compute engine and controller plug in behind it.');
{
  const W = 2.2, H = 1.15, Y = 1.65, X = [0.6, 3.1, 5.6, 8.1, 10.6];
  box(X[0], Y, W, H, 'Confirmed', ['parameters'], 'human');
  box(X[1], Y, W, H, 'JSON request', ['drone-shaper-', 'request/v0.1']);
  box(X[2], Y, W, H, 'Compute engine', ['any HTTP service', 'at COMPUTE_URL'], 'lab');
  box(X[3], Y, W, H, 'JSON response', ['drone-shaper-', 'response/v0.1']);
  box(X[4], Y, W, H, 'Recommendation', ['shown to the operator'], 'human');
  for (let i = 0; i < 4; i++) line(X[i] + W, Y + H / 2, X[i + 1], Y + H / 2);
  S.addShape(pres.shapes.ROUNDED_RECTANGLE, { x: 0.6, y: 3.15, w: 12.1, h: 1.4, rectRadius: 0.07, fill: { color: PAPER }, line: { color: PAPER }, objectName: 'engine tasks' });
  txt([
    { text: 'What the engine is expected to do (from arXiv:2607.26717)', options: { bold: true, fontSize: 14, breakLine: true } },
    { text: 'design the chosen input shaper (impulse amplitudes Aᵢ and times Tᵢ) for the cable length', options: { bullet: true, breakLine: true } },
    { text: 'Monte Carlo over cable length and payload mass (default 10,000 samples): mean and std of swing range α, β', options: { bullet: true, breakLine: true } },
    { text: 'risk ratio against the operator\'s limit; definition still to agree (e.g. share of samples above a swing limit)', options: { bullet: true } },
  ], { x: 0.8, y: 3.25, w: 11.7, h: 1.25, fontSize: 13, valign: 'top', paraSpaceAfter: 3 });

  txt('Control loop on the vehicle', { x: 0.6, y: 5.0, w: 6, h: 0.3, fontSize: 13, bold: true, color: MUTED });
  const Y3 = 5.45, H3 = 0.85, yc = Y3 + H3 / 2;
  box(0.6, Y3, 2.0, H3, 'Reference r(t)', ['from Δx, Δy, Δz'], 'plain', { fs: 11, tfs: 13 });
  box(3.1, Y3, 2.4, H3, 'Input shaper G(s)', ['A₀ + A₁e^(−sT) …'], 'lab', { fs: 11, tfs: 13 });
  S.addShape(pres.shapes.OVAL, { x: 6.0, y: yc - 0.25, w: 0.5, h: 0.5, fill: { color: WHITE }, line: { color: INK, width: 1.25 }, objectName: 'sum' });
  txt('Σ', { x: 6.0, y: yc - 0.25, w: 0.5, h: 0.5, fontSize: 16, align: 'center', valign: 'middle' });
  box(7.0, Y3, 2.0, H3, 'P-PID', ['position + swing'], 'lab', { fs: 11, tfs: 13 });
  box(9.5, Y3, 3.2, H3, 'UAV + suspended payload', ['position x, swing angle θ'], 'lab', { fs: 11, tfs: 13 });
  line(2.6, yc, 3.1, yc); line(5.5, yc, 6.0, yc); line(6.5, yc, 7.0, yc); line(9.0, yc, 9.5, yc);
  path([[11.1, Y3 + H3], [11.1, 6.75], [6.25, 6.75], [6.25, yc + 0.25]]);
  label('feedback x, θ', 8.0, 6.77, 2.0);
}

// ---------- 7. status ----------
pres.addSection({ title: 'Status' });
slide('Status', 'Where it stands', 'Public demo: joy-25.github.io/drone-command-ui  ·  code: github.com/Joy-25/drone-command-ui');
{
  const col = (x, title, kind, items) => {
    const k = KIND[kind];
    S.addShape(pres.shapes.ROUNDED_RECTANGLE, { x, y: 1.75, w: 3.85, h: 4.2, rectRadius: 0.07, fill: { color: k.fill }, line: { color: k.line, width: 1.25, dashType: k.dash ?? 'solid' }, objectName: title });
    txt([
      { text: title, options: { bold: true, fontSize: 16, breakLine: true } },
      ...items.map((t, i) => ({ text: t, options: { bullet: true, breakLine: i < items.length - 1 } })),
    ], { x: x + 0.25, y: 1.95, w: 3.4, h: 3.9, fontSize: 14, valign: 'top', paraSpaceAfter: 8 });
  };
  col(0.6, 'Working now', 'ok', ['in-browser Whisper, three model sizes', 'three parsers with automatic fallback', 'colour-linked phrases and parameters', 'two-pass self-check: safe defaults or a question before sending', '3D maneuver view with axis reference', 'JSON request and response contract', 'public static site on GitHub Pages']);
  col(4.72, 'Next', 'plain', ['risk tiers on top of the self-check: proceed, ask, or require confirmation', 'connect the compute engine (shaper design, Monte Carlo)', 'log each decision for evaluation', 'test with real speech and noise']);
  col(8.85, 'Open questions', 'assumed', ['safe defaults and allowed ranges', 'definition of the risk ratio', 'risk thresholds for each tier', 'which LLM runs on the vehicle\'s companion computer', 'target venue and timeline']);
}

// ---------- 8. discussion ----------
pres.addSection({ title: 'Discussion' });
slide('Discussion', 'To decide together (meeting with Adrian, 17 Dec)', 'Each answer changes either the request format, the self-check, or the compute engine.');
{
  const cols = [
    ['Single point or several?', 'model', ['today: one command = one point-to-point move (Δx, Δy, Δz); the paper\'s shapers are designed for that', 'several waypoints in one path: shape each segment, or the whole trajectory?', 'several drones or cables lifting one payload?', 'impact: the request becomes a list of waypoints; risk computed per segment or for the whole path']],
    ['Self-check and mixed initiative', 'assumed', ['are the safe defaults right: robust shaper, lowest risk limit (1 %)?', 'when may the system go on with a default, and when must it ask? (distances: always ask?)', 'allowed ranges: move length, cable, mass, highest acceptable risk', 'which inputs are safety-critical', 'risk tiers: proceed / ask once / must confirm; suggest another shaper when risk exceeds the limit?']],
    ['Also to settle', 'plain', ['definition of the risk ratio (e.g. share of samples above a swing limit)', 'who writes the compute engine, in which language (Python service on the JSON contract?)', 'roles, timeline, target venue']],
  ];
  cols.forEach(([title, kind, items], i) => {
    const x = 0.6 + i * 4.12, k = KIND[kind];
    S.addShape(pres.shapes.ROUNDED_RECTANGLE, { x, y: 1.7, w: 3.85, h: 4.9, rectRadius: 0.07, fill: { color: k.fill }, line: { color: k.line, width: 1.25, dashType: k.dash ?? 'solid' }, objectName: title });
    txt([
      { text: title, options: { bold: true, fontSize: 16, breakLine: true } },
      ...items.map((t, j) => ({ text: t, options: { bullet: true, breakLine: j < items.length - 1 } })),
    ], { x: x + 0.22, y: 1.88, w: 3.42, h: 4.6, fontSize: 13, valign: 'top', paraSpaceAfter: 7 });
  });
}

(async () => {
  const out = process.argv[2];
  await pres.writeFile({ fileName: out });
  await applyTheme(out, THEME);
  console.log('wrote', out);
})();
