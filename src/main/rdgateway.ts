import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Duplex } from 'node:stream';
import type tls from 'node:tls';
import { WebSocket } from 'ws';
import type { Item } from '../shared/types.ts';
import type { Ctx, Peer } from './context.ts';
import { Ntlm } from './ntlm.ts';
import type { Creds } from './resolve.ts';
import { Cancelled, openSocket } from './ssh.ts';
import { trustTls } from './trust.ts';

// RD Gateway over WebSocket (MS-TSGU), the transport used since Windows Server 2012 R2.
const T = { hello: 1, helloAnswer: 2, tunnel: 4, tunnelAnswer: 5, auth: 6, authAnswer: 7, channel: 8, channelAnswer: 9, data: 10, service: 11, keepalive: 13, close: 16, closeAnswer: 17 };

const WHY: Record<number, string> = {
  0x5: 'The RD Gateway denied access to this account', 0x59d8: 'The RD Gateway had an internal error',
  0x59da: 'The RD Gateway does not allow this account to reach that computer', 0x59db: 'The RD Gateway does not allow this account to connect',
  0x59dd: 'The RD Gateway could not reach that computer', 0x59e6: 'The RD Gateway has too many connections', 0x59ed: 'The RD Gateway denied access because of its health policy',
  0x59f6: 'The RD Gateway closed the session because its time ran out', 0x59f8: 'The RD Gateway denied access to this account', 0x59f9: 'The RD Gateway asks for a sign in method that is not supported',
};
export const gatewayError = (code: number): string => WHY[code & 0xffff] ?? `The RD Gateway answered with error 0x${(code >>> 0).toString(16)}`;

export function packet(type: number, body: Buffer): Buffer {
  const h = Buffer.alloc(8);
  h.writeUInt16LE(type); h.writeUInt32LE(body.length + 8, 4);
  return Buffer.concat([h, body]);
}
const text = (s: string): Buffer => { const b = Buffer.from(s + '\0', 'utf16le'), n = Buffer.alloc(2); n.writeUInt16LE(b.length); return Buffer.concat([n, b]); };

/** Cuts the incoming bytes into packets: one may span several messages, or share one. */
export class Packets {
  private buf: Buffer = Buffer.alloc(0);
  feed(d: Buffer): { type: number; body: Buffer }[] {
    this.buf = this.buf.length ? Buffer.concat([this.buf, d]) : d;
    const out: { type: number; body: Buffer }[] = [];
    while (this.buf.length >= 8) {
      const n = this.buf.readUInt32LE(4);
      if (n < 8 || n > 1 << 20) throw new Error('The RD Gateway sent something that was not understood');
      if (this.buf.length < n) break;
      out.push({ type: this.buf.readUInt16LE(0), body: this.buf.subarray(8, n) });
      this.buf = this.buf.subarray(n);
    }
    return out;
  }
}

/** The certificate hash that ties the sign in to this TLS connection (RFC 5929). */
export function endPoint(der: Buffer): Buffer {
  // The signature algorithm names SHA-384 or SHA-512 through its identifier, for RSA and for ECDSA.
  const has = (hex: string) => { const id = Buffer.from(hex, 'hex'), tail = der.subarray(-1100); return der.subarray(0, 64).includes(id) || tail.includes(id); };
  const alg = has('2a864886f70d01010c') || has('2a8648ce3d040303') ? 'sha384' : has('2a864886f70d01010d') || has('2a8648ce3d040304') ? 'sha512' : 'sha256';
  return Buffer.concat([Buffer.from('tls-server-end-point:'), createHash(alg).update(der).digest()]);
}

export function splitHost(v: string, port = 443): { host: string; port: number } {
  const m = /^\s*(?:https?:\/\/)?(\[[^\]]+\]|[^:/\s]+)(?::(\d+))?/.exec(v);
  if (!m) throw new Error('The RD Gateway address is not valid');
  return { host: m[1]!.replace(/^\[|\]$/g, ''), port: Number(m[2] ?? port) };
}

/** An SSH jump host, when there is one, is crossed first. */
const secure = async (ctx: Ctx, peer: Peer, host: string, port: number, item: Item): Promise<tls.TLSSocket> => trustTls(ctx, peer, await openSocket(ctx, peer, { ...item, host, port }), host, port, 'RD Gateway · ')
  .catch((e: Error) => { throw /wrong version number|packet length too long/i.test(e.message) ? new Error('There is no RD Gateway at that address', { cause: e }) : e; });

interface Answer { status: number; auth: string[]; head: Buffer; keep: boolean; accept?: string }
/**
 * One upgrade request on a connection that is kept, because NTLM signs in the connection and not the request.
 * Written by hand: the HTTP client of Node closes the connection after an answer that is not an upgrade.
 */
function ask(sock: tls.TLSSocket, host: string, id: string, key: string, auth?: string): Promise<Answer> {
  return new Promise((ok, no) => {
    let buf = Buffer.alloc(0), end = -1, r: Answer | null = null, size = 0, chunked = false;
    const off = () => { clearTimeout(t); sock.off('data', on); sock.off('close', gone); sock.off('error', bad); sock.pause(); };
    const bad = (e: Error) => { off(); no(e); };
    const done = (rest: Buffer) => { off(); ok({ ...r!, head: rest }); };
    // An answer without a length ends when the connection does.
    const gone = () => { if (r && size === Infinity) done(Buffer.alloc(0)); else bad(new Error('The RD Gateway closed the connection')); };
    const on = (d: Buffer) => {
      buf = Buffer.concat([buf, d]);
      if (!r) {
        end = buf.indexOf('\r\n\r\n');
        if (end < 0) { if (buf.length > 1 << 16) bad(new Error('The RD Gateway sent something that was not understood')); return; }
        const [first = '', ...lines] = buf.subarray(0, end).toString('latin1').split('\r\n'), m = /^HTTP\/1\.([01]) (\d{3})/.exec(first);
        if (!m) { bad(new Error('The RD Gateway sent something that was not understood')); return; }
        const get = (k: string) => lines.filter(l => l.toLowerCase().startsWith(k + ':')).map(l => l.slice(k.length + 1).trim());
        chunked = /chunked/i.test(get('transfer-encoding').join());
        const len = get('content-length')[0], status = Number(m[2]);
        r = { status, auth: get('www-authenticate'), head: Buffer.alloc(0), keep: m[1] === '1' && !/close/i.test(get('connection').join()), accept: get('sec-websocket-accept')[0] };
        size = status === 101 || status === 204 ? 0 : len === undefined ? Infinity : Number(len);
        buf = buf.subarray(end + 4);
      }
      if (r.status === 101) done(buf);
      else if (chunked) { const z = /(?:^|\r\n)0\r\n(?:[^\r\n]+\r\n)*\r\n$/.exec(buf.toString('latin1')); if (z) done(Buffer.alloc(0)); }
      else if (buf.length >= size) done(Buffer.alloc(0));
      // Nobody needs the text of an error page that never ends.
      else if (size === Infinity && r.status !== 401) { r.keep = false; done(Buffer.alloc(0)); }
    };
    const t = setTimeout(() => bad(new Error('The RD Gateway did not answer in time')), 20000);
    sock.on('data', on); sock.once('close', gone); sock.once('error', bad); sock.resume();
    sock.write([
      'RDG_OUT_DATA /remoteDesktopGateway/ HTTP/1.1', `Host: ${host}`, 'Accept: */*', 'Cache-Control: no-cache', 'Pragma: no-cache', 'User-Agent: MS-RDGateway/1.0',
      `RDG-Connection-Id: {${id}}`, `RDG-Correlation-Id: {${id}}`, 'Connection: Upgrade', 'Upgrade: websocket', 'Sec-WebSocket-Version: 13', `Sec-WebSocket-Key: ${key}`,
      ...(auth ? [`Authorization: ${auth}`] : []), '', '',
    ].join('\r\n'));
  });
}

async function open(ctx: Ctx, peer: Peer, item: Item, c: Creds): Promise<WebSocket> {
  const { host, port } = splitHost(item.options.gatewayHost!), name = port === 443 ? host : `${host}:${port}`, id = randomUUID().toUpperCase();
  const full = c.domain && !c.username.includes('@') ? `${c.domain}\\${c.username}` : c.username;
  const denied = new Error(`AUTH_FAILED: ${full}@${host}`);
  const dial = () => secure(ctx, peer, host, port, item);
  let sock = await dial();
  const key = randomBytes(16).toString('base64');
  try {
    let r = await ask(sock, name, id, key);
    if (r.status === 401) {
      const offers = r.auth.join(', ');
      const again = async () => { if (!r.keep || sock.destroyed) { sock.destroy(); sock = await dial(); } };
      const scheme = /\bNTLM\b/i.test(offers) ? 'NTLM' : /\bNegotiate\b/i.test(offers) ? 'Negotiate' : '';
      if (scheme) {
        await again();
        const n = new Ntlm(c, { binding: endPoint(sock.getPeerCertificate().raw), spn: `HTTP/${host}` });
        r = await ask(sock, name, id, key, `${scheme} ${n.negotiate().toString('base64')}`);
        const ch = r.auth.map(a => /^(?:NTLM|Negotiate)\s+(\S+)/i.exec(a)?.[1]).find(Boolean);
        if (r.status === 401 && ch) r = await ask(sock, name, id, key, `${scheme} ${n.authenticate(Buffer.from(ch, 'base64')).toString('base64')}`);
      } else if (/\bBasic\b/i.test(offers)) {
        await again();
        r = await ask(sock, name, id, key, `Basic ${Buffer.from(`${full}:${c.password}`).toString('base64')}`);
      } else throw new Error(WHY[0x59f9]);
      if (r.status === 401) throw denied;
    }
    if (r.status !== 101) throw new Error(r.status === 200 ? 'The RD Gateway is too old: it has no WebSocket support (Windows Server 2012 R2 or later is needed)' : `The RD Gateway answered with HTTP error ${r.status}`);
    if (r.accept !== createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')) throw new Error('The RD Gateway sent something that was not understood');
    const ws = new WebSocket(null as unknown as string, undefined, {}) as WebSocket & { setSocket(s: Duplex, h: Buffer, o: object): void; _isServer: boolean };
    ws._isServer = false;
    ws.setSocket(sock, r.head, { allowSynchronousEvents: true, maxPayload: 4 << 20, skipUTF8Validation: true });
    // The exchange above left it paused. By the time data arrives the caller is already listening.
    setImmediate(() => sock.resume());
    return ws;
  } catch (e) { sock.destroy(); throw e; }
}

const PIECE = 8192 - 10;
class Tunnel extends Duplex {
  private timer: NodeJS.Timeout;
  constructor(private ws: WebSocket) {
    super();
    // Middle boxes drop connections that stay quiet.
    this.timer = setInterval(() => { if (ws.readyState === ws.OPEN) ws.send(packet(T.keepalive, Buffer.alloc(0))); }, 30000);
    ws.once('close', () => { clearInterval(this.timer); this.push(null); this.destroy(); });
    ws.on('error', e => this.destroy(e));
  }
  got(p: { type: number; body: Buffer }): void {
    if (p.type === T.data) { const n = p.body.readUInt16LE(0); if (!this.push(p.body.subarray(2, 2 + n))) this.ws.pause(); }
    else if (p.type === T.close || p.type === T.closeAnswer) {
      const code = p.body.length >= 4 ? p.body.readUInt32LE(0) : 0;
      if (p.type === T.close && this.ws.readyState === this.ws.OPEN) this.ws.send(packet(T.closeAnswer, Buffer.alloc(4)));
      if (code && code !== 0x4ca) this.destroy(new Error(gatewayError(code))); else this.ws.close();
    }
  }
  override _read(): void { if (this.ws.isPaused) this.ws.resume(); }
  override _write(d: Buffer, _e: BufferEncoding, done: (e?: Error | null) => void): void {
    if (this.ws.readyState !== this.ws.OPEN) { done(new Error('The RD Gateway closed the connection')); return; }
    for (let at = 0; at < d.length; at += PIECE) {
      const part = d.subarray(at, at + PIECE), n = Buffer.alloc(2);
      n.writeUInt16LE(part.length);
      this.ws.send(packet(T.data, Buffer.concat([n, part])), at + PIECE >= d.length ? e => done(e) : undefined);
    }
  }
  override _destroy(e: Error | null, done: (e?: Error | null) => void): void {
    clearInterval(this.timer);
    if (this.ws.readyState === this.ws.OPEN) this.ws.close(); else this.ws.terminate();
    done(e);
  }
}

/** A connection to the item that crosses its RD Gateway. */
export async function throughGateway(ctx: Ctx, peer: Peer, item: Item, creds: Creds): Promise<Duplex> {
  const ws = await open(ctx, peer, item, creds);
  const cut = new Packets();
  let tunnel: Tunnel | null = null, wait: { ok(p: { type: number; body: Buffer }): void; no(e: Error): void } | null = null;
  const early: { type: number; body: Buffer }[] = [];
  const stop = (e: Error) => { if (wait) { const w = wait; wait = null; w.no(e); } };
  ws.on('message', (d: Buffer) => {
    try {
      for (const p of cut.feed(d)) {
        if (tunnel) tunnel.got(p);
        else if (p.type === T.keepalive || p.type === T.service) continue;
        else if (wait) { const w = wait; wait = null; w.ok(p); }
        else early.push(p);
      }
    } catch (e) { stop(e as Error); ws.terminate(); }
  });
  ws.on('close', () => stop(new Error('The RD Gateway closed the connection')));
  ws.on('error', e => stop(e));
  const next = (type: number) => new Promise<Buffer>((ok, no) => {
    const t = setTimeout(() => { wait = null; no(new Error('The RD Gateway did not answer in time')); }, 30000);
    const take = (p: { type: number; body: Buffer }) => { clearTimeout(t); if (p.type === type) ok(p.body); else no(new Error('The RD Gateway sent something that was not understood')); };
    const p = early.shift();
    if (p) take(p); else wait = { ok: take, no: e => { clearTimeout(t); no(e); } };
  });
  const say = (type: number, body: Buffer) => ws.send(packet(type, body));
  const check = (code: number) => { if (code) throw new Error(gatewayError(code)); };
  try {
    say(T.hello, Buffer.from([1, 0, 0, 0, 0, 0]));
    check((await next(T.helloAnswer)).readUInt32LE(0));
    const caps = Buffer.alloc(8); caps.writeUInt32LE(4 | 0x10);
    say(T.tunnel, caps);
    const t = await next(T.tunnelAnswer), has = t.readUInt16LE(6);
    check(t.readUInt32LE(2));
    if (has & 8) {
      // Consent text: it sits after the tunnel number, the capabilities and the nonce with its certificate.
      let at = 10 + (has & 1 ? 4 : 0) + (has & 2 ? 4 : 0);
      if (has & 4) at += 20 + 2 + t.readUInt16LE(at + 20);
      const msg = t.subarray(at + 2, at + 2 + t.readUInt16LE(at)).toString('utf16le').replace(/\0+$/, '');
      if (msg && !await ctx.prompt(peer, { type: 'notice', host: item.options.gatewayHost!, text: msg })) throw new Cancelled();
    }
    say(T.auth, Buffer.concat([Buffer.alloc(2), text('SPEAKFRIEND')]));
    check((await next(T.authAnswer)).readUInt32LE(0));
    const h = Buffer.from([1, 0, 0, 0, 3, 0]); h.writeUInt16LE(item.port, 2);
    say(T.channel, Buffer.concat([h, text(item.host)]));
    check((await next(T.channelAnswer)).readUInt32LE(0));
    tunnel = new Tunnel(ws);
    for (const p of early.splice(0)) tunnel.got(p);
    return tunnel;
  } catch (e) { ws.terminate(); throw e; }
}
