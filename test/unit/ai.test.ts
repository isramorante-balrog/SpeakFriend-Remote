import { afterEach, beforeEach, expect, test } from 'vitest';
import { newItem, type AiAsk, type AiProvider, type Doc } from '../../src/shared/types.ts';
import { checkUrl, price, type Fetch } from '../../src/main/ai.ts';
import { Assistant } from '../../src/main/assistant.ts';
import { HIDDEN, mask } from '../../src/main/mask.ts';
import { redact } from '../../src/main/resolve.ts';
import { emptyDoc, mergeDocs } from '../../src/main/vault.ts';
import { aiServer } from '../ai-server.mjs';

test('keys and passwords are hidden, and what surrounds them is not', () => {
  const hide: [string, string][] = [
    ['DB_PASSWORD=Hunter2x', 'Hunter2x'], ["password: 'con espacios dentro'", 'espacios'], ['"client_secret": "abc\\"def-123"', 'def-123'], ['contraseña = Señora99', 'Señora99'], ['Clave: 12ab', '12ab'],
    ['export AWS_SECRET_ACCESS_KEY=wJalrXUtnFEMI/K7MDENG', 'K7MDENG'], ['id AKIAIOSFODNN7EXAMPLE fin', 'IOSFODNN7'], ['git clone https://ana:s3cr3t0@github.com/x', 's3cr3t0'], ['Authorization: Bearer abc.def.ghi', 'abc.def'], ['curl -u ana:p4ss https://x', 'p4ss'],
    ['mysql -h db -u root -pMiClave base', 'MiClave'], ['sshpass -p "otra clave" ssh x', 'otra clave'], ['tool --password=zzz9 --verbose', 'zzz9'], ['tool --api-key zzz9k', 'zzz9k'], ['ana:$6$salt$abcdefghijklmnopqrstuvwxyz0123:19000', 'abcdefghij'],
    ["ConvertTo-SecureString 'P@ss w' -AsPlainText", 'P@ss'], ['net user ana Nueva1! /add', 'Nueva1!'], ["CREATE USER x IDENTIFIED BY 'qwe123'", 'qwe123'], ['<password>xml1</password>', 'xml1'], ['token eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.c2lnbmF0dXJl', 'eyJzdWIi'],
    ['ANTHROPIC sk-ant-api03-abcdefghijklmnop y', 'api03'], ['ghp_abcdefghijklmnopqrstuvwxyz123456', 'ghp_abc'], ['AccountKey=abc123==;Endpoint=x', 'abc123'], ['-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1r\nQUJD\n-----END OPENSSH PRIVATE KEY-----\nluego', 'b3Blbn'], ['-----BEGIN RSA PRIVATE KEY-----\nMIIEcortada', 'MIIE'],
  ];
  for (const [t, s] of hide) { const r = mask(t); expect(r.text, t).not.toContain(s); expect(r.text, t).toContain(HIDDEN); expect(r.count, t).toBeGreaterThan(0); expect(mask(r.text), t).toEqual({ text: r.text, count: 0 }); }
  for (const t of ['df -h /var 91%', 'ssh ana@10.0.0.1 -p 2222', 'systemctl status nginx', 'mkdir -p /srv/datos', 'Failed password for root from 10.0.0.9 port 22', 'http://10.0.0.1:8080/ruta', 'net user ana /domain']) expect(mask(t).text).toBe(t);
  expect(mask('entra con Zapato-Azul ya', ['Zapato-Azul'])).toEqual({ text: `entra con ${HIDDEN} ya`, count: 1 });
  expect(mask('-----BEGIN RSA PRIVATE KEY-----\nx\n-----END RSA PRIVATE KEY-----\nluego').text).toBe(`${HIDDEN}\nluego`);
  const t0 = performance.now(); mask('a-b_password'.repeat(20000)); mask('A'.repeat(200000)); mask('-----BEGIN '.repeat(20000)); expect(performance.now() - t0).toBeLessThan(3000);
});

test('plain http only reaches this computer and private networks', () => {
  for (const u of ['http://127.0.0.1:11434/v1/', 'http://localhost:1/v1', 'http://192.168.1.5/v1', 'http://[::1]:1/v1', 'http://nas.local/v1', 'https://ia.empresa.com/v1']) expect(checkUrl(u)).toBe(u.replace(/\/$/, ''));
  for (const u of ['http://ia.empresa.com/v1', 'http://8.8.8.8/v1', 'http://127.0.0.1.evil.com/v1', 'ftp://127.0.0.1', 'https://a:b@x.com', 'nada', 'http://172.32.0.1/']) expect(() => checkUrl(u)).toThrow('AI_URL');
});

test('prices, with the discount for what was cached', () => {
  expect(price('claude', 'claude-haiku-5-5', 6000, 1000)).toBeCloseTo(0.0011, 6);
  expect(price('claude', 'claude-opus-5-6', 10000, 0, 9000)).toBeCloseTo(0.0058, 6);
  expect(price('claude', 'claude-haiku-5-5', 200000, 0)).toBeCloseTo(0.1, 6);
  expect(price('openai', 'gpt-6-luna', 6000, 1000)).toBeCloseTo(0.0011, 6); expect(price('openai', 'gpt-6-luna', 300000, 1000)).toBeCloseTo(0.06075, 6); expect(price('openai', 'gpt-6.2-sol', 10000, 0, 8000, 1000)).toBeCloseTo(0.0053, 6);
  expect(price('local', 'x', 1e6, 1e6)).toBe(0); expect(price('gemini', 'gemini-9', 1, 1)).toBeUndefined();
});

let srv: Awaited<ReturnType<typeof aiServer>>, doc: Doc, a: Assistant, logs: { ok: boolean; detail?: string }[], got: string;
const peer = { send: (_c: string, _r: string, t: string) => { got += t; }, isDestroyed: () => false } as never;
const q = (x: Partial<AiAsk> = {}): AiAsk => ({ itemId: 'a', question: '¿Qué pasa?', attach: [{ kind: 'terminal', label: 'web', text: 'disco lleno, clave: hola123' }], provider: 'claude', ...x });
beforeEach(async () => {
  srv = await aiServer(); doc = emptyDoc(); logs = []; got = '';
  const c = (id: string, parentId: string | null, ai = true) => newItem({ id, parentId, name: id, protocol: 'ssh', updatedAt: 1, options: ai ? { ai } : {} });
  doc.items = [newItem({ id: 'A', kind: 'folder', name: 'Cliente A' }), newItem({ id: 'B', kind: 'folder', name: 'Cliente B' }), c('a', 'A'), c('a2', 'A'), c('b', 'B'), c('no', 'B', false)];
  doc.items[2]!.password = 'Zapato-Azul'; doc.ai.keys = { claude: 'sk-ant-xxxxxxxxxxxxxxxxxxxx', openai: 'sk-proj-clave', gemini: 'AIza-clave' }; doc.ai.models.local = 'llama'; doc.ai.localUrl = `${srv.url}/local`;
  a = new Assistant({ doc: () => doc, find: id => { const i = doc.items.find(x => x.id === id); if (!i) throw new Error('gone'); return i; }, commit: () => Promise.resolve(), fetch: fetch as Fetch, log: e => logs.push(e), home: srv.url });
});
afterEach(() => srv.close());
const last = () => srv.seen.at(-1)!;

test.each<AiProvider>(['claude', 'openai', 'gemini', 'local'])('%s answers as it writes, and the conversation goes on', async provider => {
  const c = await a.ask(peer, 'r1', q({ provider, image: new Uint8Array([1, 2, 3]) }));
  expect(got).toBe('Revisa el disco:\n\n```bash\ndf -h\n```\nñ fin');
  expect(c.messages.map(m => m.role)).toEqual(['user', 'assistant']); expect(c.messages[1]).toMatchObject({ text: got, in: 150, out: 20, provider });
  const sent = JSON.stringify(last().body);
  expect(sent).toContain('AQID'); expect(sent).toContain('disco lleno'); expect(sent).not.toMatch(/hola123|Zapato/);
  if (provider === 'claude') { expect(last().headers.authorization).toBe('Bearer sk-ant-xxxxxxxxxxxxxxxxxxxx'); expect(last().body).toMatchObject({ model: 'claude-haiku-5-5', cache_control: { type: 'ephemeral' } }); expect(last().body.fallbacks).toBeUndefined(); }
  if (provider === 'openai') { expect(last().url).toBe('/openai/v1/responses'); expect(last().headers.authorization).toBe('Bearer sk-proj-clave'); expect(last().body).toMatchObject({ model: 'gpt-6-luna', store: false }); }
  if (provider === 'gemini') { expect(last().url).toBe('/gemini/v1beta/models/gemini-3.5-flash-lite:streamGenerateContent?alt=sse'); expect(last().headers['x-goog-api-key']).toBe('AIza-clave'); expect(last().body.store).toBe(false); }
  // The picture is remembered while the app is open, and never saved.
  expect(JSON.stringify(doc)).not.toContain('AQID');
  await a.ask(peer, 'r2', q({ provider, chatId: c.id, question: 'y ahora', attach: [] }));
  expect((last().body.messages ?? last().body.contents ?? last().body.input)!.length).toBe(provider === 'local' ? 4 : 3); expect(JSON.stringify(last().body)).toContain('AQID');
  a.closeAll();
  expect(a.preview(q({ provider, chatId: c.id })).images).toBe(0);
  expect(doc.chats).toHaveLength(1); expect(logs.every(l => l.ok)).toBe(true);
  expect((await a.models(provider)).map(m => m.id)).toEqual([{ claude: 'claude-haiku-5-5', openai: 'gpt-6-luna', gemini: 'gemini-3.5-flash-lite', local: 'llama' }[provider]]);
});

test('nothing leaves without permission, and a ban on a folder wins', async () => {
  await expect(a.ask(peer, 'r', q({ itemId: 'no' }))).rejects.toThrow('AI_OFF');
  doc.items[0]!.options.aiOff = true;
  await expect(a.ask(peer, 'r', q())).rejects.toThrow('AI_BANNED');
  expect(() => a.preview(q())).toThrow('AI_BANNED'); expect(() => a.copy(q())).toThrow('AI_BANNED');
  await expect(a.ask(peer, 'r', q({ itemId: 'local' }))).rejects.toThrow('AI_OFF');
  expect(a.place('a')).toMatchObject({ allowed: 'banned', by: 'Cliente A' }); expect(srv.seen).toHaveLength(0);
});

test('projects share notes, sources and conversations, and never mix', async () => {
  const src = (id: string, text: string, on = true) => ({ id, name: id, text, size: 0, on });
  a.saveProject({ id: 'pa', updatedAt: 0, name: 'A', notes: 'NOTA-A', sources: [src('s1', 'FUENTE-1 password=abc999'), src('s2', 'FUENTE-2', false)], items: ['A'] });
  a.saveProject({ id: 'pb', updatedAt: 0, name: 'B', notes: 'NOTA-B', sources: [], items: ['b'] });
  const c = await a.ask(peer, 'r', q());
  expect(last().body.system).toContain('NOTA-A'); expect(last().body.system).toContain('FUENTE-1'); expect(last().body.system).not.toMatch(/FUENTE-2|NOTA-B|abc999/);
  await a.ask(peer, 'r', q({ itemId: 'a2', chatId: c.id }));
  await expect(a.ask(peer, 'r', q({ itemId: 'b', chatId: c.id }))).rejects.toThrow('AI_SCOPE');
  expect(a.place('b').chats).toHaveLength(0); expect(a.place('a2').chats).toHaveLength(1);
  // A new conversation keeps the notes and leaves out what was said.
  await a.ask(peer, 'r', q({ question: 'otra', attach: [] }));
  expect(last().body.messages).toHaveLength(1); expect(last().body.system).toContain('NOTA-A');
  // Saving without the text keeps it, and a connection moves instead of being in two.
  a.saveProject({ ...redact(doc).projects[0]!, notes: 'x' }); expect(doc.projects[0]!.sources[0]!.text).toContain('FUENTE-1');
  a.saveProject({ ...doc.projects[1]!, items: ['b', 'A'] }); expect(doc.projects[0]!.items).toEqual([]);
  expect(a.place('a').chats).toHaveLength(0);
  a.deleteProject('pa'); expect(doc.chats).toHaveLength(0);
});

test('a long conversation is summarised once, before asking', async () => {
  const c = await a.ask(peer, 'r', q());
  for (let i = 0; i < 6; i++) c.messages.push({ role: i % 2 ? 'assistant' : 'user', at: i, text: `viejo${i} `.repeat(2500) });
  expect(a.preview(q({ chatId: c.id })).summary).toBe(true);
  srv.seen.length = 0; srv.say.text = 'RESUMEN corto';
  await a.ask(peer, 'r', q({ chatId: c.id }));
  expect(srv.seen).toHaveLength(2); expect(JSON.stringify(srv.seen[0]!.body)).toContain('viejo0');
  const body = JSON.stringify(last().body); expect(body).toContain('RESUMEN corto'); expect(body).not.toContain('viejo0'); expect(body).toContain('viejo5');
  expect(last().body.messages![0]!.role).toBe('user'); expect(doc.chats[0]!.messages).toHaveLength(10);
});

test('the monthly cap stops new questions, and a stopped answer keeps what arrived', async () => {
  doc.ai.cap = 1; doc.ai.spent = { month: new Date().toISOString().slice(0, 7), usd: 1 };
  await expect(a.ask(peer, 'r', q())).rejects.toThrow('AI_CAP');
  await a.ask(peer, 'r', q({ provider: 'local' }));
  doc.ai.spent.month = '2020-01'; await a.ask(peer, 'r', q()); expect(doc.ai.spent.usd).toBeCloseTo((100 * 0.1 + 50 * 0.01 + 20 * 0.5) / 1e6, 5);
  srv.say.delay = 60; srv.say.chunks = 12; got = '';
  const p = a.ask(peer, 'r9', q()); while (!got) await new Promise(ok => setTimeout(ok, 10)); a.stop('r9');
  expect((await p).messages[1]!.end).toBe('stopped');
  const p2 = a.ask(peer, 'r9', q()); a.closeAll(); await expect(p2).rejects.toThrow('CANCELLED');
});

test('errors of the service are explained, and what was asked is not saved', async () => {
  for (const [status, code] of [[401, 'AI_KEY'], [404, 'AI_MODEL'], [400, 'AI_FAILED'], [429, 'AI_LIMIT']] as const) for (const provider of ['claude', 'gemini', 'local'] as const) { srv.say.status = status; await expect(a.ask(peer, 'r', q({ provider }))).rejects.toThrow(`${code}: no way`); }
  srv.say.status = 0; srv.say.stop = 'refusal'; expect((await a.ask(peer, 'r', q())).messages[1]!.end).toBe('refused');
  doc.ai.localUrl = 'http://127.0.0.1:1/v1'; await expect(a.ask(peer, 'r', q({ provider: 'local' }))).rejects.toThrow('AI_NET: 127.0.0.1:1');
  expect(doc.chats).toHaveLength(1);
}, 20000);

test('the interface gets no keys, conversations or source texts, and two computers keep both sides', () => {
  a.saveProject({ id: 'p', updatedAt: 0, name: 'A', notes: '', sources: [{ id: 's', name: 's', text: 'TEXTO-LARGO', size: 0, on: true }], items: [] });
  doc.chats.push({ id: 'c', createdAt: 1, updatedAt: 1, scope: 'item:a', title: 'T-SECRETO', messages: [] });
  const r = redact(doc); expect(JSON.stringify(r)).not.toMatch(/sk-ant|AIza|TEXTO-LARGO|T-SECRETO|Zapato/); expect(r.ai.has).toEqual({ claude: true, openai: true, gemini: true });
  const other = emptyDoc(); other.ai = { ...other.ai, keys: { gemini: 'otra' }, at: 5, spent: { month: '2026-12', usd: 2 } }; doc.ai.spent = { month: '2026-12', usd: 3 }; other.chats.push({ id: 'd', createdAt: 1, updatedAt: 1, scope: 'item:a', title: '', messages: [] });
  const m = mergeDocs(doc, other); expect(m.chats.map(c => c.id).sort()).toEqual(['c', 'd']); expect(m.ai.keys).toEqual({ gemini: 'otra' }); expect(m.ai.spent.usd).toBe(3);
});
