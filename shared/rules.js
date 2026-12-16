// Rule-based command parser. No dependencies, so it runs in Node (server) and in the browser (hosted demo).

const UNIT = { m: 1, meter: 1, meters: 1, metre: 1, metres: 1, cm: 0.01, km: 1000, ft: 0.3048, feet: 0.3048, foot: 0.3048 };
// A number in digits ("12", "2.5") or in words, as dictation writes it ("five", "twenty-five", "two point five").
const SMALL = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const W1 = `(?:${Object.keys(SMALL).join('|')})`;
const WN = `(?:a\\s+hundred|(?:${Object.keys(TENS).join('|')})(?:[-\\s]${W1})?|${W1}(?:\\s+hundred)?|half(?:\\s+a)?)(?:\\s+point(?:\\s+${W1})+)?(?:\\s+and\\s+a\\s+half)?`;
export const NUM = `(\\d+(?:\\.\\d+)?|\\b${WN})`;
export function wordsToNumber(str) {
  if (/^\d/.test(str)) return +str;
  let t = str.replace(/-/g, ' ').split(/\s+/);
  let v = 0; let frac = ''; let inFrac = false; let half = false;
  for (let i = 0; i < t.length; i++) {
    const w = t[i];
    if (w === 'point') { inFrac = true; continue; }
    if (w === 'and' && t[i + 1] === 'a' && t[i + 2] === 'half') { half = true; break; }
    if (inFrac) { frac += String(SMALL[w] ?? ''); continue; }
    if (w === 'half') { v += 0.5; continue; }
    if (w === 'a') { if (t[i + 1] === 'hundred') v += 1; continue; }
    if (w === 'hundred') { v = (v || 1) * 100; continue; }
    v += SMALL[w] ?? TENS[w] ?? 0;
  }
  return (frac ? +`${v}.${frac}` : v) + (half ? 0.5 : 0);
}
const UNITS = '(km|cm|m|meters?|metres?|ft|feet|foot)\\b';

// out.spans lists where each value came from in the input: [{ kind, s, e }], kind in
// x | y | z | controller | risk | cable | mass. The page colours those words with the
// same colour as the parameter row (double encoding). Positions index into `input`.
export function parseWithRules(input) {
  // lower case, and fix a common dictation slip ("input shaker"); both keep the length
  let text = input.toLowerCase().replace(/\bshaker/g, 'shaper');
  const notes = [];
  const spans = [];
  const out = { dx_m: null, dy_m: null, dz_m: null, controller: null, cable_length_m: null, payload_mass_kg: null, risk_estimation: false, max_risk_ratio: null, notes: '', assumed: [] };
  // Blank a match with spaces of the same length, so later positions stay valid.
  const take = (m, kind) => {
    spans.push({ kind, s: m.index, e: m.index + m[0].length });
    text = text.slice(0, m.index) + ' '.repeat(m[0].length) + text.slice(m.index + m[0].length);
  };

  // Cable length first, then remove it so it is not read as the travel distance.
  const cable = text.match(new RegExp(`(?:cable|rope|tether|string|line|sling)[^.,;\\d]{0,25}${NUM}\\s*${UNITS}`)) ||
    text.match(new RegExp(`${NUM}\\s*${UNITS}\\s*(?:long\\s*)?(?:cable|rope|tether|string|line|sling)`));
  if (cable) { out.cable_length_m = wordsToNumber(cable[1]) * UNIT[cable[2]]; take(cable, 'cable'); }

  const mass = text.match(new RegExp(`${NUM}\\s*(kg|kilograms?|g|grams?)\\b`));
  if (mass) { out.payload_mass_kg = wordsToNumber(mass[1]) * (mass[2].startsWith('k') ? 1 : 0.001); take(mass, 'mass'); }

  // Risk ratio ("risk below 5%", "5% risk", "risk ratio 0.05"): remove it before reading distances.
  const rr = text.match(/risk(?:\s+ratio)?\s*(?:of|below|under|less than|at most|max(?:imum)?|<=?|≤|=|:|is|to)?\s*(\d+(?:\.\d+)?)(?!\s*(?:km|cm|m|ft|feet|meters?|metres?|kg|g)\b)\s*(%|percent)?/) ||
    text.match(/(\d+(?:\.\d+)?)\s*(%|percent)\s*(?:of\s+)?risk/);
  if (rr) {
    const v = +rr[1];
    out.max_risk_ratio = rr[2] || v > 1 ? v / 100 : v;
    take(rr, 'risk');
  }

  // Every "number + unit" is a travel distance; give each one the nearest direction word.
  // "negative 12 meters", "minus 3 m" and "-3 m" all give a negative distance.
  const signBefore = (i) => {
    const m = text.slice(Math.max(0, i - 10), i).match(/(?:\b(negative|minus)\s+|(?:^|[^a-z0-9])-)$/);
    return m ? m[0].length - (m[0].startsWith('-') ? 0 : m[0].search(/[a-z-]/)) : 0;
  };
  const mk = (m, extra = {}) => {
    const k = signBefore(m.index);
    return { v: (k ? -1 : 1) * wordsToNumber(m[1]) * (UNIT[m[2]] ?? 1), s: m.index - k, e: m.index + m[0].length, ...extra };
  };
  const dists = [...text.matchAll(new RegExp(`${NUM}\\s*${UNITS}`, 'g'))].map((m) => mk(m));
  // Dictation often hears "two meters" as "two minutes". Time is not a travel distance here,
  // so read it as metres, mark the value as assumed and say so.
  for (const m of text.matchAll(new RegExp(`${NUM}\\s*(minutes?|mins?)\\b`, 'g'))) dists.push(mk(m, { misheard: m[0].trim() }));
  dists.sort((p, q) => p.s - q.s);
  const dirs = [];
  for (const m of text.matchAll(/(?:\b(positive|negative|minus)\s+|(?:^|\s)([+-])\s?)?\b([xyz])\b(?:[- ]?(?:axis|direction))?/g)) {
    const neg = m[1] === 'negative' || m[1] === 'minus' || m[2] === '-';
    dirs.push({ axis: m[3], sign: neg ? -1 : 1, s: m.index, e: m.index + m[0].length });
  }
  const body = { forward: ['x', 1], forwards: ['x', 1], backward: ['x', -1], backwards: ['x', -1], back: ['x', -1], left: ['y', 1], right: ['y', -1], up: ['z', 1], ascend: ['z', 1], climb: ['z', 1], down: ['z', -1], descend: ['z', -1] };
  for (const m of text.matchAll(/\b(forwards?|backwards?|back|left|right|up|ascend|climb|down|descend)\b/g)) {
    const [axis, sign] = body[m[1]];
    dirs.push({ axis, sign, s: m.index, e: m.index + m[0].length, word: m[1] });
  }
  const used = new Set();
  for (const d of dists) {
    let best = null;
    for (const [i, r] of dirs.entries()) {
      if (used.has(i)) continue;
      const gap = r.s >= d.e ? r.s - d.e : d.s >= r.e ? d.s - r.e : 0;
      if (gap <= 40 && (!best || gap < best.gap)) best = { i, gap };
    }
    if (!best) { notes.push(`no direction found for ${d.v} m`); continue; }
    used.add(best.i);
    const r = dirs[best.i];
    const key = `d${r.axis}_m`;
    out[key] = (out[key] ?? 0) + r.sign * d.v;
    spans.push({ kind: r.axis, s: d.s, e: d.e }, { kind: r.axis, s: r.s, e: r.e });
    if (d.misheard) {
      out.assumed.push(key);
      notes.push(`heard "${input.slice(d.s, d.e).trim()}", which is a time, not a distance; read it as ${Math.abs(d.v)} m on ${r.axis} — check it`);
    }
    if (r.word) notes.push(`"${r.word}" mapped to ${r.sign < 0 ? '-' : '+'}${r.axis}`);
  }

  // A direction said with no distance near it: ask rather than guess.
  for (const [i, r] of dirs.entries()) {
    if (used.has(i) || r.word || out[`d${r.axis}_m`] != null) continue;
    if (!notes.some((n) => n.startsWith(`${r.axis} is mentioned`))) {
      notes.push(`${r.axis} is mentioned but no distance was heard for it; enter it by hand`);
      (out.missing ??= []).push(`d${r.axis}_m`);
    }
  }

  // Controller: collect every mention, in priority order so "non-robust" is not also read as "robust".
  // Speakers correct themselves ("no shaper ... no no, let's do it with a robust shaper"),
  // so the LAST mention wins and the earlier ones are shown struck through.
  const PATTERNS = [
    [/shapley[\w\s-]*?(?:gsa\s+)?shap\w*|shapley/g, 'gsa_shapley'],
    [/\bgsa\b|global[- ]sensitiv\w*/g, 'gsa'],
    [/minimax/g, 'minimax'],
    [/non[- ]?robust|\bnominal\b|\bzv\b(?!d)/g, 'nonrobust'],
    [/without\s+(?:an?\s+)?(?:input\s+)?shap\w*|\bno\s+(?:input\s+)?shap\w*|unshaped|pure\s+p-?pid|\bp-?pid\b|\bbaseline\b/g, 'unshaped'],
    [/\brobust\b|\bzvd\b/g, 'robust'],
    // a shaper with no type named: take the safe default (robust) and flag it for the self-check
    [/\binput\s+shap\w*|\bshap\w*/g, 'robust', 'assumed'],
  ];
  const hits = [];
  const overlaps = (s0, e0) => hits.some((h) => s0 < h.e && e0 > h.s);
  for (const [re, id, flag] of PATTERNS) {
    for (const m of text.matchAll(re)) {
      let e = m.index + m[0].length;
      e += text.slice(e).match(/^\w*/)[0].length;                     // finish a cut word ("shap" -> "shaper")
      const tail = text.slice(e).match(/^(?:\s+input)?\s+shap\w*/);  // "robust" -> "robust input shaper"
      if (tail && id !== 'unshaped') e += tail[0].length;
      if (!overlaps(m.index, e)) hits.push({ id, flag, s: m.index, e });
    }
  }
  if (hits.length) {
    hits.sort((p, q) => p.s - q.s);
    // a generic "shaper" after a specific one only repeats it ("GSA shaper ... the shaper")
    const specific = hits.filter((h) => !h.flag);
    const last = hits.at(-1).flag && specific.length ? specific.at(-1) : hits.at(-1);
    out.controller = last.id;
    if (last.flag === 'assumed') {
      out.assumed.push('controller');
      notes.push('"input shaper" names no type, so the safe default (robust shaper) was used; change it if you meant another');
    }
    spans.push({ kind: 'controller', s: last.s, e: last.e });
    const dropped = specific.filter((h) => h !== last && h.id !== last.id);
    for (const h of dropped) spans.push({ kind: 'dropped', s: h.s, e: h.e });
    if (dropped.length) {
      out.corrections = dropped.map((h) => ({ field: 'controller', from: h.id, to: last.id }));
      notes.push(`the speaker changed the controller, so the last one said was used: ${dropped.map((h) => `"${input.slice(h.s, h.e)}"`).join(', ')} -> "${input.slice(last.s, last.e)}"`);
    }
  }

  const rw = text.match(/\b(risk|risky|safe|safety|uncertain|uncertainty|probab\w*|monte\s*carlo)\b/);
  out.risk_estimation = out.max_risk_ratio != null || Boolean(rw);
  if (rw && out.max_risk_ratio == null) spans.push({ kind: 'risk', s: rw.index, e: rw.index + rw[0].length });
  out.notes = notes.join('; ');
  out.spans = spans.sort((a, b) => a.s - b.s);
  return out;
}
