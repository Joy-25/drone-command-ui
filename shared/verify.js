// Two-pass self-check of the extracted parameters (runs in the browser and in Node).
//
// Pass 1 is whatever parser produced the parameters (rules, Claude or the local model).
// Then, for every required input:
//   1. CHECK the value against the input requirements and against the transcript itself:
//      missing, flagged by the parser, not supported by any word in the transcript,
//      outside the allowed range, or contradicted by what was said.
//   2. If there is a problem, RE-READ the transcript with a second, independent extractor
//      (different code from the parser: window search around the key words, homophones
//      that speech recognition produces, numbers in words, other units).
//   3. Decide:
//        confirmed  - the check passed, or the second read agrees and clears the concern
//        recovered  - the first read missed it; the second read found a clean value
//        defaulted  - still unclear after two reads, and a safe default exists (lowest risk)
//        ask        - still unclear and no safe default, or the two reads disagree:
//                     the operator must answer before anything is sent (mixed initiative)
//        nominal    - not stated and not required; the nominal value is used
//
// SAFE_DEFAULTS and LIMITS are provisional demo values, to be agreed with the control team.

import { NUM, wordsToNumber } from './rules.js';

export const SAFE_DEFAULTS = {
  controller: 'robust',  // widest tolerance to cable-length error
  max_risk_ratio: 0.01,  // strictest acceptable risk ratio offered (1 %)
};
export const LIMITS = {
  max_distance_m: 30,       // a longer move must be confirmed
  cable_m: [0.2, 1.8],      // range used in the Monte Carlo study
  mass_kg: [0.2, 1.0],
  max_risk_ratio: 0.2,      // accepting more than 20 % risk must be confirmed
};

const LEN = { m: 1, meter: 1, meters: 1, metre: 1, metres: 1, cm: 0.01, centimeters: 0.01, centimetres: 0.01, km: 1000, ft: 0.3048, feet: 0.3048, foot: 0.3048 };
const TIME = /^(?:minutes?|mins?|seconds?|secs?)$/;
const MASS = { kg: 1, kilogram: 1, kilograms: 1, kilo: 1, kilos: 1, g: 0.001, gram: 0.001, grams: 0.001, lb: 0.4536, lbs: 0.4536, pound: 0.4536, pounds: 0.4536 };
const UNIT_RE = '(km|cm|centimet(?:er|re)s?|met(?:er|re)s?|m|ft|feet|foot|minutes?|mins?|seconds?|secs?|kilograms?|kilos?|kg|grams?|g|lbs?|pounds?|%|percent)';
const NUM_UNIT = new RegExp(`(?:\\b(negative|minus)\\s+|(?<![a-z0-9])(-)\\s?)?${NUM}(?![a-z])(?:\\s*${UNIT_RE}(?![a-z]))?`, 'g');

// Lower case and undo what speech recognition typically writes for our key words.
export function normalize(t) {
  return ` ${String(t).toLowerCase()} `
    .replace(/[’`]/g, "'")
    .replace(/\b(?:shak(?:er|ing)|shipper|shapper|shape\s+her)\b/g, 'shaper')
    .replace(/\b(?:row\s?bust|robost|robus|rebust)\b/g, 'robust')
    .replace(/\bg\.?\s+s\.?\s+a\b\.?|\bg\.s\.a\b\.?/g, 'gsa')
    .replace(/\b(?:mini\s+max|mini-max)\b/g, 'minimax')
    .replace(/\b(in|on|along|the|positive|negative|minus)\s+ex\b/g, '$1 x')
    .replace(/\bwhy(?=[- ]?(?:axis|direction))/g, 'y')
    .replace(/\b(?:zee|zed)\b/g, 'z')
    .replace(/\s+/g, ' ');
}

// Every number in the text, with its unit (if any) and sign.
function numbers(t) {
  return [...t.matchAll(NUM_UNIT)].map((m) => ({
    v: wordsToNumber(m[3]) * (m[1] || m[2] ? -1 : 1),
    unit: m[4] ?? null,
    s: m.index,
    e: m.index + m[0].length,
    text: m[0].trim(),
  }));
}
const near = (a, b, tol = 1e-6) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(a), Math.abs(b));
const lengthM = (n) => (n.unit && LEN[n.unit] != null ? n.v * LEN[n.unit] : null);

// ---------- independent re-readers (pass 2) ----------
const AXIS_WORDS = {
  x: [[/(?:\b(positive|negative|minus)\s+)?\bx\b(?:[- ]?(?:axis|direction))?/g, 1], [/\bforwards?\b/g, 1], [/\b(?:backwards?|back)\b/g, -1]],
  y: [[/(?:\b(positive|negative|minus)\s+)?\by\b(?:[- ]?(?:axis|direction))?/g, 1], [/\bleft\b/g, 1], [/\bright\b/g, -1]],
  z: [[/(?:\b(positive|negative|minus)\s+)?\bz\b(?:[- ]?(?:axis|direction))?/g, 1], [/\b(?:up|upward|ascend|climb|rise)\b/g, 1], [/\b(?:down|downward|descend|lower)\b/g, -1]],
};
function axisMentions(t, axis) {
  const out = [];
  for (const [re, sign] of AXIS_WORDS[axis]) {
    for (const m of t.matchAll(re)) out.push({ s: m.index, e: m.index + m[0].length, sign: m[1] === 'negative' || m[1] === 'minus' ? -sign : sign, word: m[0].trim() });
  }
  return out;
}

function rereadAxis(t, axis) {
  const mentions = axisMentions(t, axis);
  const others = ['x', 'y', 'z'].filter((a) => a !== axis).flatMap((a) => axisMentions(t, a));
  const gapTo = (n, ms) => Math.min(Infinity, ...ms.map((mn) => (n.s >= mn.e ? n.s - mn.e : mn.s >= n.e ? mn.s - n.e : 0)));
  if (!mentions.length) return { found: false, why: `no word for ${axis} in the transcript` };
  const nums = numbers(t).filter((n) => !n.unit || LEN[n.unit] != null || TIME.test(n.unit));
  let best = null;
  for (const mn of mentions) {
    for (const n of nums) {
      const gap = n.s >= mn.e ? n.s - mn.e : mn.s >= n.e ? mn.s - n.e : 0;
      if (gap > 45 || gapTo(n, others) < gap) continue; // that number belongs to another axis
      if (!best || gap < best.gap) best = { n, mn, gap };
    }
  }
  if (!best) return { found: false, why: `"${mentions[0].word}" is said but no number near it` };
  const { n, mn } = best;
  const issue = !n.unit ? `"${n.text}" has no unit; read as metres`
    : TIME.test(n.unit) ? `"${n.text}" is a time, not a distance; read as metres`
    : null;
  const value = mn.sign * (n.unit && LEN[n.unit] != null ? n.v * LEN[n.unit] : n.v);
  return { found: true, value: +value.toFixed(6), issue, evidence: `${mn.word} … ${n.text}` };
}

const CTRL_WORDS = [
  [/shapley/g, 'gsa_shapley'],
  [/\bgsa\b|global[- ]sensitiv\w*/g, 'gsa'],
  [/\bminimax\b/g, 'minimax'],
  [/non[- ]?robust|not\s+(?:the\s+)?robust|\bnominal\b|\bzv\b(?!d)/g, 'nonrobust'],
  [/\bno\s+(?:input\s+)?shap\w*|without\s+(?:an?\s+)?(?:input\s+)?shap\w*|\bunshaped\b|\bno\s+shaping\b|\bp-?pid\s+only\b|\bbaseline\b/g, 'unshaped'],
  [/\brobust\b|\bzvd\b/g, 'robust'],
];
function rereadController(t) {
  const hits = [];
  const taken = (s, e) => hits.some((h) => s < h.e && e > h.s);
  for (const [re, id] of CTRL_WORDS) {
    for (const m of t.matchAll(re)) {
      const s = m.index; const e = s + m[0].length;
      if (taken(s, e)) continue;
      const before = t.slice(Math.max(0, s - 22), s);
      const negated = id !== 'unshaped' && id !== 'nonrobust' && /\b(?:not|don't|do not|never|no|without)\s+(?:use\s+|the\s+|a\s+|an\s+)*$/.test(before);
      hits.push({ id, s, e, negated, word: m[0] });
    }
  }
  hits.sort((a, b) => a.s - b.s);
  const generic = /\bshap\w*/.test(t);
  const live = hits.filter((h) => !h.negated);
  if (!live.length) {
    return { found: false, generic, negated: hits.some((h) => h.negated), why: hits.length ? `"${hits[0].word}" is negated` : generic ? 'a shaper is asked for but no type is named' : 'no controller is named' };
  }
  const last = live.at(-1);
  return { found: true, value: last.id, evidence: last.word, changed: live.some((h) => h.id !== last.id), negated: hits.some((h) => h.negated) };
}

function rereadRisk(t) {
  const nums = numbers(t);
  const riskWords = [...t.matchAll(/\brisk\w*|\bprobab\w*|\bchance\b|\bsafe\w*/g)].map((m) => m.index);
  const cands = nums.filter((n) => n.unit === '%' || n.unit === 'percent' ||
    (!n.unit && riskWords.some((r) => Math.abs(r - n.s) <= 30)));
  if (!cands.length) return { found: false, why: riskWords.length ? 'risk is mentioned but no number for it' : 'no risk limit is said' };
  const dist = (n) => (riskWords.length ? Math.min(...riskWords.map((r) => Math.abs(r - n.s))) : 99);
  const n = cands.sort((a, b) => dist(a) - dist(b))[0];
  const v = n.unit === '%' || n.unit === 'percent' || n.v > 1 ? n.v / 100 : n.v;
  return { found: true, value: +v.toFixed(6), evidence: n.text };
}

function rereadNear(t, keyRe, conv) {
  const keys = [...t.matchAll(keyRe)].map((m) => ({ s: m.index, e: m.index + m[0].length }));
  const nums = numbers(t).map((n) => ({ ...n, val: conv(n) })).filter((n) => n.val != null);
  if (!nums.length) return { found: false, why: 'no number with a matching unit' };
  let best = null;
  for (const n of nums) {
    const gap = keys.length ? Math.min(...keys.map((k) => (n.s >= k.e ? n.s - k.e : k.s >= n.e ? k.s - n.e : 0))) : 0;
    if (keys.length && gap > 35) continue;
    if (!best || gap < best.gap) best = { n, gap };
  }
  if (!best) return { found: false, why: 'no number near the key word' };
  return { found: true, value: +best.n.val.toFixed(6), evidence: best.n.text };
}
const CABLE_RE = /\b(?:cable|rope|tether|string|line|sling)\b/g;
const MASS_RE = /\b(?:payload|mass|weigh\w*|load|package)\b/g;
const rereadCable = (t) => rereadNear(t, CABLE_RE, (n) => lengthM(n));
const rereadMass = (t) => rereadNear(t, MASS_RE, (n) => (n.unit && MASS[n.unit] != null ? n.v * MASS[n.unit] : null));

// ---------- the check + decide loop ----------
const bad = (v) => v == null || Number.isNaN(v);

export function verifyCommand(transcript, parsed) {
  const t = normalize(transcript);
  const nums = numbers(t);
  const saidLength = (v) => nums.some((n) => {
    const m = lengthM(n);
    return (m != null && near(Math.abs(m), Math.abs(v))) || ((!n.unit || TIME.test(n.unit)) && near(Math.abs(n.v), Math.abs(v)));
  });
  const assumed = new Set(parsed.assumed ?? []);
  const missingFlag = new Set(parsed.missing ?? []);
  const fields = [];
  const params = { ...parsed };

  const decide = (f) => { fields.push(f); return f; };

  // --- displacement, per axis ---
  for (const axis of ['x', 'y', 'z']) {
    const key = `d${axis}_m`;
    const v1 = parsed[key];
    const mentioned = axisMentions(t, axis).length > 0;
    if (!mentioned && (bad(v1) || v1 === 0)) continue; // axis not part of the command
    const concerns = [];
    if (bad(v1)) concerns.push(missingFlag.has(key) ? 'the parser heard the axis but no distance' : `${axis} is said but no distance was read`);
    else {
      if (!mentioned) concerns.push(`a value was read but ${axis} is not said`);
      if (!saidLength(v1)) concerns.push(`${Math.abs(v1)} m does not match any number said`);
      if (assumed.has(key)) concerns.push('the parser marked it as a guess');
    }
    const f = { key, label: `Δ${axis}`, pass1: bad(v1) ? null : v1, unit: 'm', check: concerns.length ? (bad(v1) ? 'missing' : 'concern') : 'ok', checkWhy: concerns.join('; ') };
    if (!concerns.length) { decide({ ...f, status: 'confirmed', final: v1 }); continue; }
    const r = rereadAxis(t, axis);
    f.pass2 = r;
    if (!r.found) decide({ ...f, status: 'ask', final: bad(v1) ? null : v1, why: `second read: ${r.why}. A distance has no safe default` });
    else if (r.issue) decide({ ...f, status: 'ask', final: r.value, suggest: r.value, why: `second read: ${r.issue}. Confirm the distance` });
    else if (bad(v1)) decide({ ...f, status: 'recovered', final: r.value, why: `second read found ${r.evidence}` });
    else if (near(r.value, v1)) decide({ ...f, status: 'confirmed', final: v1, why: `second read agrees (${r.evidence})` });
    else decide({ ...f, status: 'ask', final: v1, suggest: r.value, why: `the two reads disagree: ${v1} m vs ${r.value} m` });
    params[key] = fields.at(-1).final;
  }

  // --- the move as a whole ---
  const d = ['x', 'y', 'z'].map((a) => params[`d${a}_m`] ?? 0);
  const dist = Math.hypot(...d);
  // every distance said must end up somewhere: on an axis or as the cable length
  const placed = [...d, parsed.cable_length_m].filter((v) => !bad(v) && v !== 0).map(Math.abs);
  const unplaced = nums.filter((n) => n.unit && (LEN[n.unit] != null || TIME.test(n.unit)))
    .filter((n) => { const m = lengthM(n) ?? n.v; return !placed.some((p) => near(p, Math.abs(m))); });
  if (unplaced.length) {
    decide({ key: 'displacement', label: 'unplaced', pass1: null, check: 'concern', checkWhy: `"${unplaced.map((n) => n.text).join('", "')}" was said but is not on any axis`, pass2: { found: false }, status: 'ask', final: null, why: `could not tell which axis "${unplaced[0].text}" belongs to${TIME.test(unplaced[0].unit) ? ' (and it is a time, not a distance)' : ''}. Enter it on the right axis, or confirm it is not part of the move`, suggest: 'keep' });
  } else if (!(dist > 0) && !fields.some((f) => f.key.startsWith('d') && f.status === 'ask')) {
    decide({ key: 'displacement', label: 'move', pass1: null, check: 'missing', checkWhy: 'no movement was read', pass2: { found: false }, status: 'ask', final: null, why: 'no axis and distance in the command. Where should it go?' });
  } else if (dist > LIMITS.max_distance_m) {
    decide({ key: 'displacement', label: '|move|', pass1: +dist.toFixed(2), unit: 'm', check: 'concern', checkWhy: `longer than ${LIMITS.max_distance_m} m`, status: 'ask', final: +dist.toFixed(2), suggest: 'keep', why: `a ${dist.toFixed(1)} m move is above the ${LIMITS.max_distance_m} m limit. Confirm it` });
  }

  // --- controller ---
  {
    const v1 = parsed.controller ?? null;
    const concerns = [];
    if (!v1) concerns.push('no controller was read');
    else {
      if (assumed.has('controller')) concerns.push('the command names no shaper type');
      if ((parsed.corrections ?? []).some((c) => c.field === 'controller')) concerns.push('the speaker changed their mind');
      if (!/\bshap\w*|robust|\bgsa\b|minimax|shapley|nominal|\bzvd?\b|unshaped|p-?pid|baseline|global[- ]sensitiv/.test(t)) concerns.push('no controller word in the transcript');
    }
    const f = { key: 'controller', label: 'controller', pass1: v1, check: concerns.length ? (v1 ? 'concern' : 'missing') : 'ok', checkWhy: concerns.join('; ') };
    if (!concerns.length) decide({ ...f, status: 'confirmed', final: v1 });
    else {
      const r = rereadController(t);
      f.pass2 = r;
      if (r.found && r.negated) decide({ ...f, status: 'ask', final: SAFE_DEFAULTS.controller, suggest: SAFE_DEFAULTS.controller, why: 'the command says not to use a shaper type; the robust shaper is filled in until you choose' });
      else if (r.found && (!v1 || assumed.has('controller'))) decide({ ...f, status: 'recovered', final: r.value, why: `second read found "${r.evidence}"` });
      else if (r.found && r.value === v1) decide({ ...f, status: 'confirmed', final: v1, why: `second read agrees: the last one said is "${r.evidence}"` });
      else if (r.found) decide({ ...f, status: 'ask', final: SAFE_DEFAULTS.controller, suggest: SAFE_DEFAULTS.controller, why: `the two reads disagree (${v1} vs ${r.value}); the robust shaper is filled in until you choose` });
      else decide({ ...f, status: 'defaulted', final: SAFE_DEFAULTS.controller, why: `second read: ${r.why}. Safe default: robust shaper` });
    }
    params.controller = fields.at(-1).final;
  }

  // --- risk limit (required: the default is the lowest risk) ---
  {
    const v1 = bad(parsed.max_risk_ratio) ? null : parsed.max_risk_ratio;
    const concerns = [];
    if (v1 == null) concerns.push('no risk limit was read');
    else {
      if (!nums.some((n) => near(n.v, v1) || near(n.v / 100, v1))) concerns.push(`${+(v1 * 100).toFixed(3)} % does not match any number said`);
      if (v1 > LIMITS.max_risk_ratio) concerns.push(`above ${LIMITS.max_risk_ratio * 100} %`);
    }
    const f = { key: 'max_risk_ratio', label: 'risk limit', pass1: v1, unit: 'ratio', check: concerns.length ? (v1 == null ? 'missing' : 'concern') : 'ok', checkWhy: concerns.join('; ') };
    if (!concerns.length) decide({ ...f, status: 'confirmed', final: v1 });
    else {
      const r = rereadRisk(t);
      f.pass2 = r;
      if (!r.found) decide({ ...f, status: 'defaulted', final: SAFE_DEFAULTS.max_risk_ratio, why: `second read: ${r.why}. Safe default: the lowest risk limit (${SAFE_DEFAULTS.max_risk_ratio * 100} %)` });
      else if (r.value > LIMITS.max_risk_ratio) decide({ ...f, status: 'ask', final: r.value, suggest: r.value, why: `${r.value * 100} % is above the ${LIMITS.max_risk_ratio * 100} % limit. Confirm it` });
      else if (v1 == null) decide({ ...f, status: 'recovered', final: r.value, why: `second read found "${r.evidence}"` });
      else if (near(r.value, v1)) decide({ ...f, status: 'confirmed', final: v1, why: `second read agrees ("${r.evidence}")` });
      else decide({ ...f, status: 'ask', final: Math.min(v1, r.value), suggest: Math.min(v1, r.value), why: `the two reads disagree (${v1 * 100} % vs ${r.value * 100} %); the lower one is filled in` });
    }
    params.max_risk_ratio = fields.at(-1).final;
    params.risk_estimation = true;
  }

  // --- cable length and payload mass (optional; nominal values when not said) ---
  for (const [key, label, re, reread, [lo, hi], unit] of [
    ['cable_length_m', 'cable length', CABLE_RE, rereadCable, LIMITS.cable_m, 'm'],
    ['payload_mass_kg', 'payload mass', MASS_RE, rereadMass, LIMITS.mass_kg, 'kg'],
  ]) {
    const v1 = bad(parsed[key]) ? null : parsed[key];
    re.lastIndex = 0;
    const mentioned = re.test(t) && (key === 'cable_length_m' || nums.some((n) => n.unit && MASS[n.unit] != null));
    if (v1 == null && !mentioned) { decide({ key, label, pass1: null, unit, check: 'ok', status: 'nominal', final: null, why: 'not said; the nominal value is used' }); continue; }
    const concerns = [];
    if (v1 == null) concerns.push(`${label} is mentioned but no value was read`);
    else if (v1 < lo || v1 > hi) concerns.push(`outside ${lo}–${hi} ${unit}`);
    const f = { key, label, pass1: v1, unit, check: concerns.length ? (v1 == null ? 'missing' : 'concern') : 'ok', checkWhy: concerns.join('; ') };
    if (!concerns.length) { decide({ ...f, status: 'confirmed', final: v1 }); continue; }
    const r = reread(t);
    f.pass2 = r;
    const val = r.found ? r.value : v1;
    if (r.found && (val < lo || val > hi)) decide({ ...f, status: 'ask', final: val, suggest: val, why: `${val} ${unit} is outside the studied range ${lo}–${hi} ${unit}. Confirm it` });
    else if (r.found && v1 == null) decide({ ...f, status: 'recovered', final: val, why: `second read found "${r.evidence}"` });
    else if (r.found) decide({ ...f, status: near(val, v1) ? 'confirmed' : 'ask', final: val, suggest: val, why: near(val, v1) ? 'second read agrees' : `the two reads disagree (${v1} vs ${val})` });
    else decide({ ...f, status: 'ask', final: null, why: `second read: ${r.why}. Enter the value` });
    params[key] = fields.at(-1).final;
  }

  const asks = fields.filter((f) => f.status === 'ask');
  const defaults = fields.filter((f) => f.status === 'defaulted');
  return {
    method: 'two-pass-v1',
    overall: asks.length ? 'ask' : defaults.length ? 'defaults' : 'ready',
    fields,
    params,
    asks: asks.map((f) => f.key),
    defaulted: defaults.map((f) => f.key),
  };
}
