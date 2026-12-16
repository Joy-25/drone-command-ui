export const REQUEST_SCHEMA = 'drone-shaper-request/v0.1';
export const RESPONSE_SCHEMA = 'drone-shaper-response/v0.1';

// Placeholder only: the numbers below are NOT computed and must not be reported.
export function mockResponse(spec) {
  const c = spec.controller.type;
  const order = ['unshaped', 'nonrobust', 'robust', 'minimax', 'gsa', 'gsa_shapley'];
  const fake = (base) => +(base * (1 - order.indexOf(c) * 0.12)).toFixed(1);
  const nominal = spec.payload.cable_length_nominal_m;
  const actual = spec.payload.cable_length_actual_m ?? nominal;
  const mismatch = nominal ? Math.abs(actual - nominal) / nominal : 0;
  return {
    schema: RESPONSE_SCHEMA,
    mock: true,
    engine: 'mock',
    recommended_controller: mismatch > 0.2 ? 'robust' : c,
    rationale: mismatch > 0.2
      ? `MOCK: actual cable length differs from nominal by ${(mismatch * 100).toFixed(0)}%, so a robust shaper would be suggested.`
      : 'MOCK: placeholder recommendation. Connect the compute engine for a real result.',
    metrics: {
      swing_range_alpha_deg: { mean: fake(15), std: fake(1.6) },
      swing_range_beta_deg: { mean: fake(30), std: fake(3.4) },
      maneuver_time_s: c === 'unshaped' ? null : 3.8,
    },
    risk: spec.risk_estimation.enabled
      ? {
        level: mismatch > 0.2 ? 'medium' : 'low',
        ratio: mismatch > 0.2 ? 0.08 : 0.02,
        note: 'MOCK risk level and ratio, not computed.',
      }
      : null,
    shaper: null,
    warnings: ['MOCK RESPONSE: no compute engine connected. Values are placeholders, not results.'],
  };
}
