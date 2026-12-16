// In-browser stand-in for /api, used by the hosted demo build (no server, no network).
// Parsing uses the same rule-based parser as the server; compute returns the labelled MOCK.
import { parseWithRules } from '../shared/rules.js';
import { CONTROLLERS } from '../shared/controllers.js';
import { mockResponse, REQUEST_SCHEMA } from '../shared/mock.js';

export async function localApi(path, body) {
  if (path === '/api/health') {
    return { standalone: true, claude: false, local_up: false, compute_url: null, request_schema: REQUEST_SCHEMA, controllers: CONTROLLERS };
  }
  if (path === '/api/parse') {
    const t0 = performance.now();
    const parsed = parseWithRules(String(body.text).slice(0, 2000));
    return { parsed, parser: 'rules', model: 'regex-v1', ms: Math.round(performance.now() - t0), fallback_errors: [] };
  }
  if (path === '/api/compute') {
    if (body.spec?.schema !== REQUEST_SCHEMA) throw new Error(`spec.schema must be ${REQUEST_SCHEMA}`);
    return mockResponse(body.spec);
  }
  throw new Error('not found');
}
