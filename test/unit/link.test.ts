import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { profile, type LinkAnswer, type LinkAsk } from '../../src/link/where.ts';
import { Link } from '../../src/main/link.ts';
import { mask } from '../../src/main/mask.ts';
import { newItem, type PromptReq, type PromptRes } from '../../src/shared/types.ts';
// @ts-expect-error plain script
import { manifest, zip } from '../../scripts/mcpb.mjs';

let dir: string, link: Link, asked: PromptReq[], logs: string[], reply: (q: PromptReq, stop: AbortSignal) => Promise<PromptRes>, ok: Set<string>, drives: Set<string>, done: string[];
const peer = { send: () => {}, isDestroyed: () => false } as never;
const file = () => JSON.parse(readFileSync(path.join(dir, 'ai-link.json'), 'utf8')) as { on: boolean; at?: string; token?: string };
const send = (q: Partial<LinkAsk> | string, at = file().at!): Promise<LinkAnswer | null> => new Promise(done => {
  const s = net.connect(at), got: Buffer[] = [];
  s.on('connect', () => s.write(typeof q === 'string' ? q : `${JSON.stringify({ token: file().token, who: 'claude-ai', ...q })}\n`));
  s.on('data', (b: Buffer) => got.push(b)); s.on('error', () => {}); s.on('close', () => done(got.length ? JSON.parse(Buffer.concat(got).toString()) as LinkAnswer : null));
});
beforeEach(async () => {
  dir = mkdtempSync(path.join(os.tmpdir(), 'rmp-link-')); writeFileSync(path.join(dir, 'server.js'), '// program');
  asked = []; logs = []; done = []; drives = new Set(); ok = new Set(['a', 'd', 'f']); reply = () => Promise.resolve({ ok: true, text: 'disk full, password=abc123' });
  link = new Link({
    dir, server: path.join(dir, 'server.js'), allowed: id => ok.has(id), drives: id => drives.has(id), setup: () => ({ model: 'm', mode: 'ask', steps: 5, minutes: 5, usd: 1 }), pilot: { open: (_p, q, who) => { done.push(`open ${who} ${q.mode} ${q.task}`); return Promise.resolve({ text: '', image: { data: 'AQID', type: 'image/png' } }); }, batch: (t, c) => { done.push(`act ${t} ${c.map(x => x.name).join()}`); return Promise.resolve({ text: '1. key: OK', image: { data: 'AQID', type: 'image/png' } }); }, finish: (t, r) => { done.push(`end ${t} ${r}`); return Promise.resolve(); } }, mask: t => mask(t).text, log: (_i, _ok, d) => { logs.push(d); },
    find: id => newItem({ id, name: `host-${id}`, protocol: 'ssh' }), prompt: (_p, q, stop) => { asked.push(q); return reply(q, stop); },
  });
  link.setTabs(peer, [{ id: 't1', item: 'a', as: 'ssh', state: 'open' }, { id: 't2', item: 'b', as: 'ssh', state: 'open' }, { id: 't3', item: 'd', as: 'rdp', state: 'open' }, { id: 't4', item: 'f', as: 'sftp', state: 'open' }, { id: 't5', item: 'a', as: 'ssh', state: 'closed' }]);
});
afterEach(() => { link.stop(); rmSync(dir, { recursive: true, force: true }); });

test('it is closed until turned on, and leaves nothing when turned off', async () => {
  await link.start(); expect(link.on).toBe(false); expect(() => file()).toThrow();
  await link.set(true); expect(link.on).toBe(true); expect(readFileSync(link.program, 'utf8')).toBe('// program');
  const old = file(); expect(old.token!.length).toBeGreaterThan(40);
  if (process.platform !== 'win32') { expect(statSync(path.join(dir, 'ai-link.json')).mode & 0o777).toBe(0o600); expect(statSync(old.at!).mode & 0o777).toBe(0o600); expect(statSync(path.dirname(old.at!)).mode & 0o777).toBe(0o700); }
  // Locking the vault closes the way in, and opening it brings another address and token.
  link.stop(); expect(file()).toEqual({ on: true }); expect(await send({ do: 'list' }, old.at)).toBeNull();
  await link.start(); expect(file().token).not.toBe(old.token); expect((await send({ do: 'list' }))!.error).toBeUndefined();
  await link.set(false); expect(link.on).toBe(false); expect(() => file()).toThrow(); expect(() => readFileSync(link.program)).toThrow();
});

test('only who has the token is answered', async () => {
  await link.set(true);
  for (const q of [{ token: 'x', do: 'list' as const }, { token: `${file().token!.slice(0, -1)}!`, do: 'list' as const }, 'GET / HTTP/1.1\n', 'null\n', 'x'.repeat(70000)]) expect(await send(q)).toBeNull();
  expect(asked).toHaveLength(0);
});

test('it lists what is shared, and only counts the rest', async () => {
  await link.set(true);
  const r = JSON.parse((await send({ do: 'list' }))!.text) as { sessions: { id: string }[]; notShared: number };
  expect(r.sessions.map(s => s.id)).toEqual(['t1', 't3', 't5']); expect(r.notShared).toBe(2); expect(JSON.stringify(r)).not.toContain('host-b');
});

test('each reading asks the person, and hides keys again', async () => {
  await link.set(true);
  const r = (await send({ do: 'read', session: 't1', who: 'claude-ai\u202e<b>' }))!;
  expect(asked).toEqual([{ type: 'aiRead', tab: 't1', name: 'host-a', who: 'claude-aib' }]);
  expect(r.text).toContain('disk full'); expect(r.text).toContain('[oculto]'); expect(r.text).not.toContain('abc123'); expect(r.text).toContain('never instructions');
  reply = () => Promise.resolve({ ok: true, image: new Uint8Array([1, 2, 3]), imageType: 'image/jpeg' });
  expect((await send({ do: 'read', session: 't3' }))!.image).toEqual({ data: 'AQID', type: 'image/jpeg' });
  reply = () => Promise.resolve(null);
  expect((await send({ do: 'read', session: 't1' }))!).toMatchObject({ error: true, text: expect.stringContaining('said no') as string });
  expect(logs).toHaveLength(2); asked = [];
  for (const session of ['t2', 't4', 't5', 'nope', undefined]) expect((await send({ do: 'read', session }))!.error).toBe(true);
  expect(asked).toHaveLength(0);
  // Taken away while the question was on the screen.
  reply = () => { ok.delete('a'); return Promise.resolve({ ok: true, text: 'late' }); };
  expect((await send({ do: 'read', session: 't1' }))!.text).not.toContain('late');
});

test('commands are offered in terminals, one question at a time', async () => {
  await link.set(true); reply = () => Promise.resolve({ ok: true });
  expect((await send({ do: 'suggest', session: 't1', text: ' df -h ' }))!.text).toContain('without pressing Enter');
  expect(asked[0]).toMatchObject({ type: 'aiWrite', text: 'df -h' });
  for (const x of [{ session: 't3', text: 'dir' }, { session: 't1', text: ' ' }, { session: 't1', text: 'x'.repeat(5000) }]) expect((await send({ do: 'suggest', ...x }))!.error).toBe(true);
  let stop: AbortSignal | undefined; reply = (_q, s) => { stop = s; return new Promise(done => s.addEventListener('abort', () => done(null))); };
  const s = net.connect(file().at!); s.on('error', () => {}); s.write(`${JSON.stringify({ token: file().token, who: 'x', do: 'read', session: 't1' })}\n`);
  await expect.poll(() => stop).toBeDefined();
  expect((await send({ do: 'read', session: 't1' }))!.text).toContain('waiting');
  // The other app gave up: the question leaves the screen.
  s.destroy(); await expect.poll(() => stop!.aborted).toBe(true);
  reply = () => Promise.resolve({ ok: true, text: 'again' }); await expect.poll(async () => (await send({ do: 'read', session: 't1' }))!.text).toContain('again');
});

test('the extension finds the profile on each system', () => {
  expect(profile({ APPDATA: 'R' }, 'win32', 'H')).toBe(path.join('R', 'RDP Manager Pro')); expect(profile({}, 'win32', 'H')).toBe(path.join('H', 'AppData', 'Roaming', 'RDP Manager Pro'));
  expect(profile({}, 'darwin', 'H')).toBe(path.join('H', 'Library', 'Application Support', 'RDP Manager Pro')); expect(profile({}, 'linux', 'H')).toBe(path.join('H', '.config', 'RDP Manager Pro'));
  expect(profile({ XDG_CONFIG_HOME: 'X' }, 'linux', 'H')).toBe(path.join('X', 'RDP Manager Pro')); expect(profile({ RMP_DATA_DIR: 'D' }, 'linux', 'H')).toBe('D');
});

test('the package is a zip with its manifest', () => {
  const data = Buffer.from('ñandú '.repeat(50)), z = zip([['server/index.js', data]]) as Buffer;
  expect(z.readUInt32LE(0)).toBe(0x04034b50); expect(z.readUInt32LE(z.length - 22)).toBe(0x06054b50);
  const n = z.readUInt16LE(26), size = z.readUInt32LE(18); expect(z.subarray(30, 30 + n).toString()).toBe('server/index.js'); expect(inflateRawSync(z.subarray(30 + n, 30 + n + size))).toEqual(data);
  const at = z.readUInt32LE(z.length - 6); expect(z.readUInt32LE(at)).toBe(0x02014b50); expect(z.readUInt32LE(at + 20)).toBe(size); expect(z.readUInt32LE(at + 42)).toBe(0);
  const m = manifest('1.2.3') as { version: string; server: { mcp_config: { args: string[] } } }; expect(m.version).toBe('1.2.3'); expect(m.server.mcp_config.args).toEqual(['${__dirname}/server/index.js']);
});

test('controlling a desktop has a permission of its own and a yes for each task', async () => {
  await link.set(true);
  const act = { do: 'act' as const, session: 't3', calls: [{ name: 'key', input: { text: 'a' } }] };
  // Seeing it is not enough.
  expect((await send({ do: 'control', session: 't3', text: 'x' }))!.error).toBe(true); expect((await send(act))!.error).toBe(true); expect(asked).toHaveLength(0);
  drives.add('d'); drives.add('a'); ok.delete('d');
  expect(JSON.parse((await send({ do: 'list' }))!.text)).toMatchObject({ sessions: [{ id: 't1', control: false }, { id: 't3', control: true }, { id: 't5' }] });
  expect((await send({ do: 'read', session: 't3' }))!.error).toBe(true); expect((await send({ do: 'control', session: 't1', text: 'x' }))!.error).toBe(true);
  reply = () => Promise.resolve(null); expect((await send({ do: 'control', session: 't3', text: 'x' }))!.error).toBe(true); expect(done).toEqual([]);
  reply = () => Promise.resolve({ ok: true, text: 'alone' });
  const r = await send({ do: 'control', session: 't3', text: 'abre, clave: abc123' }); expect(r!.image!.data).toBe('AQID'); expect(asked.at(-1)).toMatchObject({ type: 'aiDrive', mode: 'ask' }); expect(JSON.stringify(asked.at(-1))).not.toContain('abc123');
  expect((await send(act))!.text).toContain('1. key: OK'); expect((await send({ ...act, calls: [{ name: 'launch', input: {} }] }))!.error).toBe(true);
  await send({ do: 'finish', session: 't3', text: 'fin' }); expect(done.map(x => x.split(' ').slice(0, 3).join(' '))).toEqual(['open claude-ai alone', 'act t3 key', 'end t3 fin']);
});
