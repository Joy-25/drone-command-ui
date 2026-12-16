import '@fontsource/barlow/latin-400.css';
import '@fontsource/barlow/latin-500.css';
import '@fontsource/barlow/latin-600.css';
import '@fontsource/barlow/latin-700.css';
import '@fontsource/barlow-condensed/latin-600.css';
import '@fontsource/barlow-condensed/latin-700.css';
import { createScene } from './scene3d.js';
import { localApi } from './local-api.js';
import { createVoice } from './voice.js';
import { parseWithRules } from '../shared/rules.js';
import { verifyCommand } from '../shared/verify.js';

// __STANDALONE__ is set by `npm run build:standalone` (hosted demo: no server).
const STANDALONE = __STANDALONE__;

// Interface demo: sentence -> parameters (editable) -> compute request JSON -> recommendation.
const $ = (id) => document.getElementById(id);
const REQUEST_SCHEMA = 'drone-shaper-request/v0.1';

const EXAMPLES = [
  'Fly 2 m in x, 4 m in y and 10 m up with the GSA shaper, risk below 5%',
];

const state = {
  controller: null,
  assumed: false, // controller filled in by an assumption, not stated by the user
  command: { text: '', parser: null, model: null },
  verify: null,        // result of the two-pass self-check (shared/verify.js)
  asks: new Set(),     // fields the operator must answer before sending
  answered: [],        // fields the operator answered or confirmed
};
let controllers = {};

// ---------- helpers ----------
const num = (id) => { const v = $(id).value.trim(); return v === '' ? null : Number(v); };
const fmt = (v, d = 2) => (v == null || Number.isNaN(v) ? '—' : String(+(+v).toFixed(d)));
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
async function api(path, body) {
  if (STANDALONE) return localApi(path, body);
  const res = await fetch(path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : undefined);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}
// Displacement vector [x, y, z] in metres from the three inputs (empty = 0).
const disp = () => ['dx', 'dy', 'dz'].map((id) => num(id) ?? 0);
const norm = (v) => Math.hypot(...v);

function setSeg(id, value) {
  for (const b of $(id).querySelectorAll('button')) b.classList.toggle('on', b.dataset.v === value);
}

// ---------- spec sent to the compute engine (documented in docs/API.md) ----------
function buildSpec() {
  const d = disp();
  const n = norm(d);
  const risk = $('risk').checked;
  const rr = num('riskRatio');
  return {
    schema: REQUEST_SCHEMA,
    created_at: new Date().toISOString(),
    command: { ...state.command },
    maneuver: {
      displacement_m: d,
      distance_m: +n.toFixed(4),
      direction_unit: n > 0 ? d.map((c) => +(c / n).toFixed(4)) : null,
    },
    controller: { type: state.controller, label: controllers[state.controller]?.label ?? null },
    payload: { cable_length_nominal_m: num('lNom'), cable_length_actual_m: num('lAct'), mass_kg: num('mass') },
    risk_estimation: {
      enabled: risk,
      method: risk ? 'monte_carlo' : null,
      samples: risk ? num('samples') : null,
      max_risk_ratio: risk && rr != null ? rr / 100 : null,
      distributions: risk ? {
        cable_length_m: { type: 'uniform', min: num('lMin'), max: num('lMax') },
        mass_kg: { type: 'uniform', min: num('mMin'), max: num('mMax') },
      } : null,
    },
    requested_outputs: ['recommendation', 'swing_range', ...(risk ? ['risk'] : []), 'shaper'],
    verification: state.verify ? {
      method: state.verify.method,
      fields: Object.fromEntries(state.verify.fields.map((f) => [f.key, f.status])),
      defaulted: state.verify.defaulted,
      operator_answered: [...state.answered],
    } : null,
  };
}

function missing() {
  const m = [];
  if (!(norm(disp()) > 0)) m.push('displacement');
  if (!state.controller) m.push('controller');
  if (state.asks.size) m.push(`your answer (${[...state.asks].map((k) => FIELD_LABEL[k] ?? k).join(', ')})`);
  return m;
}

function render() {
  const d = disp();
  const n = norm(d);
  $('dispSummary').textContent = n > 0
    ? `|d| = ${fmt(n)} m, direction (${d.map((c) => fmt(c / n)).join(', ')})`
    : 'Enter at least one axis.';
  setSeg('controller', controllers[state.controller]?.tier === 'main' ? state.controller : null);
  for (const b of $('controller').querySelectorAll('button')) b.classList.toggle('assumed', state.assumed && b.classList.contains('on'));
  $('advanced').value = controllers[state.controller]?.tier === 'advanced' ? state.controller : '';
  const c = controllers[state.controller];
  const ask = state.asks.has('controller') && state.verify?.fields.find((f) => f.key === 'controller');
  $('ctrlDetail').textContent = !c ? 'Not in the command. Choose one before sending.'
    : ask ? `Check: ${ask.why}.`
    : state.assumed ? 'Safe default: the command did not name a shaper type even on the second read, so the robust shaper (widest tolerance) is used. Choose another if you meant one.'
    : state.changedFrom?.length ? `You changed your mind in the command, so the last choice was used (earlier: ${state.changedFrom.map((id) => controllers[id]?.label ?? id).join(', ')}).`
    : `${c.label}: ${c.detail}`;
  $('ctrlDetail').classList.toggle('assumed', Boolean(c && state.assumed));
  $('optional').classList.toggle('risk-on', $('risk').checked);

  const miss = missing();
  for (const f of document.querySelectorAll('.field[data-key]')) f.classList.toggle('missing', miss.includes(f.dataset.key));
  $('spec').textContent = JSON.stringify(buildSpec(), null, 2);
  $('specState').textContent = miss.length ? `missing: ${miss.join(', ')}` : 'ready';
  $('specState').className = miss.length ? 'warn' : 'ok';
  $('send').disabled = miss.length > 0;
  drawScene();
}

// ---------- 3D view (src/scene3d.js) ----------
let scene;
function drawScene() {
  scene?.update({
    d: disp(),
    L: num('lAct') ?? num('lNom') ?? 1,
    label: esc(controllers[state.controller]?.label ?? 'controller ?'),
  });
}

// ---------- double encoding: colour the words that produced each parameter ----------
// Spans come from the rules parser (instant, runs in the browser), so the colours follow the
// text as it is typed or dictated. With the Claude or local parser the values may come from a
// model, but the phrases they refer to are the same words.
function highlight() {
  const ta = $('cmd');
  const text = ta.value;
  ta.style.height = 'auto';
  ta.style.height = `${ta.scrollHeight + 3}px`; // grow with the text: no inner scroll, so the colour layer stays aligned
  const spans = parseWithRules(text).spans ?? [];
  let html = '';
  let at = 0;
  for (const sp of spans) {
    if (sp.s < at) continue;
    html += esc(text.slice(at, sp.s)) + `<mark class="k-${sp.kind}" data-kind="${sp.kind}">${esc(text.slice(sp.s, sp.e))}</mark>`;
    at = sp.e;
  }
  $('cmdBack').innerHTML = html + esc(text.slice(at)) + '\n';
  for (const q of document.querySelectorAll('q.src')) {
    const words = spans.filter((sp) => sp.kind === q.dataset.for).map((sp) => text.slice(sp.s, sp.e));
    q.textContent = words.join(' … ');
  }
}

// ---------- self-check panel ----------
const FIELD_LABEL = { dx_m: 'Δx', dy_m: 'Δy', dz_m: 'Δz', displacement: 'move', controller: 'controller', max_risk_ratio: 'risk limit', cable_length_m: 'cable length', payload_mass_kg: 'payload mass' };
const STATUS_TEXT = { confirmed: 'Confirmed', recovered: 'Found on 2nd read', defaulted: 'Safe default', ask: 'Your call', nominal: 'Nominal value' };
function showVal(f, v) {
  if (v == null || v === 'keep') return '—';
  if (f.key === 'controller') return controllers[v]?.label ?? v;
  if (f.unit === 'ratio') return `${+(v * 100).toFixed(3)} %`;
  return `${+(+v).toFixed(3)} ${f.unit ?? ''}`;
}
function renderChecks() {
  const v = state.verify;
  const box = $('checks');
  if (!v) { box.hidden = true; return; }
  const open = state.asks.size;
  const defaults = v.defaulted.length;
  const head = open ? `<b>${open} question${open > 1 ? 's' : ''} for you</b> before anything is sent. Answer in the amber fields, or keep the suggested value.`
    : state.answered.length ? `<b>All questions answered</b> (${state.answered.map((k) => FIELD_LABEL[k] ?? k).join(', ')}).${defaults ? ' Safe defaults are still filled in where dashed.' : ''} Review and send.`
    : defaults ? '<b>Ready with safe defaults.</b> Where the command stayed unclear after two reads, the lowest-risk value was filled in (dashed). Review before sending.'
    : '<b>Both checks passed.</b> Every required value was found in what was said.';
  const rows = v.fields.filter((f) => f.status !== 'nominal').map((f) => {
    const answered = state.answered.includes(f.key);
    const st = answered ? 'answered' : f.status;
    const p2 = !f.pass2 ? '<span class="dim">not needed</span>'
      : f.pass2.found ? `${esc(showVal(f, f.pass2.value))}${f.pass2.evidence ? ` <span class="dim">“${esc(f.pass2.evidence)}”</span>` : ''}`
      : `<span class="dim">${esc(f.pass2.why ?? 'nothing found')}</span>`;
    const keep = f.status === 'ask' && !answered && f.suggest != null
      ? ` <button type="button" class="keep" data-keep="${f.key}">Keep ${esc(f.suggest === 'keep' ? 'as is' : showVal(f, f.suggest))}</button>` : '';
    return `<tr class="st-${st}">
      <th>${esc(f.label)}</th>
      <td>${esc(showVal(f, f.pass1))}</td>
      <td>${f.check === 'ok' ? '<span class="okmark">ok</span>' : `<span class="flag">${esc(f.check)}</span> <span class="dim">${esc(f.checkWhy)}</span>`}</td>
      <td>${p2}</td>
      <td><span class="chip-st">${answered ? 'Answered' : STATUS_TEXT[f.status]}</span> ${f.why && !answered ? `<span class="dim">${esc(f.why)}</span>` : ''}${keep}</td></tr>`;
  }).join('');
  box.innerHTML = `<p class="checks-head st-${open ? 'ask' : defaults && !state.answered.length ? 'defaulted' : 'confirmed'}">Self-check (two passes): ${head}</p>
    <table><thead><tr><th>Input</th><th>1st read</th><th>Check</th><th>2nd read of the transcript</th><th>Decision</th></tr></thead><tbody>${rows}</tbody></table>`;
  box.hidden = false;
}
function answer(key) {
  if (!state.asks.has(key)) return;
  state.asks.delete(key);
  state.answered.push(key);
  renderChecks();
}

// ---------- actions ----------
async function parse() {
  const text = $('cmd').value.trim();
  if (!text) return;
  $('parse').disabled = true;
  $('parseMeta').textContent = 'Parsing…';
  try {
    const r = await api('/api/parse', { text, provider: $('provider').value });
    highlight();
    const p = r.parsed;
    // Pass 1 is the parser; the self-check validates it, re-reads the transcript where needed,
    // and fills safe defaults or asks the operator (shared/verify.js).
    const v = verifyCommand(text, p);
    const q = v.params;
    const status = (key) => v.fields.find((f) => f.key === key)?.status;
    state.verify = v;
    state.asks = new Set(v.asks);
    state.answered = [];
    $('dx').value = q.dx_m ?? ''; $('dy').value = q.dy_m ?? ''; $('dz').value = q.dz_m ?? '';
    // defaulted or guessed values get a dashed border, questions an amber one, until the operator edits them
    for (const k of ['dx', 'dy', 'dz']) {
      $(k).classList.toggle('assumed', status(`${k}_m`) === 'defaulted');
      $(k).classList.toggle('needs', status(`${k}_m`) === 'ask');
    }
    state.controller = q.controller;
    state.assumed = ['defaulted', 'ask'].includes(status('controller'));
    state.changedFrom = (p.corrections ?? []).filter((c) => c.field === 'controller').map((c) => c.from);
    $('riskRatio').value = q.max_risk_ratio != null ? +(q.max_risk_ratio * 100).toFixed(3) : '';
    $('riskRatio').classList.toggle('assumed', status('max_risk_ratio') === 'defaulted');
    $('riskRatio').classList.toggle('needs', status('max_risk_ratio') === 'ask');
    state.command = { text, parser: r.parser, model: r.model };
    $('lAct').value = q.cable_length_m ?? '';
    if (q.payload_mass_kg != null) $('mass').value = q.payload_mass_kg;
    $('risk').checked = q.risk_estimation;
    if (q.cable_length_m != null || q.payload_mass_kg != null) $('optional').open = true;
    renderChecks();
    const via = { claude: 'Claude', local: 'local model', rules: 'rules' }[r.parser];
    const fell = r.fallback_errors?.length ? ` · fallback (${esc(r.fallback_errors.join('; '))})` : '';
    $('parseMeta').innerHTML = `Parsed by <b>${via}</b> (${esc(r.model)}) in ${r.ms} ms${fell}${p.notes ? `<br>Note: ${esc(p.notes)}` : ''}`;
    $('result').className = 'empty';
    $('result').textContent = 'Send a request to see the recommendation.';
  } catch (e) {
    $('parseMeta').textContent = `Parse failed: ${e.message}`;
  } finally {
    $('parse').disabled = false;
    render();
  }
}

async function send() {
  $('send').disabled = true;
  $('result').className = 'empty';
  $('result').textContent = 'Computing…';
  try {
    const r = await api('/api/compute', { spec: buildSpec(), compute_url: $('engine').value.trim() || undefined });
    showResult(r);
  } catch (e) {
    $('result').className = 'error';
    $('result').textContent = `Compute failed: ${e.message}`;
  } finally {
    render();
  }
}

function riskBox(risk) {
  const limit = num('riskRatio');
  const ratio = risk.ratio != null ? risk.ratio * 100 : null;
  const verdict = ratio == null || limit == null ? '' : ratio <= limit ? ' · within limit' : ' · <b>exceeds limit</b>';
  return `<div class="risk risk-${esc(risk.level)}">
    Risk: <b>${esc(risk.level)}</b>${ratio != null ? ` · risk ratio <b>${fmt(ratio, 1)}%</b>` : ''}${limit != null ? ` (acceptable ≤ ${fmt(limit)}%)` : ''}${verdict}
    ${risk.note ? `<br><span class="small">${esc(risk.note)}</span>` : ''}</div>`;
}

function showResult(r) {
  const rec = controllers[r.recommended_controller]?.label ?? r.recommended_controller ?? '—';
  const m = r.metrics || {};
  const row = (name, v) => `<tr><td>${name}</td><td>${fmt(v?.mean)}</td><td>${fmt(v?.std)}</td></tr>`;
  const warnings = (r.warnings || []).filter((w) => !(r.mock && w.startsWith('MOCK')));
  $('result').className = '';
  $('result').innerHTML = `
    ${r.mock ? '<div class="mock">MOCK result. No compute engine is connected, so these numbers are placeholders.</div>'
      : `<div class="live">Live result from ${esc(r.engine)}${r.ms ? ` (${r.ms} ms)` : ''}</div>`}
    <div class="rec"><span>Recommended controller</span><strong>${esc(rec)}</strong></div>
    <p class="why">${esc(r.rationale)}</p>
    <table><thead><tr><th>Swing range</th><th>mean (°)</th><th>std (°)</th></tr></thead>
      <tbody>${row('α (in-plane)', m.swing_range_alpha_deg)}${row('β (out-of-plane)', m.swing_range_beta_deg)}</tbody></table>
    ${r.risk ? riskBox(r.risk) : ''}
    ${warnings.map((w) => `<p class="warnline">⚠ ${esc(w)}</p>`).join('')}`;
}

// ---------- wiring ----------
async function init() {
  const health = await api('/api/health').catch(() => null);
  controllers = health?.controllers ?? {};
  for (const [id, c] of Object.entries(controllers)) {
    if (c.tier === 'main') $('controller').insertAdjacentHTML('beforeend', `<button data-v="${id}" type="button"><span class="nm">${esc(c.label)}</span><span class="ds">${esc(c.short ?? '')}</span></button>`);
    else $('advanced').insertAdjacentHTML('beforeend', `<option value="${id}">${esc(c.label)}</option>`);
  }
  if (STANDALONE) {
    $('provider').innerHTML = '<option value="rules">Rules (offline, instant)</option>';
    $('engine').disabled = true;
    $('engine').placeholder = 'Static version: connect a compute engine in the full version (MOCK here)';
  }
  const pills = !health ? ['<span class="pill off">API offline</span>']
    : health.standalone ? ['<span class="pill neutral">Static version: rules parser, mock engine</span>']
    : [
      `<span class="pill ${health.claude ? 'ok' : 'off'}">Claude: ${health.claude ? 'ready' : 'no key'}</span>`,
      `<span class="pill ${health.local_up ? 'ok' : 'off'}" title="${esc(health.local_model)}">Local model: ${health.local_up ? 'ready' : 'offline'}</span>`,
      '<span class="pill ok">Rules: ready</span>',
      `<span class="pill ${health.compute_url ? 'ok' : 'off'}">Engine: ${health.compute_url ? 'connected' : 'mock'}</span>`,
    ];
  $('status').innerHTML = pills.join('');
  if (health?.compute_url) $('engine').placeholder = health.compute_url;

  scene = createScene($('scene'));
  $('scene').addEventListener('pointerdown', () => { for (const b of $('views').querySelectorAll('button')) b.classList.remove('on'); });
  $('views').onclick = (e) => {
    const v = e.target.dataset.view;
    if (!v) return;
    scene.setView(v);
    for (const b of $('views').querySelectorAll('button')) b.classList.toggle('on', b === e.target);
  };

  setupVoice();

  for (const ex of EXAMPLES) {
    const b = document.createElement('button');
    b.className = 'chip'; b.textContent = ex;
    b.onclick = () => { $('cmd').value = ex; parse(); };
    $('examples').append(b);
  }
  $('controller').onclick = (e) => {
    const b = e.target.closest('button[data-v]');
    if (b) { state.controller = b.dataset.v; state.assumed = false; state.changedFrom = []; answer('controller'); render(); }
  };
  $('advanced').onchange = (e) => { if (e.target.value) { state.controller = e.target.value; state.assumed = false; state.changedFrom = []; answer('controller'); } render(); };
  // editing a value answers the self-check question about it
  const answers = { dx: ['dx_m', 'displacement'], dy: ['dy_m', 'displacement'], dz: ['dz_m', 'displacement'], riskRatio: ['max_risk_ratio'], lAct: ['cable_length_m'], mass: ['payload_mass_kg'] };
  for (const [id, keys] of Object.entries(answers)) {
    $(id).addEventListener('input', (e) => { e.target.classList.remove('assumed', 'needs'); keys.forEach(answer); });
  }
  $('checks').onclick = (e) => {
    const k = e.target.closest('button[data-keep]')?.dataset.keep;
    if (!k) return;
    for (const id of Object.keys(answers)) if (answers[id][0] === k) $(id).classList.remove('needs');
    answer(k);
    render();
  };
  for (const id of ['dx', 'dy', 'dz', 'riskRatio', 'risk', 'samples', 'lNom', 'lAct', 'mass', 'lMin', 'lMax', 'mMin', 'mMax']) $(id).addEventListener('input', render);
  $('cmd').addEventListener('input', highlight);
  window.addEventListener('resize', highlight);
  $('cmd').addEventListener('scroll', () => { $('cmdBack').scrollTop = $('cmd').scrollTop; });
  for (const row of document.querySelectorAll('[data-kind]')) {
    row.addEventListener('mouseenter', () => { $('cmdBack').dataset.focus = row.dataset.kind; });
    row.addEventListener('mouseleave', () => { delete $('cmdBack').dataset.focus; });
  }
  $('parse').onclick = parse;
  $('cmd').onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); parse(); } };
  $('send').onclick = send;
  $('copy').onclick = async () => {
    await navigator.clipboard.writeText($('spec').textContent);
    $('copy').textContent = 'Copied';
    setTimeout(() => { $('copy').textContent = 'Copy JSON'; }, 1200);
  };
  render();
  highlight();
  parse();
}
// ---------- voice input (src/voice.js) ----------
const VOICE_ERRORS = {
  'not_granted': 'Microphone or dictation permission was refused.',
  'not-allowed': 'Microphone permission was refused. Allow it in the address bar and try again.',
  'no-speech': 'No speech heard. Try again.',
  'unavailable': 'Dictation is not available for this account or browser.',
  'network': 'Speech service unreachable.',
};
async function setupVoice() {
  let heard = false;
  let voice = null;
  const meta = (t, cls = '') => { $('voiceMeta').textContent = t; $('voiceMeta').className = `meta ${cls}`; };
  voice = await createVoice({
    onText(text, final) {
      heard = heard || Boolean(text);
      $('cmd').value = text;
      $('cmd').classList.toggle('partial', !final);
      highlight();
    },
    onState(st, reason, info) {
      if (st === 'loading') { // download or start-up of the speech model; recording may already be running
        meta(reason.text, 'busy');
        $('voiceBar').hidden = false;
        $('voiceBar').value = reason.pct;
        return;
      }
      $('voiceBar').hidden = true;
      const on = st === 'listening';
      $('mic').classList.toggle('on', on);
      $('mic').classList.toggle('work', st === 'transcribing');
      $('micLabel').textContent = on ? 'Stop' : st === 'transcribing' ? 'Writing…' : 'Speak';
      if (on) { meta(`Listening. Press Stop when you are done. (${voice?.label ?? ''})`); return; }
      if (st === 'transcribing') { meta('Transcribing…', 'busy'); return; }
      $('cmd').classList.remove('partial');
      if (reason === 'model-error') meta(`Speech model error: ${info?.message ?? ''}`, 'err');
      else if (VOICE_ERRORS[reason]) meta(VOICE_ERRORS[reason], 'err');
      else meta(`Voice: ${voice?.label ?? ''}${info?.ms ? ` · transcribed in ${(info.ms / 1000).toFixed(1)} s` : ''}`);
      if (heard && $('cmd').value.trim()) { heard = false; parse(); }
    },
  });
  if (!voice) { meta('Voice input is not supported in this browser. Use Chrome or Edge.'); return; }
  $('mic').hidden = false;
  meta(`Voice: ${voice.label}`);
  if (voice.models) {
    const sel = $('sttModel');
    for (const m of voice.models) {
      sel.insertAdjacentHTML('beforeend', `<option value="${m.id}"${m.disabled ? ' disabled' : ''}>${esc(m.label)}${m.disabled ? ' (needs WebGPU)' : ''}</option>`);
    }
    sel.value = voice.model;
    sel.onchange = () => { voice.setModel(sel.value); meta(`Voice: ${voice.label}. Downloads on first use.`); };
    $('sttWrap').hidden = false;
  }
  $('mic').onclick = () => {
    if (voice.active()) { voice.stop(); return; }
    if ($('mic').classList.contains('work')) return;
    heard = false;
    $('cmd').value = '';
    highlight();
    voice.start(); // must run synchronously inside the click
  };
}

init();
