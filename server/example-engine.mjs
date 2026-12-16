// Minimal stand-in for the math engine, to show the contract in docs/API.md.
// Run:  node server/example-engine.mjs   then set COMPUTE_URL=http://localhost:8000/compute
// It does NO math: replace the body of handle() with a call to the real model.
import { createServer } from 'node:http';

function handle(req) {
  return {
    schema: 'drone-shaper-response/v0.1',
    recommended_controller: req.controller.type,
    rationale: `Example engine received displacement [${req.maneuver.displacement_m.join(', ')}] m. Replace handle() with the real computation.`,
    metrics: {},
    risk: req.risk_estimation.enabled ? { level: 'unknown', note: 'not computed by the example engine' } : null,
    warnings: ['Example engine: no computation performed.'],
  };
}

createServer((req, res) => {
  if (req.method !== 'POST') { res.writeHead(405).end(); return; }
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    try {
      const out = handle(JSON.parse(body));
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(out));
    } catch (e) {
      res.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({ error: e.message }));
    }
  });
}).listen(8000, () => console.log('example engine on http://localhost:8000/compute'));
