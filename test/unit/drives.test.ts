import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, expect, test } from 'vitest';
import type { Peer } from '../../src/main/context.ts';
import { driveName, Drives, matcher, parts, ST } from '../../src/main/drives.ts';
import { expand, Pickup, safePath } from '../../src/main/pickup.ts';
import type { DriveReply, DriveRequest } from '../../src/shared/types.ts';
import { avdIds, avdPartition, parseQuick } from '../../src/shared/types.ts';

const win = process.platform === 'win32';
const peer = { isDestroyed: () => false, send() {} } as unknown as Peer;
let base: string, root: string, d: Drives, id = 0, dev: number;
type Loose = Partial<DriveRequest> & { op: DriveRequest['op'] } & Record<string, unknown>;
const op = (q: Loose, sid = 's'): Promise<DriveReply> => d.op(peer, sid, { id: ++id, deviceId: dev, fileId: 0, ...q } as DriveRequest);
const open = (p: string, disposition = 1, more: Record<string, unknown> = {}) => op({ op: 'create', path: p, disposition, desiredAccess: 0x80000000, options: 0, attributes: 0, shareAccess: 7, ...more });
const W = { desiredAccess: 0xc0000000 };

beforeEach(async () => {
  base = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'drv-'))); root = path.join(base, 'shared');
  mkdirSync(path.join(root, 'sub'), { recursive: true });
  writeFileSync(path.join(root, 'a.txt'), 'hello'); writeFileSync(path.join(base, 'secret.txt'), 'secret');
  d = new Drives();
  const r = await d.open(peer, 's', [{ path: root }, { path: path.join(base, 'nope') }]);
  expect(r.missing).toHaveLength(1);
  dev = r.drives[0]!.id;
});

test('reads, writes, resizes and renames like a Windows drive', async () => {
  expect(await open('\\missing')).toMatchObject({ status: ST.NOT_FOUND });
  expect(await open('\\a.txt', 2)).toMatchObject({ status: ST.COLLISION });
  const a = await open('\\a.txt');
  expect(a).toMatchObject({ status: 0, information: 1, stat: { size: 5, dir: false } });
  expect(Buffer.from((await op({ op: 'read', fileId: a.fileId!, offset: 1, length: 100 })).data!).toString()).toBe('ello');
  expect((await op({ op: 'read', fileId: a.fileId!, offset: 50, length: 10 })).data).toHaveLength(0);
  expect(await op({ op: 'write', fileId: a.fileId!, offset: 0, data: new Uint8Array(1) })).toMatchObject({ status: ST.ACCESS_DENIED });
  await op({ op: 'close', fileId: a.fileId! });
  expect(await op({ op: 'read', fileId: a.fileId!, offset: 0, length: 1 })).toMatchObject({ status: ST.INVALID_HANDLE });

  const n = await open('\\sub\\new.bin', 5, W);
  expect(n).toMatchObject({ status: 0, information: 2 });
  // Sent together, answered in order.
  const [, , s] = await Promise.all([op({ op: 'write', fileId: n.fileId!, offset: 0, data: Buffer.from('0123456789') }), op({ op: 'setSize', fileId: n.fileId!, size: 4 }), op({ op: 'stat', fileId: n.fileId! })]);
  expect(s.stat!.size).toBe(4);
  await op({ op: 'setBasic', fileId: n.fileId!, created: 0, accessed: 0, written: 1e12, changed: 0, attributes: 0 });
  expect((await op({ op: 'stat', fileId: n.fileId! })).stat!.written).toBe(1e12);
  expect(await op({ op: 'rename', fileId: n.fileId!, to: '\\a.txt', replace: false })).toMatchObject({ status: ST.COLLISION });
  expect(await op({ op: 'rename', fileId: n.fileId!, to: '\\moved.bin', replace: false })).toMatchObject({ status: 0 });
  expect(await op({ op: 'stat', fileId: n.fileId! })).toMatchObject({ status: 0 });
  await op({ op: 'close', fileId: n.fileId! });
  expect(readFileSync(path.join(root, 'moved.bin'), 'utf8')).toBe('0123');
  const v = await open('\\');
  expect((await op({ op: 'volume', fileId: v.fileId! })).total).toBeGreaterThan(0);
});

test('lists folders with patterns', async () => {
  const h = await open('\\', 1, { options: 1 });
  const names = async (p: string) => (await op({ op: 'list', fileId: h.fileId!, path: p })).entries!.map(e => e.name).sort();
  expect(await names('\\*')).toEqual(['.', '..', 'a.txt', 'sub']);
  expect(await names('\\A.*')).toEqual(['a.txt']);
  expect(await names('\\zzz')).toEqual([]);
  expect(await op({ op: 'list', fileId: h.fileId!, path: '\\nope\\*' })).toMatchObject({ status: ST.PATH_NOT_FOUND });
  expect(matcher('a?c.<')('abc.txt')).toBe(true);
  expect(matcher('a(b)+[c].txt')('a(b)+[c].txt')).toBe(true);
});

test('deletes only what was asked, and nothing when the connection drops', async () => {
  const f = await open('\\sub\\in', 2, W);
  await op({ op: 'close', fileId: f.fileId! });
  const dir = await open('\\sub', 1, { options: 1 });
  expect(await op({ op: 'setDelete', fileId: dir.fileId!, delete: true })).toMatchObject({ status: ST.NOT_EMPTY });
  const g = await open('\\sub\\in');
  await op({ op: 'setDelete', fileId: g.fileId!, delete: true });
  expect(existsSync(path.join(root, 'sub', 'in'))).toBe(true);
  await op({ op: 'close', fileId: g.fileId! });
  expect(existsSync(path.join(root, 'sub', 'in'))).toBe(false);
  const top = await open('\\');
  expect(await op({ op: 'setDelete', fileId: top.fileId!, delete: true })).toMatchObject({ status: ST.ACCESS_DENIED });
  const k = await open('\\a.txt');
  await op({ op: 'setDelete', fileId: k.fileId!, delete: true });
  d.end('s');
  await new Promise(r => setTimeout(r, 50));
  expect(existsSync(path.join(root, 'a.txt'))).toBe(true);
});

test('never leaves the shared folder', async () => {
  expect((await open('\\..\\secret.txt')).status).not.toBe(0);
  expect((await open('\\sub\\..\\..\\secret.txt')).status).not.toBe(0);
  expect(() => parts('a\0b')).toThrow();
  if (!win) {
    symlinkSync(path.join(base, 'secret.txt'), path.join(root, 'out'));
    symlinkSync(base, path.join(root, 'outdir'));
    symlinkSync(path.join(base, 'future'), path.join(root, 'ghost'));
    symlinkSync('sub', path.join(root, 'in'));
    expect(await open('\\out')).toMatchObject({ status: ST.ACCESS_DENIED });
    expect(await open('\\outdir\\new', 2, W)).toMatchObject({ status: ST.ACCESS_DENIED });
    expect(await open('\\ghost', 3, W)).toMatchObject({ status: ST.ACCESS_DENIED });
    expect(existsSync(path.join(base, 'future'))).toBe(false);
    expect(await open('\\in')).toMatchObject({ status: 0 });
    const a = await open('\\a.txt');
    expect(await op({ op: 'rename', fileId: a.fileId!, to: '\\outdir\\a.txt', replace: true })).toMatchObject({ status: ST.ACCESS_DENIED });
  }
  // Another window or browser cannot use this session.
  expect(await d.op({ ...peer } as Peer, 's', { id: 1, op: 'create', deviceId: dev, fileId: 0, path: '\\a.txt', disposition: 1, desiredAccess: 0, options: 0, attributes: 0, shareAccess: 0 })).toMatchObject({ status: ST.INVALID_HANDLE });
});

test('a read only folder stays as it was', async () => {
  const r = await d.open(peer, 'ro', [{ path: root, readOnly: true }]);
  dev = r.drives[0]!.id;
  const go = (p: string, disposition: number, more = {}) => op({ op: 'create', path: p, disposition, desiredAccess: 0x80000000, options: 0, attributes: 0, shareAccess: 7, ...more }, 'ro');
  for (const bad of [go('\\a.txt', 1, W), go('\\a.txt', 5), go('\\new', 2), go('\\dir', 2, { options: 1 }), go('\\a.txt', 1, { options: 0x1000 })]) expect(await bad).toMatchObject({ status: ST.READ_ONLY });
  const h = await go('\\a.txt', 1);
  for (const q of [{ op: 'setDelete', delete: true }, { op: 'rename', to: '\\b', replace: true }, { op: 'setSize', size: 0 }] as Loose[]) expect(await op({ ...q, fileId: h.fileId! }, 'ro')).toMatchObject({ status: ST.READ_ONLY });
  expect(readFileSync(path.join(root, 'a.txt'), 'utf8')).toBe('hello');
});

test('drive names suit old servers', () => {
  expect(driveName('C:\\')).toBe('C');
  expect(driveName('/home/ana/Año 2026 (fotos)')).toBe('Ano 2026 fotos');
});

test('files copied on a remote computer cannot choose where they land', async () => {
  expect(safePath('..\\..\\Windows\\x:y.txt')).toEqual(['Windows', 'x_y.txt']);
  expect(safePath('/etc/passwd')).toEqual(['etc', 'passwd']);
  expect(safePath('con.txt')).toEqual(['_con.txt']);
  let put = '';
  const p = new Pickup(u => { put = u; return Promise.resolve(); }), dest = path.join(base, 'dest');
  mkdirSync(dest); writeFileSync(path.join(dest, 'r.txt'), 'mine');
  const b = await p.begin(peer, dest);
  await p.write(peer, b, 'r.txt', Buffer.from('ab')); await p.write(peer, b, 'r.txt', Buffer.from('cd'));
  await p.write(peer, b, 'dir', null); await p.write(peer, b, 'dir\\in.txt', Buffer.from('x')); await p.write(peer, b, 'void', new Uint8Array());
  await p.end(peer, b, true);
  expect([readFileSync(path.join(dest, 'r.txt'), 'utf8'), readFileSync(path.join(dest, 'r (2).txt'), 'utf8'), readFileSync(path.join(dest, 'dir', 'in.txt'), 'utf8'), readFileSync(path.join(dest, 'void'), 'utf8')]).toEqual(['mine', 'abcd', 'x', '']);
  // A copy cut halfway does not leave half a file.
  const c = await p.begin(peer, dest);
  await p.write(peer, c, 'half.bin', Buffer.from('1')); await p.end(peer, c, false);
  expect(existsSync(path.join(dest, 'half.bin'))).toBe(false);
  // To the clipboard and back.
  const k = await p.begin(peer, null);
  await p.write(peer, k, 'ñ 1.txt', Buffer.from('uno')); await p.end(peer, k, true);
  const list = await p.offer(peer, 's', put);
  expect(list).toMatchObject([{ name: 'ñ 1.txt', size: 3 }]);
  expect(Buffer.from(await p.chunk(peer, 's', 0, 1, 10)).toString()).toBe('no');
  await expect(p.chunk({ ...peer } as Peer, 's', 0, 0, 1)).rejects.toThrow();
  await p.clean();
  expect((await expand(put)).length).toBe(0);
  const { pathToFileURL } = await import('node:url');
  writeFileSync(path.join(dest, 'an\u0303o'), '');
  expect((await expand(pathToFileURL(path.join(dest, 'an\u0303o')).href))[0]!.file.name).toBe('a\u00f1o');
  expect((await expand(pathToFileURL(root).href)).map(x => [x.file.path, x.file.name, !!x.file.isDirectory])).toEqual([[undefined, 'shared', true], ['shared', 'a.txt', false], ['shared', 'sub', true]]);
});

test('Azure links and accounts', () => {
  const w = '00000000-0000-0000-0000-000000000000', r = '11111111-1111-1111-1111-111111111111';
  expect(avdIds(`https://windows.cloud.microsoft/webclient/avd/${w}/${r}?tenant=x`)).toEqual({ workspace: w, resource: r });
  expect(avdIds('https://windows.cloud.microsoft/')).toBeNull();
  expect(avdPartition('')).toBe('persist:avd-main');
  expect(avdPartition('Ana@A.com')).toBe(avdPartition(' ana@a.com '));
  expect(avdPartition('ana@a.com')).toMatch(/^persist:avd-[0-9a-f]{16}$/);
  expect(avdPartition('ana@a.com')).not.toBe(avdPartition('ana@b.com'));
  expect(parseQuick('https://windows.cloud.microsoft/')!.protocol).toBe('avd');
});
