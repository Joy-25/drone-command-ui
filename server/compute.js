// The "port" to the math. The UI builds a request (docs/API.md); this module forwards it to the
// compute engine at COMPUTE_URL (or a URL typed in the UI). With no engine configured it returns
// a clearly labelled MOCK response so the interface can be demonstrated end to end.

import { mockResponse, REQUEST_SCHEMA, RESPONSE_SCHEMA } from '../shared/mock.js';

export { REQUEST_SCHEMA, RESPONSE_SCHEMA };

export async function compute(spec, urlOverride) {
  const url = (urlOverride || process.env.COMPUTE_URL || '').trim();
  if (!url) return mockResponse(spec);
  const started = Date.now();
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(spec),
    signal: AbortSignal.timeout(120000),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body) {
    const err = new Error(`Compute engine at ${url} answered HTTP ${res.status}${body ? '' : ' (not JSON)'}`);
    err.status = 502;
    throw err;
  }
  return { ...body, mock: false, engine: url, ms: Date.now() - started };
}

