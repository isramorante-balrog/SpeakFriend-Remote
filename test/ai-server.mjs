// Stands in for Claude, Gemini and a local model, with the shape of each one. No test talks to the real services.
import { createServer } from 'node:http';

export async function aiServer() {
  const seen = [], say = { text: '', chunks: 4, delay: 0, status: 0, stop: '', /** Turns of a task on a desktop: each one is a list of blocks. */ turns: [] };
  const server = createServer((q, r) => {
    let body = '';
    q.on('data', d => { body += d; }).on('end', async () => {
      const j = body ? JSON.parse(body) : null, url = q.url;
      seen.push({ url, method: q.method, headers: q.headers, body: j });
      if (say.status) { r.writeHead(say.status, { 'content-type': 'application/json' }); r.end(JSON.stringify({ type: 'error', error: { type: 'x', message: 'no way' } })); return; }
      if (q.method === 'GET') {
        r.writeHead(200, { 'content-type': 'application/json' });
        r.end(JSON.stringify(url.includes('/gemini/') ? { models: [{ name: 'models/gemini-3.5-flash-lite', displayName: 'Lite', supportedGenerationMethods: ['generateContent'] }, { name: 'models/embedding', supportedGenerationMethods: ['embedContent'] }] } : url.includes('/claude/') ? { data: [{ type: 'model', id: 'claude-haiku-5-5', display_name: 'Haiku', created_at: '2026-01-01T00:00:00Z' }], has_more: false, first_id: null, last_id: null } : url.includes('/openai/') ? { data: [{ id: 'gpt-6-luna' }, { id: 'text-embedding-3-small' }, { id: 'gpt-realtime-2' }] } : { data: [{ id: 'llama' }] }));
        return;
      }
      const text = say.text || 'Revisa el disco:\n\n```bash\ndf -h\n```\nñ fin', n = Math.ceil(text.length / say.chunks), parts = Array.from({ length: say.chunks }, (_x, i) => text.slice(i * n, i * n + n)).filter(Boolean);
      r.writeHead(200, { 'content-type': 'text/event-stream' });
      const out = async (o, ev) => { const b = Buffer.from(`${ev ? `event: ${ev}\n` : ''}data: ${JSON.stringify(o)}\n\n`); r.write(b.subarray(0, 9)); await new Promise(ok => setTimeout(ok, say.delay)); r.write(b.subarray(9)); };
      if (url.includes('/claude/')) {
        const e = o => out(o, o.type);
        await e({ type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model: j.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 100, output_tokens: 1, cache_read_input_tokens: 50, cache_creation_input_tokens: 0 } } });
        if (j.tools) {
          const blocks = say.turns.shift() ?? [{ type: 'text', text: 'Listo.' }];
          for (const [index, b] of blocks.entries()) {
            await e({ type: 'content_block_start', index, content_block: b.type === 'tool_use' ? { id: `t${seen.length}_${index}`, ...b, input: {} } : b.type === 'thinking' ? { ...b, thinking: '', signature: '' } : { type: 'text', text: '' } });
            await e({ type: 'content_block_delta', index, delta: b.type === 'tool_use' ? { type: 'input_json_delta', partial_json: JSON.stringify(b.input) } : b.type === 'thinking' ? { type: 'thinking_delta', thinking: b.thinking } : { type: 'text_delta', text: b.text } });
            if (b.type === 'thinking') await e({ type: 'content_block_delta', index, delta: { type: 'signature_delta', signature: 'sig' } });
            await e({ type: 'content_block_stop', index });
          }
          await e({ type: 'message_delta', delta: { stop_reason: say.stop || (blocks.some(b => b.type === 'tool_use') ? 'tool_use' : 'end_turn'), stop_sequence: null }, usage: { output_tokens: 200 } });
          await e({ type: 'message_stop' }); r.end(); return;
        }
        await e({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } });
        for (const p of parts) await e({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: p } });
        await e({ type: 'content_block_stop', index: 0 });
        await e({ type: 'message_delta', delta: { stop_reason: say.stop || 'end_turn', stop_sequence: null }, usage: { output_tokens: 20 } });
        await e({ type: 'message_stop' });
      } else if (url.includes('/openai/')) {
        const e = o => out(o, o.type);
        await e({ type: 'response.created', response: { model: j.model } }); await e({ type: 'response.reasoning_summary_text.delta', delta: 'secret thought' });
        for (const p of parts) await e({ type: 'response.output_text.delta', delta: p });
        await e({ type: say.stop ? 'response.incomplete' : 'response.completed', response: { model: j.model, incomplete_details: say.stop ? { reason: say.stop } : null, usage: { input_tokens: 150, output_tokens: 20, input_tokens_details: { cached_tokens: 50, cache_write_tokens: 0 } } } });
      } else if (url.includes('/gemini/')) {
        await out({ candidates: [{ content: { parts: [{ text: 'secret thought', thought: true }] } }] });
        for (const p of parts) await out({ candidates: [{ content: { role: 'model', parts: [{ text: p }] } }], modelVersion: j.model ?? 'gemini-3.5-flash-lite' });
        await out({ candidates: [{ finishReason: say.stop || 'STOP' }], usageMetadata: { promptTokenCount: 150, candidatesTokenCount: 20 } });
      } else {
        for (const p of parts) await out({ choices: [{ delta: { content: p } }] });
        await out({ choices: [{ delta: {}, finish_reason: say.stop || 'stop' }] });
        await out({ choices: [], usage: { prompt_tokens: 150, completion_tokens: 20 } });
        r.write('data: [DONE]\n\n');
      }
      r.end();
    });
  });
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  return { url: `http://127.0.0.1:${server.address().port}`, seen, say, close: () => { server.closeAllConnections(); server.close(); } };
}
/** A call to the computer tool, and to one of the tools of the app. */
export const use = (name, input = {}) => ({ type: 'tool_use', name, toolset_name: 'computer', input });
export const own = (name, input = {}) => ({ type: 'tool_use', name, input });
