// Controller types follow Baker, ..., Stein, "Global Sensitive-Based Input Shaping for
// UAV-Payload Precision Motion Control", arXiv:2607.26717 (LSU MIE).
export const CONTROLLERS = {
  unshaped: { label: 'No input shaper', short: 'P-PID only, the baseline', detail: 'Pure P-PID baseline', tier: 'main' },
  nonrobust: { label: 'Non-robust shaper', short: 'Tuned to the nominal cable', detail: 'G(s) = A0 + A1·e^(-sT); zeros at the nominal poles', tier: 'main' },
  robust: { label: 'Robust shaper', short: 'Two sets of zeros, wider tolerance', detail: 'G(s) = (A0 + A1·e^(-sT))²; two sets of zeros', tier: 'main' },
  minimax: { label: 'Minimax shaper', detail: '3-impulse minimax design', tier: 'advanced' },
  gsa: { label: 'GSA shaper', detail: 'Global-sensitivity design, minimises mean swing range', tier: 'advanced' },
  gsa_shapley: { label: 'GSA shaper (Shapley-constrained)', detail: 'GSA with a cap on cable-length sensitivity', tier: 'advanced' },
};
