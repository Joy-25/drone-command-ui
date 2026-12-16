# Compute port: request / response contract (v0.1)

The UI POSTs one JSON object to the compute engine URL (`COMPUTE_URL` in `.env.local`, or the URL field in the UI).
The engine replies with one JSON object. Any language works (MATLAB, Python, ...) as long as it speaks HTTP + JSON.
`server/example-engine.mjs` is a 40-line stub showing the shape.

## Request `drone-shaper-request/v0.1`

| Field | Type | Meaning |
|---|---|---|
| `schema` | string | Always `drone-shaper-request/v0.1` |
| `command.text` | string | Original sentence |
| `command.parser`, `command.model` | string | Which parser produced the parameters (`claude` / `local` / `rules`) |
| `maneuver.displacement_m` | [x, y, z] | Signed displacement in metres (z up). Axes not mentioned are 0 |
| `maneuver.distance_m` | number | Euclidean length of the displacement |
| `maneuver.direction_unit` | [x, y, z] | Unit vector of the displacement |
| `controller.type` | enum | `unshaped`, `nonrobust`, `robust`, `minimax`, `gsa`, `gsa_shapley` |
| `payload.cable_length_nominal_m` | number | L_n used to design the shaper (default 1.0) |
| `payload.cable_length_actual_m` | number or null | L_p actually flown (null = same as nominal) |
| `payload.mass_kg` | number | Payload mass (default 0.6) |
| `risk_estimation.enabled` | bool | Run the optional risk / uncertainty analysis |
| `risk_estimation.samples` | int | Monte Carlo samples (default 10 000) |
| `risk_estimation.max_risk_ratio` | number or null | Acceptable risk ratio, fraction 0–1 (5 % = 0.05) |
| `risk_estimation.distributions` | object | `cable_length_m`, `mass_kg`: `{type:"uniform", min, max}` |
| `requested_outputs` | string[] | `recommendation`, `swing_range`, `risk`, `shaper` |

Controller types follow Baker et al., arXiv:2607.26717:
`unshaped` = pure P-PID; `nonrobust` = A0 + A1·e^(-sT); `robust` = (A0 + A1·e^(-sT))²;
`minimax`; `gsa` = global-sensitivity shaper; `gsa_shapley` = GSA with Shapley constraint.

`verification` (added by the page, may be null): `{ method: "two-pass-v1", fields: { <input>: "confirmed" | "recovered" | "defaulted" | "ask" | "nominal" }, defaulted: [...], operator_answered: [...] }`.
An engine can ignore it; it is there so each decision can be logged and audited.

## Response `drone-shaper-response/v0.1`

```json
{
  "schema": "drone-shaper-response/v0.1",
  "recommended_controller": "robust",
  "rationale": "one or two sentences for the operator",
  "metrics": {
    "swing_range_alpha_deg": { "mean": 0.0, "std": 0.0 },
    "swing_range_beta_deg":  { "mean": 0.0, "std": 0.0 },
    "maneuver_time_s": 0.0
  },
  "risk": { "level": "low|medium|high", "ratio": 0.0, "note": "optional text" },
  "shaper": { "amplitudes": [0.5, 0.5], "times_s": [0, 0.9] },
  "warnings": []
}
```

All fields except `schema` and `recommended_controller` are optional; the UI shows what it gets.
`risk` should be `null` when risk estimation was not requested. On error return HTTP 4xx/5xx with `{ "error": "..." }`.

**Risk ratio: definition still open.** The paper (arXiv:2607.26717) defines no risk or exceedance
probability; it reports mean/std of the swing range over 10 000 Monte Carlo samples. One option to agree
with the math team: `ratio` = fraction of samples whose swing range exceeds an agreed swing limit.
The UI only displays `risk.ratio` and compares it with `max_risk_ratio`.

## Source spans (page only)
The rules parser also returns `spans: [{kind, s, e}]` (character positions in the command,
kind = x, y, z, controller, risk, cable or mass). The page uses them to colour each phrase
with the colour of the parameter it became. They are not part of the compute request.
