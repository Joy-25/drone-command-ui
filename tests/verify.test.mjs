// node --test tests/   (no dependencies)
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseWithRules } from '../shared/rules.js';
import { verifyCommand, SAFE_DEFAULTS } from '../shared/verify.js';

const run = (text, parsed = parseWithRules(text)) => {
  const v = verifyCommand(text, parsed);
  const by = Object.fromEntries(v.fields.map((f) => [f.key, f]));
  return { v, by };
};

test('clear command: everything confirmed on the first check', () => {
  const { v, by } = run('Fly 2 m in x, 4 m in y and 10 m up with the GSA shaper, risk below 5%');
  assert.equal(v.overall, 'ready');
  assert.deepEqual([by.dx_m.final, by.dy_m.final, by.dz_m.final], [2, 4, 10]);
  assert.equal(by.controller.status, 'confirmed');
  assert.equal(by.max_risk_ratio.final, 0.05);
});

test('shaper without a type: second read finds none, safe default robust', () => {
  const { v, by } = run('move 3 m forward with the input shaper, risk below 5%');
  assert.equal(by.controller.check, 'concern');
  assert.equal(by.controller.status, 'defaulted');
  assert.equal(by.controller.final, SAFE_DEFAULTS.controller);
  assert.equal(v.overall, 'defaults');
});

test('no risk limit said: safe default is the lowest risk limit', () => {
  const { by } = run('move 3 m in x with the robust shaper');
  assert.equal(by.max_risk_ratio.status, 'defaulted');
  assert.equal(by.max_risk_ratio.final, SAFE_DEFAULTS.max_risk_ratio);
  assert.equal(by.controller.status, 'confirmed');
});

test('risk limit in words is missed by the parser and recovered on the second read', () => {
  const { by } = run('go 4 meters in y with the robust shaper, risk below five percent');
  assert.equal(by.max_risk_ratio.pass1, null);
  assert.equal(by.max_risk_ratio.status, 'recovered');
  assert.equal(by.max_risk_ratio.final, 0.05);
});

test('self-correction: second read confirms the last choice', () => {
  const { by } = run('no shaper for 2 m in x... no no no, let\'s do it with robust shaper, risk 5%');
  assert.equal(by.controller.check, 'concern');
  assert.equal(by.controller.status, 'confirmed');
  assert.equal(by.controller.final, 'robust');
});

test('speech-recognition spelling "row bust shipper" is recovered', () => {
  const { by } = run('fly 5 m up with the row bust shipper, risk 5%');
  assert.equal(by.controller.final, 'robust');
  assert.ok(['recovered', 'confirmed'].includes(by.controller.status));
});

test('"two minutes" on y: still a concern after two reads, so ask with 2 m filled in', () => {
  const { v, by } = run('fly 3 m in x and Y direction for two minutes, robust shaper, risk 5%');
  assert.equal(by.dy_m.status, 'ask');
  assert.equal(by.dy_m.final, 2);
  assert.equal(v.overall, 'ask');
});

test('garbled dictation leaves a distance on no axis: ask', () => {
  const { v, by } = run('go necking for 12 meters, Y direction for two minutes, robust shaper, risk 5%');
  assert.equal(by.displacement.status, 'ask');
  assert.match(by.displacement.checkWhy, /two minutes/);
  assert.equal(v.overall, 'ask');
});

test('axis said with no distance: ask, no default for a distance', () => {
  const { by } = run('Fly for Y direction and then go up 3 m, robust shaper, risk 5%');
  assert.equal(by.dy_m.status, 'ask');
  assert.equal(by.dy_m.final, null);
  assert.equal(by.dz_m.final, 3);
});

test('no movement at all: ask', () => {
  const { by } = run('use the robust shaper with risk 5%');
  assert.equal(by.displacement.status, 'ask');
});

test('a value the model made up (not in the transcript) is caught and corrected', () => {
  const text = 'fly 3 m in x with the robust shaper, risk 5%';
  const llm = { ...parseWithRules(text), dx_m: 30 }; // pretend an LLM misread 3 as 30
  const { by } = run(text, llm);
  assert.equal(by.dx_m.check, 'concern');
  assert.equal(by.dx_m.status, 'ask');
  assert.equal(by.dx_m.suggest, 3);
});

test('a missing axis value from a model is recovered from the transcript', () => {
  const text = 'fly negative 12 meters in z with the robust shaper, risk 5%';
  const llm = { ...parseWithRules(text), dz_m: null };
  const { by } = run(text, llm);
  assert.equal(by.dz_m.status, 'recovered');
  assert.equal(by.dz_m.final, -12);
});

test('a long move must be confirmed', () => {
  const { by } = run('fly 40 m in x with the robust shaper, risk 5%');
  assert.equal(by.displacement.status, 'ask');
});

test('cable and mass in words are read; out-of-range mass asks', () => {
  const ok = run('fly 2 m in x, robust shaper, risk 5%, 1.2 m cable, two kg payload');
  assert.equal(ok.by.cable_length_m.final, 1.2);
  assert.equal(ok.by.payload_mass_kg.final, 2);
  assert.equal(ok.by.payload_mass_kg.status, 'ask'); // 2 kg is outside 0.2-1.0 kg
});
