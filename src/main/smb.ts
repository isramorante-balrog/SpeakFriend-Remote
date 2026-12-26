import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { Duplex } from 'node:stream';
import type { FileEntry, Item } from '../shared/types.ts';
import type { Ctx, Peer } from './context.ts';
import { MAX_EDIT, type Job, type Remote } from './remote.ts';
import { Ntlm } from './ntlm.ts';
import { resolveCreds } from './resolve.ts';
import { askCreds, Cancelled, openSocket } from './ssh.ts';

// Windows shares: a client for SMB 2 and 3 with signing always on, and AES-128-GCM when the server asks for encryption.
const CMD = { negotiate: 0, session: 1, logoff: 2, tree: 3, untree: 4, create: 5, close: 6, read: 8, write: 9, ioctl: 11, echo: 13, dir: 14, set: 17 };
const OK = 0, PENDING = 0x103, MORE = 0xc0000016, NO_MORE_FILES = 0x80000006, OVERFLOW = 0x80000005, EOF = 0xc0000011;
const WHY: Record<number, string> = {
  0xc0000022: 'Permission denied', 0xc0000034: 'No such file', 0xc000003a: 'No such file', 0xc000000f: 'No such file', 0xc0000035: 'An item with that name already exists',
  0xc0000043: 'The file is in use by another program', 0xc00000cc: 'That shared folder does not exist', 0xc0000101: 'The folder is not empty', 0xc000007f: 'The disk is full',
  0xc0000257: 'This folder lives on another server (DFS). Connect to that server.', 0xc0000071: 'The password of this account has expired', 0xc0000072: 'This account is disabled', 0xc0000234: 'This account is locked',
};
const DENIED = new Set([0xc000006d, 0xc000006a, 0xc0000064, 0xc000006e]);
class SmbError extends Error { constructor(public status: number) { super(WHY[status] ?? `The server answered with error 0x${status.toString(16)}`); } }

/** AES-CMAC through CBC: the last block of the message, mixed with a derived key, comes out as the code. */
export function cmac(key: Buffer, m: Buffer): Buffer {
  const enc = (d: Buffer) => { const c = createCipheriv('aes-128-cbc', key, Buffer.alloc(16)); c.setAutoPadding(false); return Buffer.concat([c.update(d), c.final()]); };
  const dbl = (b: Buffer) => { const o = Buffer.alloc(16); for (let i = 0; i < 16; i++) o[i] = b[i]! << 1 & 255 | (i < 15 ? b[i + 1]! >> 7 : 0); if (b[0]! & 128) o[15]! ^= 0x87; return o; };
  const k1 = dbl(enc(Buffer.alloc(16))), whole = m.length > 0 && m.length % 16 === 0, d = Buffer.alloc(whole ? m.length : (m.length >> 4) + 1 << 4);
  m.copy(d);
  if (!whole) d[m.length] = 0x80;
  const k = whole ? k1 : dbl(k1), at = d.length - 16;
  for (let i = 0; i < 16; i++) d[at + i]! ^= k[i]!;
  return enc(d).subarray(at);
}
export const kdf = (key: Buffer, label: string, context: Buffer): Buffer => createHmac('sha256', key).update(Buffer.from([0, 0, 0, 1])).update(label + '\0', 'latin1').update(Buffer.from([0])).update(context).update(Buffer.from([0, 0, 0, 128])).digest().subarray(0, 16);

const u16 = (s: string) => Buffer.from(s, 'utf16le');
const time = (b: Buffer, at: number) => Math.max(0, Number(b.readBigUInt64LE(at) / 10000n) - 11644473600000);
const DIR = 0x10, LINK = 0x400;
interface Answer { status: number; head: Buffer; body: Buffer; /** The whole message: the offsets inside count from its start. */ raw: Buffer }
interface Handle { id: Buffer; tree: number; size: number; attributes: number }

class Smb {
  private next = 0n;
  private credits = 1;
  private waiting: { need: number; go: () => void }[] = [];
  private calls = new Map<bigint, { ok(a: Answer): void; no(e: Error): void }>();
  private buf: Buffer[] = [];
  private have = 0;
  private session = 0n;
  private dialect = 0;
  private signKey: Buffer | null = null;
  private seal: { out: Buffer; in: Buffer } | null = null;
  private encryptAll = false;
  private trees = new Map<string, { id: number; encrypt: boolean }>();
  private encrypted = new Set<number>();
  private preauth: Buffer = Buffer.alloc(64);
  private dead: Error | null = null;
  maxRead = 65536; maxWrite = 65536;
  onEnd: (e?: Error) => void = () => {};

  constructor(private sock: Duplex, private host: string) {
    sock.on('data', (d: Buffer) => { try { this.feed(d); } catch (e) { this.end(e as Error); } });
    sock.on('error', e => this.end(e)); sock.on('close', () => this.end());
    sock.resume();
  }
  end(e?: Error): void {
    if (this.dead) return;
    this.dead = e ?? new Error('The server closed the connection');
    for (const c of this.calls.values()) c.no(this.dead);
    for (const w of this.waiting.splice(0)) w.go();
    this.calls.clear(); this.sock.destroy(); this.onEnd(e);
  }

  private feed(d: Buffer): void {
    this.buf.push(d); this.have += d.length;
    while (this.have >= 4) {
      if (this.buf[0]!.length < 4) this.buf = [Buffer.concat(this.buf)];
      const n = this.buf[0]!.readUIntBE(1, 3) + 4;
      if (this.have < n) return;
      const all = this.buf.length === 1 ? this.buf[0]! : Buffer.concat(this.buf);
      this.buf = all.length > n ? [all.subarray(n)] : []; this.have = all.length - n;
      this.message(all.subarray(4, n));
    }
  }
  private message(m: Buffer): void {
    let sealed = false;
    if (m.readUInt32BE(0) === 0xfd534d42) {
      if (!this.seal) throw new Error('The server sent something that was not understood');
      const c = createDecipheriv('aes-128-gcm', this.seal.in, m.subarray(20, 32), { authTagLength: 16 });
      c.setAAD(m.subarray(20, 52)); c.setAuthTag(m.subarray(4, 20));
      m = Buffer.concat([c.update(m.subarray(52)), c.final()]); sealed = true;
    }
    for (let at = 0; ;) {
      const jump = m.readUInt32LE(at + 20), one = m.subarray(at, jump ? at + jump : undefined);
      this.one(one, sealed);
      if (!jump) return;
      at += jump;
    }
  }
  private one(m: Buffer, sealed: boolean): void {
    if (m.length < 64 || m.readUInt32BE(0) !== 0xfe534d42) throw new Error('The server sent something that was not understood');
    const status = m.readUInt32LE(8), id = m.readBigUInt64LE(24), call = this.calls.get(id);
    this.credits += m.readUInt16LE(14);
    this.pump();
    if (!call || status === PENDING) return;
    // Every answer after the sign in must be signed, or someone in the middle could write it.
    if (this.signKey && !sealed && m.readUInt16LE(12) !== CMD.session) {
      const copy = Buffer.from(m); copy.fill(0, 48, 64);
      if (!(m.readUInt32LE(16) & 8) || !timingSafeEqual(this.mac(copy), m.subarray(48, 64))) throw new Error('The signature of the server is not valid');
    }
    this.calls.delete(id);
    call.ok({ status, head: m.subarray(0, 64), body: m.subarray(64), raw: m });
  }
  private mac(m: Buffer): Buffer { return this.dialect >= 0x300 ? cmac(this.signKey!, m) : createHmac('sha256', this.signKey!).update(m).digest().subarray(0, 16); }

  private pump(): void { while (this.waiting.length && (this.dead || this.credits >= this.waiting[0]!.need)) { const w = this.waiting.shift()!; this.credits -= w.need; w.go(); } }

  async call(cmd: number, body: Buffer, tree = 0, size = 0, fine: number[] = [OK]): Promise<Answer> {
    const charge = this.dialect > 0x202 ? Math.max(1, Math.ceil(size / 65536)) : 1;
    await new Promise<void>(go => { this.waiting.push({ need: charge, go }); this.pump(); });
    if (this.dead) throw this.dead;
    const id = this.next; this.next += BigInt(charge);
    const h = Buffer.alloc(64);
    h.writeUInt32BE(0xfe534d42); h.writeUInt16LE(64, 4); h.writeUInt16LE(this.dialect > 0x202 ? charge : 0, 6); h.writeUInt16LE(cmd, 12); h.writeUInt16LE(charge + (this.credits < 256 ? 32 : 0), 14);
    h.writeBigUInt64LE(id, 24); h.writeUInt32LE(0xfeff, 32); h.writeUInt32LE(tree, 36); h.writeBigUInt64LE(this.session, 40);
    let m = Buffer.concat([h, body]);
    if (this.seal && (this.encryptAll || this.encrypted.has(tree))) {
      const t = Buffer.alloc(52);
      t.writeUInt32BE(0xfd534d42); randomBytes(12).copy(t, 20); t.writeUInt32LE(m.length, 36); t.writeUInt16LE(1, 42); t.writeBigUInt64LE(this.session, 44);
      const c = createCipheriv('aes-128-gcm', this.seal.out, t.subarray(20, 32), { authTagLength: 16 });
      c.setAAD(t.subarray(20));
      const x = Buffer.concat([c.update(m), c.final()]);
      c.getAuthTag().copy(t, 4); m = Buffer.concat([t, x]);
    } else if (this.signKey) { m.writeUInt32LE(8, 16); this.mac(m).copy(m, 48); }
    const n = Buffer.alloc(4); n.writeUInt32BE(m.length);
    const p = new Promise<Answer>((ok, no) => { this.calls.set(id, { ok, no }); });
    this.sock.write(Buffer.concat([n, m]));
    const watch = cmd <= CMD.session;
    if (watch) this.preauth = createHash('sha512').update(this.preauth).update(m).digest();
    const a = await p;
    if (watch && !(cmd === CMD.session && a.status === OK)) this.preauth = createHash('sha512').update(this.preauth).update(a.raw).digest();
    if (!fine.includes(a.status)) throw new SmbError(a.status);
    return a;
  }

  async login(user: { username: string; domain: string; password: string }): Promise<void> {
    const ctx = (type: number, d: Buffer) => { const h = Buffer.alloc(8); h.writeUInt16LE(type); h.writeUInt16LE(d.length, 2); return Buffer.concat([h, d, Buffer.alloc((8 - d.length % 8) % 8)]); };
    const dialects = [0x202, 0x210, 0x300, 0x302, 0x311], q = Buffer.alloc(36);
    q.writeUInt16LE(36); q.writeUInt16LE(dialects.length, 2); q.writeUInt16LE(1, 4); q.writeUInt32LE(0x44, 8); randomBytes(16).copy(q, 12); q.writeUInt32LE(112, 28); q.writeUInt16LE(2, 32);
    const list = Buffer.alloc(12); dialects.forEach((d, i) => list.writeUInt16LE(d, i * 2));
    const n = await this.call(CMD.negotiate, Buffer.concat([q, list, ctx(1, Buffer.concat([Buffer.from([1, 0, 32, 0, 1, 0]), randomBytes(32)])), ctx(2, Buffer.from([1, 0, 2, 0]))]));
    this.dialect = n.body.readUInt16LE(4);
    if (!dialects.includes(this.dialect)) throw new Error('The server only offers a version of file sharing that is not supported');
    const big = this.dialect > 0x202 && n.body.readUInt32LE(24) & 4 ? 1 << 20 : 65536;
    this.maxRead = Math.min(big, n.body.readUInt32LE(32)); this.maxWrite = Math.min(big, n.body.readUInt32LE(36));
    let gcm = false;
    if (this.dialect === 0x311) for (let i = 0, at = n.body.readUInt32LE(60); i < n.body.readUInt16LE(6); i++) { const l = n.raw.readUInt16LE(at + 2); if (n.raw.readUInt16LE(at) === 2) gcm = n.raw.readUInt16LE(at + 10) === 2; at += 8 + l + (8 - l % 8) % 8; }

    const ntlm = new Ntlm(user, { sign: true, spn: `cifs/${this.host}` });
    const setup = (blob: Buffer) => { const h = Buffer.alloc(24); h.writeUInt16LE(25); h[3] = 1; h.writeUInt32LE(0, 4); h.writeUInt16LE(88, 12); h.writeUInt16LE(blob.length, 14); return Buffer.concat([h, blob]); };
    const one = await this.call(CMD.session, setup(ntlm.negotiate()), 0, 0, [MORE]);
    this.session = one.head.readBigUInt64LE(40);
    const blob = one.raw.subarray(one.body.readUInt16LE(4), one.body.readUInt16LE(4) + one.body.readUInt16LE(6));
    const two = await this.call(CMD.session, setup(ntlm.authenticate(blob.subarray(Math.max(0, blob.indexOf('NTLMSSP\0', 0, 'latin1'))))));
    const flags = two.body.readUInt16LE(2);
    // A guest has no key to sign with, and a wrong password must not end in someone else's session.
    if (flags & 3) throw new SmbError(0xc000006d);
    const k = ntlm.sessionKey, h = this.preauth;
    if (this.dialect === 0x311) { this.signKey = kdf(k, 'SMBSigningKey', h); if (gcm) this.seal = { out: kdf(k, 'SMBC2SCipherKey', h), in: kdf(k, 'SMBS2CCipherKey', h) }; }
    else this.signKey = this.dialect >= 0x300 ? kdf(k, 'SMB2AESCMAC', Buffer.from('SmbSign\0')) : k;
    this.encryptAll = !!(flags & 4);
    if (this.encryptAll && !this.seal) throw new Error('This server asks for a kind of encryption that is not supported');
  }

  async tree(share: string): Promise<number> {
    const has = this.trees.get(share.toLowerCase());
    if (has) return has.id;
    const p = u16(`\\\\${this.host}\\${share}`), h = Buffer.alloc(8);
    h.writeUInt16LE(9); h.writeUInt16LE(72, 4); h.writeUInt16LE(p.length, 6);
    const a = await this.call(CMD.tree, Buffer.concat([h, p])), id = a.head.readUInt32LE(36), encrypt = !!(a.body.readUInt32LE(4) & 0x8000);
    if (encrypt && !this.seal) throw new Error('This server asks for a kind of encryption that is not supported');
    if (encrypt) this.encrypted.add(id);
    this.trees.set(share.toLowerCase(), { id, encrypt });
    return id;
  }
  async open(tree: number, name: string, access: number, disposition: number, options: number, share = 7): Promise<Handle> {
    const n = u16(name), h = Buffer.alloc(56);
    h.writeUInt16LE(57); h.writeUInt32LE(2, 4); h.writeUInt32LE(access >>> 0, 24); h.writeUInt32LE(share, 32); h.writeUInt32LE(disposition, 36); h.writeUInt32LE(options, 40); h.writeUInt16LE(120, 44); h.writeUInt16LE(n.length, 46);
    const a = await this.call(CMD.create, Buffer.concat([h, n.length ? n : Buffer.alloc(1)]), tree);
    return { id: Buffer.from(a.body.subarray(64, 80)), tree, size: Number(a.body.readBigUInt64LE(48)), attributes: a.body.readUInt32LE(56) };
  }
  async shut(f: Handle): Promise<void> { const h = Buffer.alloc(24); h.writeUInt16LE(24); f.id.copy(h, 8); await this.call(CMD.close, h, f.tree); }
  async with<T>(tree: number, name: string, access: number, disposition: number, options: number, run: (f: Handle) => Promise<T>): Promise<T> {
    const f = await this.open(tree, name, access, disposition, options);
    let v: T;
    try { v = await run(f); } catch (e) { await this.shut(f).catch(() => {}); throw e; }
    await this.shut(f);
    return v;
  }
  async read(f: Handle, at: number, size: number): Promise<Buffer> {
    const h = Buffer.alloc(49);
    h.writeUInt16LE(49); h[2] = 80; h.writeUInt32LE(size, 4); h.writeBigUInt64LE(BigInt(at), 8); f.id.copy(h, 16);
    const a = await this.call(CMD.read, h, f.tree, size, [OK, EOF, OVERFLOW]);
    if (a.status === EOF) return Buffer.alloc(0);
    return a.raw.subarray(a.body[2]!, a.body[2]! + a.body.readUInt32LE(4));
  }
  async write(f: Handle, at: number, d: Buffer): Promise<void> {
    const h = Buffer.alloc(48);
    h.writeUInt16LE(49); h.writeUInt16LE(112, 2); h.writeUInt32LE(d.length, 4); h.writeBigUInt64LE(BigInt(at), 8); f.id.copy(h, 16);
    const a = await this.call(CMD.write, Buffer.concat([h, d]), f.tree, d.length);
    if (a.body.readUInt32LE(4) !== d.length) throw new Error('The server did not write the whole block');
  }
  async list(f: Handle): Promise<FileEntry[]> {
    const out: FileEntry[] = [], star = u16('*'), size = Math.min(this.maxRead, 1 << 16);
    for (;;) {
      const h = Buffer.alloc(32);
      h.writeUInt16LE(33); h[2] = 1; f.id.copy(h, 8); h.writeUInt16LE(96, 24); h.writeUInt16LE(star.length, 26); h.writeUInt32LE(size, 28);
      const a = await this.call(CMD.dir, Buffer.concat([h, star]), f.tree, size, [OK, NO_MORE_FILES]);
      if (a.status === NO_MORE_FILES) return out;
      const b = a.raw.subarray(a.body.readUInt16LE(2), a.body.readUInt16LE(2) + a.body.readUInt32LE(4));
      for (let at = 0; at + 64 <= b.length;) {
        const attr = b.readUInt32LE(at + 56), name = b.subarray(at + 64, at + 64 + b.readUInt32LE(at + 60)).toString('utf16le');
        if (name !== '.' && name !== '..') out.push({ name, dir: !!(attr & DIR), link: !!(attr & LINK), size: attr & DIR ? 0 : Number(b.readBigUInt64LE(at + 40)), mtime: time(b, at + 24) });
        const jump = b.readUInt32LE(at);
        if (!jump) break;
        at += jump;
      }
    }
  }
  async set(f: Handle, cls: number, d: Buffer): Promise<void> {
    const h = Buffer.alloc(32);
    h.writeUInt16LE(33); h[2] = 1; h[3] = cls; h.writeUInt32LE(d.length, 4); h.writeUInt16LE(96, 8); f.id.copy(h, 16);
    await this.call(CMD.set, Buffer.concat([h, d]), f.tree);
  }
  async echo(): Promise<void> { await this.call(CMD.echo, Buffer.from([4, 0, 0, 0])); }

  /** The shared folders of the server, asked through its "srvsvc" pipe. */
  async shares(): Promise<string[]> {
    const tree = await this.tree('IPC$'), u32 = (...v: number[]) => { const b = Buffer.alloc(v.length * 4); v.forEach((x, i) => b.writeUInt32LE(x >>> 0, i * 4)); return b; };
    const pdu = (type: number, body: Buffer) => { const h = Buffer.from([5, 0, type, 3, 16, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0]); h.writeUInt16LE(body.length + 16, 8); return Buffer.concat([h, body]); };
    return this.with(tree, 'srvsvc', 0x12019f, 1, 0, async f => {
      const ask = async (d: Buffer): Promise<Buffer> => {
        const h = Buffer.alloc(56);
        h.writeUInt16LE(57); h.writeUInt32LE(0x11c017, 4); f.id.copy(h, 8); h.writeUInt32LE(120, 24); h.writeUInt32LE(d.length, 28); h.writeUInt32LE(65536, 44); h.writeUInt32LE(1, 48);
        const a = await this.call(CMD.ioctl, Buffer.concat([h, d]), tree, 65536, [OK, OVERFLOW]);
        let got: Buffer = Buffer.from(a.raw.subarray(a.body.readUInt32LE(32), a.body.readUInt32LE(32) + a.body.readUInt32LE(36)));
        const parts: Buffer[] = [];
        // A long answer comes in several fragments, each with its own header.
        for (;;) {
          while (got.length < 16 || got.length < got.readUInt16LE(8)) { const more = await this.read(f, 0, 65536); if (!more.length) throw new Error('The server sent something that was not understood'); got = Buffer.concat([got, more]); }
          const n = got.readUInt16LE(8), last = got[3]! & 2;
          if (got[2] === 3 || got[2] === 13) throw new SmbError(0xc0000022);
          parts.push(got.subarray(got[2] === 2 ? 24 : 16, n)); got = got.subarray(n);
          if (last) return Buffer.concat(parts);
        }
      };
      await ask(pdu(11, Buffer.concat([Buffer.from([0xb8, 0x10, 0xb8, 0x10, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0]), Buffer.from('c84f324b7016d30112785a47bf6ee18803000000045d888aeb1cc9119fe808002b10486002000000', 'hex')])));
      const host = this.host.slice(0, 200) + '\0', name = u16(host), pad = Buffer.alloc((4 - name.length % 4) % 4);
      const stub = Buffer.concat([u32(0x20000, host.length, 0, host.length), name, pad, u32(1, 1, 0x20004, 0, 0, 0xffffffff, 0)]);
      const call = Buffer.alloc(8); call.writeUInt32LE(stub.length); call.writeUInt16LE(15, 6);
      const r = await ask(pdu(0, Buffer.concat([call, stub]))), n = r.readUInt32LE(12), out: string[] = [];
      if (!n) return out;
      let at = 24 + n * 12;
      const text = () => { const l = r.readUInt32LE(at + 8), s = r.subarray(at + 12, at + 12 + l * 2).toString('utf16le').replace(/\0+$/, ''); at += 12 + l * 2; at += (4 - at % 4) % 4; return s; };
      for (let i = 0; i < n; i++) {
        const row = 24 + i * 12, type = r.readUInt32LE(row + 4), nm = r.readUInt32LE(row) ? text() : '';
        if (r.readUInt32LE(row + 8)) text();
        if ((type & 0xff) === 0 && nm) out.push(nm);
      }
      return out;
    });
  }
  async bye(): Promise<void> { await Promise.race([this.call(CMD.logoff, Buffer.from([4, 0, 0, 0])), new Promise(ok => { setTimeout(ok, 1000); })]).catch(() => {}); this.end(); }
}

const READ = 0x80, LISTING = 0x100081, ALL_READ = 0x120089, WRITE = 0x120196, DELETE = 0x10080;
const F = { dir: 1, file: 0x40, sync: 0x20 };

/** Paths look like /share/folder/file; the top of the tree is the list of shared folders. */
export class SmbRemote implements Remote {
  parallel = 2;
  private constructor(private s: Smb) {}
  static async open(ctx: Ctx, peer: Peer, item: Item, onClose: (d?: string) => void): Promise<SmbRemote> {
    const c = await askCreds(ctx, peer, item, resolveCreds(ctx.doc(), item));
    if (!c) throw new Cancelled();
    const s = new Smb(await openSocket(ctx, peer, item), item.host);
    try { await s.login(c); }
    catch (e) { s.end(); throw e instanceof SmbError && DENIED.has(e.status) ? new Error(`AUTH_FAILED: ${c.domain ? c.domain + '\\' : ''}${c.username}@${item.host}`) : e; }
    s.onEnd = e => onClose(e?.message);
    return new SmbRemote(s);
  }
  private async at(p: string): Promise<{ tree: number; name: string }> {
    const [share, ...rest] = p.split('/').filter(Boolean);
    if (!share) throw new Error('Choose a shared folder first');
    // These have a meaning of their own for Windows.
    if (rest.some(x => x === '..' || /[\\:*?"<>|\0]/.test(x))) throw new Error('Invalid character in the name');
    return { tree: await this.s.tree(share), name: rest.join('\\') };
  }
  home() { return Promise.resolve('/'); }
  ping() { return this.s.echo(); }
  async list(p: string) {
    const clean = '/' + (p || '/').split('/').filter(x => x && x !== '.').join('/');
    if (clean === '/') return { path: '/', entries: (await this.s.shares()).map(name => ({ name, dir: true, link: false, size: 0, mtime: 0 })) };
    const { tree, name } = await this.at(clean);
    return { path: clean, entries: await this.s.with(tree, name, LISTING, 1, F.dir | F.sync, f => this.s.list(f)) };
  }
  async mkdir(p: string) { const { tree, name } = await this.at(p); await this.s.with(tree, name, READ, 2, F.dir | F.sync, () => Promise.resolve()); }
  async rename(a: string, b: string) {
    const x = await this.at(a), y = await this.at(b);
    if (x.tree !== y.tree) throw new Error('Moving between shared folders is not possible. Copy it instead.');
    const n = u16(y.name), h = Buffer.alloc(20); h.writeUInt32LE(n.length, 16);
    await this.s.with(x.tree, x.name, DELETE, 1, F.sync, f => this.s.set(f, 10, Buffer.concat([h, n])));
  }
  private async kill(p: string, option: number) { const { tree, name } = await this.at(p); if (!name) throw new Error('Permission denied'); await this.s.with(tree, name, DELETE, 1, option | F.sync | 0x200000, f => this.s.set(f, 13, Buffer.from([1]))); }
  unlink(p: string) { return this.kill(p, 0); }
  rmdir(p: string) { return this.kill(p, F.dir); }
  chmod(): Promise<void> { return Promise.reject(new Error('Windows shares have no permissions of this kind')); }
  async read(p: string) {
    const { tree, name } = await this.at(p);
    return this.s.with(tree, name, ALL_READ, 1, F.file | F.sync, async f => {
      if (f.size > MAX_EDIT) throw new Error('The file is too large to edit here (5 MB limit). Download it instead.');
      const out: Buffer[] = [];
      for (let at = 0; at < f.size;) { const d = await this.s.read(f, at, Math.min(this.s.maxRead, f.size - at)); if (!d.length) break; out.push(Buffer.from(d)); at += d.length; }
      return Buffer.concat(out);
    });
  }
  async write(p: string, b: Buffer) {
    const { tree, name } = await this.at(p);
    await this.s.with(tree, name, WRITE, 5, F.file | F.sync, async f => { for (let at = 0; at < b.length; at += this.s.maxWrite) await this.s.write(f, at, b.subarray(at, at + this.s.maxWrite)); });
  }
  /** Several blocks travel at once, or the distance to the server would set the speed. */
  private async lanes(size: number, step: number, j: Job, move: (at: number, n: number) => Promise<void>): Promise<void> {
    let at = 0, bad = false;
    const lane = async () => { while (at < size && !bad) { if (j.signal.aborted) throw new Cancelled(); const p = at, n = Math.min(step, size - p); at += n; try { await move(p, n); } catch (e) { bad = true; throw e; } j.progress(n); } };
    const r = await Promise.allSettled(Array.from({ length: 6 }, lane)), e = r.find(x => x.status === 'rejected');
    if (e) throw e.reason;
  }
  async get(remote: string, target: string, _s: number, j: Job) {
    const { tree, name } = await this.at(remote), h = await fs.open(target, 'w');
    try {
      await this.s.with(tree, name, ALL_READ, 1, F.file | F.sync, f => this.lanes(f.size, this.s.maxRead, j, async (at, n) => {
        for (let k = 0; k < n;) { const d = await this.s.read(f, at + k, n - k); if (!d.length) throw new Error('The file changed while it was being copied'); await h.write(d, 0, d.length, at + k); k += d.length; }
      }));
    } finally { await h.close(); }
  }
  async put(local: string, remote: string, size: number, j: Job) {
    const { tree, name } = await this.at(remote), h = await fs.open(local, 'r');
    try {
      await this.s.with(tree, name, WRITE, 5, F.file | F.sync, f => this.lanes(size, this.s.maxWrite, j, async (at, n) => {
        const b = Buffer.alloc(n), r = await h.read(b, 0, n, at);
        if (r.bytesRead !== n) throw new Error(`${path.basename(local)} changed while it was being copied`);
        await this.s.write(f, at, b);
      }));
    } finally { await h.close(); }
  }
  close() { this.s.onEnd = () => {}; void this.s.bye(); }
}
