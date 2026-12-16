// HTTP routes, mounted into the Vite dev server (vite.config.js). Keeps API keys server-side.
//   GET  /api/health   which parsers / engine are available
//   POST /api/parse    { text, provider } -> parsed parameters
//   POST /api/compute  { spec, compute_url? } -> recommendation (forwarded to the engine)
import { existsSync, readFileSync } from 'node:fs';
import { claudeAvailable, parseCommand } from './parsers.js';
import { compute, REQUEST_SCHEMA } from './compute.js';
import { CONTROLLERS } from './schema.js';

// Optional local config file (git-ignored): KEY=value lines.
if (existsSync('.env.local')) {
  for (const line of readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && m[2] && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
}

const readJson = (req) => new Promise((resolve, reject) => {
  let data = '';
  req.on('data', (c) => { data += c; if (data.length > 1e6) reject(new Error('body too large')); });
  req.on('end', () => { try { resolve(data ? JSON.parse(data) : {}); } catch { reject(new Error('invalid JSON')); } });
});

const send = (res, status, body) => {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify(body));
};

export function apiMiddleware() {
  return async (req, res, next) => {
    if (!req.url?.startsWith('/api/')) return next();
    try {
      if (req.method === 'GET' && req.url === '/api/health') {
        const ollama = (process.env.OLLAMA_URL || 'http://localhost:11434').replace(/\/$/, '');
        const localUp = await fetch(`${ollama}/api/tags`, { signal: AbortSignal.timeout(800) }).then((r) => r.ok, () => false);
        return send(res, 200, {
          claude: claudeAvailable(),
          local_up: localUp,
          claude_model: process.env.CLAUDE_MODEL || 'claude-opus-5-5',
          local_model: `${process.env.OLLAMA_MODEL || 'qwen3:8b'} @ ${process.env.OLLAMA_URL || 'http://localhost:11434'}`,
          compute_url: process.env.COMPUTE_URL || null,
          request_schema: REQUEST_SCHEMA,
          controllers: CONTROLLERS,
        });
      }
      if (req.method === 'POST' && req.url === '/api/parse') {
        const { text, provider } = await readJson(req);
        if (!text || typeof text !== 'string') return send(res, 400, { error: 'text is required' });
        return send(res, 200, await parseCommand(text.slice(0, 2000), provider));
      }
      if (req.method === 'POST' && req.url === '/api/compute') {
        const { spec, compute_url } = await readJson(req);
        if (spec?.schema !== REQUEST_SCHEMA) return send(res, 400, { error: `spec.schema must be ${REQUEST_SCHEMA}` });
        return send(res, 200, await compute(spec, compute_url));
      }
      return send(res, 404, { error: 'not found' });
    } catch (e) {
      return send(res, e.status || 500, { error: e.message });
    }
  };
}
