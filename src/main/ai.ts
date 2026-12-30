import Anthropic from '@anthropic-ai/sdk';
import type { AiProvider } from '../shared/types.ts';

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
export interface Turn { role: 'user' | 'assistant'; text: string; image?: { type: 'image/png' | 'image/jpeg'; data: Uint8Array } }
export interface Target { provider: AiProvider; key: string; url: string; model: string }
export interface Answer { text: string; model: string; in?: number; out?: number; /** Of the input, what came from the cache of the provider and what was written there. */ read?: number; wrote?: number; end?: 'length' | 'refused' }

export const HOME: Record<'claude' | 'openai' | 'gemini', string> = { claude: 'https://api.anthropic.com', openai: 'https://api.openai.com', gemini: 'https://generativelanguage.googleapis.com' };
const MAX_OUT = 16000;

/** Dollars per million tokens: input, output, cached input. Published prices, checked in December 2026. */
const PRICES: [RegExp, number, number, number][] = [
  [/^claude-haiku-5-5/, 0.1, 0.5, 0.01], [/^claude-haiku-4-5/, 1, 5, 0.1], [/^claude-sonnet-5-[56]/, 2, 10, 0.1], [/^claude-sonnet-5(?!-\d)/, 2, 10, 0.2], [/^claude-sonnet-4-6/, 3, 15, 0.3],
  [/^claude-opus-5-[56]/, 4, 20, 0.2], [/^claude-opus-(?:5(?!-\d)|4-[678])/, 5, 25, 0.5], [/^claude-fable-5-2/, 8, 40, 0.2], [/^claude-fable-5/, 10, 50, 1],
  [/^gpt-6-luna/, 0.1, 0.5, 0.01], [/^gpt-5\.6-luna/, 0.2, 1.2, 0.02], [/^gpt-6\.1-terra/, 1, 5, 0.05], [/^gpt-6\.[12]-sol/, 2, 10, 0.1], [/^gpt-6-sol/, 2, 10, 0.2], [/^gpt-6\.[23]-astra/, 8, 40, 0.4], [/^gpt-6-astra/, 10, 50, 1],
  [/^gemini-3\.5-flash-lite/, 0.3, 2.5, 0.3], [/^gemini-3\.[68]-flash(?!-)/, 1.5, 7.5, 1.5], [/^gemini-3\.5-flash(?!-)/, 1.5, 9, 0.15], [/^gemini-3\.1-flash-lite/, 0.25, 1.5, 0.025],
];
/** What a request costs, when the price is known. A model on this computer costs nothing. */
export function price(provider: AiProvider, model: string, input: number, output: number, read = 0, wrote = 0): number | undefined {
  if (provider === 'local') return 0;
  const p = PRICES.find(([re]) => re.test(model));
  if (!p) return undefined;
  const long = /^claude-haiku-5-5/.test(model) && input > 100000 ? 5 : 1, big = provider === 'openai' && input > 272000;
  return ((input - read) * p[1] + wrote * p[1] * (provider === 'claude' || provider === 'openai' ? 0.25 : 0) + read * p[3]) * (big ? 2 : long) / 1e6 + output * p[2] * (big ? 1.5 : long) / 1e6;
}

/** Plain http is only for this computer and private networks: elsewhere anyone on the way could read it. */
export function checkUrl(text: string): string {
  let u: URL;
  try { u = new URL(text.trim()); } catch { throw new Error('AI_URL'); }
  const h = u.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  const near = h === 'localhost' || h === '::1' || /^(?:127|10)\.\d+\.\d+\.\d+$/.test(h) || /^192\.168\.\d+\.\d+$/.test(h) || /^172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+$/.test(h) || /^f[cd][0-9a-f]{2}:/.test(h) || /\.(?:local|lan|internal|home\.arpa)$/.test(h) || !/[.:]/.test(h);
  if (u.username || u.password || u.search || u.hash || !(u.protocol === 'https:' || (u.protocol === 'http:' && near))) throw new Error('AI_URL');
  return u.href.replace(/\/+$/, '');
}

function failed(status: number, detail: string): Error {
  const d = detail.replace(/\s+/g, ' ').trim().slice(0, 300);
  if (status === 401 || status === 403 || /api key not valid|API_KEY_INVALID/i.test(d)) return new Error(`AI_KEY: ${d || status}`);
  if (status === 429) return new Error(`AI_LIMIT: ${d || status}`);
  if (status === 404) return new Error(`AI_MODEL: ${d || status}`);
  if (status >= 500) return new Error(`AI_BUSY: ${d || status}`);
  return new Error(`AI_FAILED: ${d || status}`);
}
const reason = (body: string): string => { try { const j = JSON.parse(body) as { error?: { message?: string } | string } | { error?: { message?: string } }[]; const e = (Array.isArray(j) ? j[0] : j)?.error; return typeof e === 'string' ? e : e?.message ?? body; } catch { return body; } };

async function send(f: Fetch, url: string, init: RequestInit): Promise<Response> {
  let r: Response;
  // A redirect could carry the key and the text somewhere else.
  try { r = await f(url, { ...init, redirect: 'error', credentials: 'omit' }); }
  catch (e) { if (init.signal?.aborted) throw e; throw new Error(`AI_NET: ${new URL(url).host}`, { cause: e }); }
  if (!r.ok) throw failed(r.status, reason(await r.text().catch(() => '')));
  return r;
}

/** Events of a server-sent stream, whatever way the bytes were cut. */
export async function* events(body: ReadableStream<Uint8Array>): AsyncGenerator<unknown> {
  const dec = new TextDecoder(), rd = body.getReader();
  let rest = '', data: string[] = [];
  const take = function* (line: string): Generator<unknown> {
    if (line.startsWith('data:')) { data.push(line.slice(5).replace(/^ /, '')); return; }
    if (line || !data.length) return;
    const s = data.join('\n'); data = [];
    if (s.trim() !== '[DONE]') yield JSON.parse(s) as unknown;
  };
  try {
    for (;;) {
      const { done, value } = await rd.read();
      rest += done ? dec.decode() : dec.decode(value, { stream: true });
      const lines = rest.split(/\r\n|\n/);
      rest = done ? '' : lines.pop()!;
      for (const l of lines) yield* take(l);
      if (done) { yield* take(''); return; }
    }
  } finally { rd.cancel().catch(() => {}); }
}

export const base64 = (d: Uint8Array): string => Buffer.from(d.buffer, d.byteOffset, d.byteLength).toString('base64');

export function claude(t: Target, f: Fetch, maxRetries = 1): Anthropic {
  // Everything is explicit, so keys and addresses in the environment of this computer change nothing.
  return new Anthropic({ apiKey: t.key, authToken: null, baseURL: t.url, maxRetries, fetch: (u, i) => f(typeof u === 'string' ? u : u instanceof URL ? u.href : u.url, { ...i, redirect: 'error', credentials: 'omit' } as RequestInit) });
}
/** The models that may decline a request and let another one answer it. */
export const SPARE = /^claude-(?:fable-5|opus-5|sonnet-5-[56])/;

async function askClaude(t: Target, system: string, turns: Turn[], f: Fetch, signal: AbortSignal, on: (s: string) => void): Promise<Answer> {
  try {
    const s = claude(t, f).beta.messages.stream({
      model: t.model, max_tokens: MAX_OUT, system, cache_control: { type: 'ephemeral' },
      ...(SPARE.test(t.model) ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
      messages: turns.map(m => ({ role: m.role, content: m.image ? [{ type: 'image' as const, source: { type: 'base64' as const, media_type: m.image.type, data: base64(m.image.data) } }, { type: 'text' as const, text: m.text }] : m.text })),
    }, { signal });
    let text = '';
    s.on('text', d => { text += d; on(d); });
    const m = await s.finalMessage(), u = m.usage;
    return { text, model: m.model, in: u.input_tokens + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0), out: u.output_tokens, read: u.cache_read_input_tokens ?? 0, wrote: u.cache_creation_input_tokens ?? 0, end: m.stop_reason === 'refusal' ? 'refused' : m.stop_reason === 'max_tokens' ? 'length' : undefined };
  } catch (e) { throw signal.aborted ? e : claudeError(e, t); }
}
export const claudeError = (e: unknown, t: Target): Error => {
  if (e instanceof Anthropic.APIConnectionError) return new Error(`AI_NET: ${new URL(t.url).host}`, { cause: e });
  if (e instanceof Anthropic.APIError) { const b = e.error as { error?: { message?: string } } | undefined; return failed(typeof e.status === 'number' ? e.status : 500, b?.error?.message ?? e.message); }
  return e instanceof Error ? e : new Error(String(e));
};

interface GeminiPart { text?: string; thought?: boolean }
interface GeminiChunk { candidates?: { content?: { parts?: GeminiPart[] }; finishReason?: string }[]; promptFeedback?: { blockReason?: string }; usageMetadata?: { promptTokenCount?: number; cachedContentTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number }; modelVersion?: string; error?: { code?: number; message?: string } }
async function askGemini(t: Target, system: string, turns: Turn[], f: Fetch, signal: AbortSignal, on: (s: string) => void): Promise<Answer> {
  const r = await send(f, `${t.url}/v1beta/models/${encodeURIComponent(t.model)}:streamGenerateContent?alt=sse`, {
    method: 'POST', signal, headers: { 'content-type': 'application/json', 'x-goog-api-key': t.key },
    // Without "store: false" new paid projects keep a copy of each request.
    body: JSON.stringify({
      store: false, systemInstruction: { parts: [{ text: system }] },
      contents: turns.map(m => ({ role: m.role === 'user' ? 'user' : 'model', parts: [...(m.image ? [{ inlineData: { mimeType: m.image.type, data: base64(m.image.data) } }] : []), { text: m.text }] })),
    }),
  });
  const a: Answer = { text: '', model: t.model };
  let whole = false;
  for await (const x of events(r.body!)) {
    const c = x as GeminiChunk, k = c.candidates?.[0];
    if (c.error) throw failed(c.error.code ?? 500, c.error.message ?? '');
    for (const p of k?.content?.parts ?? []) if (p.text && !p.thought) { a.text += p.text; on(p.text); }
    if (c.usageMetadata) { a.in = c.usageMetadata.promptTokenCount; a.read = c.usageMetadata.cachedContentTokenCount; a.out = (c.usageMetadata.candidatesTokenCount ?? 0) + (c.usageMetadata.thoughtsTokenCount ?? 0); }
    if (c.modelVersion) a.model = c.modelVersion;
    if (c.promptFeedback?.blockReason) { a.end = 'refused'; whole = true; }
    if (k?.finishReason) { whole = true; if (k.finishReason === 'MAX_TOKENS') a.end = 'length'; else if (k.finishReason !== 'STOP') a.end = 'refused'; }
  }
  if (!whole) throw new Error('AI_CUT');
  return a;
}

interface OpenAiReply { model?: string; error?: { message?: string } | null; incomplete_details?: { reason?: string } | null; usage?: { input_tokens?: number; output_tokens?: number; input_tokens_details?: { cached_tokens?: number; cache_write_tokens?: number } } | null }
interface OpenAiEvent { type?: string; delta?: string; message?: string; response?: OpenAiReply }
async function askOpenAi(t: Target, system: string, turns: Turn[], f: Fetch, signal: AbortSignal, on: (s: string) => void): Promise<Answer> {
  const r = await send(f, `${t.url}/v1/responses`, {
    method: 'POST', signal, headers: { 'content-type': 'application/json', authorization: `Bearer ${t.key}` },
    // Without "store: false" OpenAI keeps the conversation in the account.
    body: JSON.stringify({
      model: t.model, stream: true, store: false, max_output_tokens: MAX_OUT, instructions: system,
      input: turns.map(m => ({ role: m.role, content: m.role === 'assistant' ? [{ type: 'output_text', text: m.text }] : [...(m.image ? [{ type: 'input_image', detail: 'auto', image_url: `data:${m.image.type};base64,${base64(m.image.data)}` }] : []), { type: 'input_text', text: m.text }] })),
    }),
  });
  const a: Answer = { text: '', model: t.model };
  let whole = false;
  for await (const x of events(r.body!)) {
    const c = x as OpenAiEvent, d = c.response;
    if (c.type === 'error' || c.type === 'response.failed') throw failed(500, c.message ?? d?.error?.message ?? '');
    if (c.delta && (c.type === 'response.output_text.delta' || c.type === 'response.refusal.delta')) { a.text += c.delta; on(c.delta); }
    if (c.type === 'response.refusal.delta') a.end = 'refused';
    if (c.type !== 'response.completed' && c.type !== 'response.incomplete') continue;
    whole = true;
    if (c.type === 'response.incomplete') a.end = d?.incomplete_details?.reason === 'content_filter' ? 'refused' : 'length';
    if (d?.model) a.model = d.model;
    a.in = d?.usage?.input_tokens; a.out = d?.usage?.output_tokens; a.read = d?.usage?.input_tokens_details?.cached_tokens; a.wrote = d?.usage?.input_tokens_details?.cache_write_tokens;
  }
  if (!whole) throw new Error('AI_CUT');
  return a;
}

interface ChatChunk { choices?: { delta?: { content?: string | null }; finish_reason?: string | null }[]; usage?: { prompt_tokens?: number; completion_tokens?: number } | null; model?: string; error?: { message?: string } | string }
async function askLocal(t: Target, system: string, turns: Turn[], f: Fetch, signal: AbortSignal, on: (s: string) => void): Promise<Answer> {
  const r = await send(f, `${t.url}/chat/completions`, {
    method: 'POST', signal, headers: { 'content-type': 'application/json', ...(t.key ? { authorization: `Bearer ${t.key}` } : {}) },
    body: JSON.stringify({
      model: t.model, stream: true, stream_options: { include_usage: true },
      messages: [{ role: 'system', content: system }, ...turns.map(m => ({ role: m.role, content: m.image ? [{ type: 'text', text: m.text }, { type: 'image_url', image_url: { url: `data:${m.image.type};base64,${base64(m.image.data)}` } }] : m.text }))],
    }),
  });
  const a: Answer = { text: '', model: t.model };
  let whole = false;
  for await (const x of events(r.body!)) {
    const c = x as ChatChunk, k = c.choices?.[0];
    if (c.error) throw failed(500, typeof c.error === 'string' ? c.error : c.error.message ?? '');
    if (k?.delta?.content) { a.text += k.delta.content; on(k.delta.content); }
    if (c.usage) { a.in = c.usage.prompt_tokens; a.out = c.usage.completion_tokens; }
    if (k?.finish_reason) { whole = true; if (k.finish_reason === 'length') a.end = 'length'; else if (k.finish_reason === 'content_filter') a.end = 'refused'; }
  }
  if (!whole) throw new Error('AI_CUT');
  return a;
}

export const ask = (t: Target, ...a: [system: string, turns: Turn[], f: Fetch, signal: AbortSignal, on: (s: string) => void]): Promise<Answer> => (t.provider === 'claude' ? askClaude : t.provider === 'openai' ? askOpenAi : t.provider === 'gemini' ? askGemini : askLocal)(t, ...a);

/** The models that this key or this computer offers right now. */
export async function models(t: Omit<Target, 'model'>, f: Fetch): Promise<{ id: string; name: string }[]> {
  const signal = AbortSignal.timeout(20000);
  if (t.provider === 'claude') {
    try { const l: { id: string; name: string }[] = []; for await (const m of claude({ ...t, model: '' }, f).models.list({ limit: 100 }, { signal })) l.push({ id: m.id, name: m.display_name }); return l; }
    catch (e) { throw claudeError(e, { ...t, model: '' }); }
  }
  if (t.provider === 'gemini') {
    const r = await (await send(f, `${t.url}/v1beta/models?pageSize=1000`, { signal, headers: { 'x-goog-api-key': t.key } })).json() as { models?: { name: string; displayName?: string; supportedGenerationMethods?: string[] }[] };
    return (r.models ?? []).filter(m => /^models\/gemini/.test(m.name) && (m.supportedGenerationMethods ?? []).includes('generateContent')).map(m => ({ id: m.name.slice(7), name: m.displayName ?? m.name.slice(7) }));
  }
  const chat = (id: string) => t.provider !== 'openai' || (/^(?:gpt-|o\d|chatgpt)/.test(id) && !/audio|realtime|image|transcribe|tts|search|instruct|codex|live|translate/.test(id));
  const r = await (await send(f, `${t.url}${t.provider === 'openai' ? '/v1' : ''}/models`, { signal, headers: t.key ? { authorization: `Bearer ${t.key}` } : {} })).json() as { data?: { id: string }[] };
  return (r.data ?? []).filter(m => chat(m.id)).map(m => ({ id: m.id, name: m.id }));
}
