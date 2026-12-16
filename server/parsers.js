// Three interchangeable parsers behind one function: Claude (cloud), a local model (Ollama,
// can run offline on the drone's computer), and a rule-based fallback that always works.
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import { ParsedCommand, SYSTEM_PROMPT } from './schema.js';
import { parseWithRules } from '../shared/rules.js';

export { parseWithRules };

const cfg = () => ({
  claudeModel: process.env.CLAUDE_MODEL || 'claude-opus-5-5',
  ollamaUrl: (process.env.OLLAMA_URL || 'http://localhost:11434').replace(/\/$/, ''),
  ollamaModel: process.env.OLLAMA_MODEL || 'qwen3:8b',
});

let client;
export function claudeAvailable() {
  return Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN || process.env.ANTHROPIC_PROFILE);
}

async function parseWithClaude(text) {
  client ??= new Anthropic();
  const response = await client.beta.messages.parse({
    model: cfg().claudeModel,
    max_tokens: 4000,
    output_config: { effort: 'low', format: betaZodOutputFormat(ParsedCommand) },
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: SYSTEM_PROMPT,
    messages: [{ role: 'user', content: text }],
  });
  if (response.stop_reason === 'refusal') throw new Error('Claude declined this request');
  if (!response.parsed_output) throw new Error(`Claude returned no parsable output (stop: ${response.stop_reason})`);
  return { result: response.parsed_output, model: response.model };
}

async function parseWithLocalModel(text) {
  const { ollamaUrl, ollamaModel } = cfg();
  const res = await fetch(`${ollamaUrl}/api/chat`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      model: ollamaModel,
      stream: false,
      format: z.toJSONSchema(ParsedCommand),
      options: { temperature: 0 },
      messages: [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: text }],
    }),
    signal: AbortSignal.timeout(60000),
  });
  if (!res.ok) throw new Error(`Local model HTTP ${res.status}`);
  const body = await res.json();
  return { result: ParsedCommand.parse(JSON.parse(body.message.content)), model: ollamaModel };
}


// provider: 'auto' | 'claude' | 'local' | 'rules'
export async function parseCommand(text, provider = 'auto') {
  const started = Date.now();
  const attempts = provider === 'auto' ? ['claude', 'local', 'rules'] : [provider];
  const errors = [];
  for (const p of attempts) {
    try {
      const { result, model } =
        p === 'claude' ? await parseWithClaude(text)
          : p === 'local' ? await parseWithLocalModel(text)
            : { result: parseWithRules(text), model: 'regex-v1' };
      return { parsed: result, parser: p, model, ms: Date.now() - started, fallback_errors: errors };
    } catch (e) {
      errors.push(`${p}: ${/authentication method/i.test(e.message) ? 'no credentials' : e.message}`);
    }
  }
  const err = new Error(`All parsers failed: ${errors.join(' | ')}`);
  err.status = 502;
  throw err;
}
