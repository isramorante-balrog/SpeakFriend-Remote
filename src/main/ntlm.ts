import { createHash, createHmac, randomBytes } from 'node:crypto';

/** MD4 is needed by NTLM only and OpenSSL no longer ships it. */
export function md4(input: Buffer): Buffer {
  const n = input.length, m = Buffer.alloc((n + 8 >> 6) + 1 << 6);
  input.copy(m); m[n] = 0x80;
  m.writeUInt32LE(n * 8 >>> 0, m.length - 8); m.writeUInt32LE(Math.floor(n / 0x20000000), m.length - 4);
  const rol = (x: number, s: number) => (x << s | x >>> 32 - s) >>> 0;
  let a = 0x67452301, b = 0xefcdab89, c = 0x98badcfe, d = 0x10325476;
  const S = [[3, 7, 11, 19], [3, 5, 9, 13], [3, 9, 11, 15]], K = [0, 0x5a827999, 0x6ed9eba1];
  const O = [[...Array(16).keys()], [0, 4, 8, 12, 1, 5, 9, 13, 2, 6, 10, 14, 3, 7, 11, 15], [0, 8, 4, 12, 2, 10, 6, 14, 1, 9, 5, 13, 3, 11, 7, 15]];
  for (let at = 0; at < m.length; at += 64) {
    const [aa, bb, cc, dd] = [a, b, c, d];
    for (let r = 0; r < 3; r++) for (let i = 0; i < 16; i++) {
      const f = r === 0 ? (b & c) | (~b & d) : r === 1 ? (b & c) | (b & d) | (c & d) : b ^ c ^ d;
      const t = rol((a + f + m.readUInt32LE(at + O[r]![i]! * 4) + K[r]!) >>> 0, S[r]![i % 4]!);
      a = d; d = c; c = b; b = t;
    }
    a = (a + aa) >>> 0; b = (b + bb) >>> 0; c = (c + cc) >>> 0; d = (d + dd) >>> 0;
  }
  const out = Buffer.alloc(16);
  [a, b, c, d].forEach((x, i) => out.writeUInt32LE(x, i * 4));
  return out;
}

const hmac = (key: Buffer, ...data: Buffer[]) => { const h = createHmac('md5', key); for (const d of data) h.update(d); return h.digest(); };
const u16 = (s: string) => Buffer.from(s, 'utf16le');
const SIG = Buffer.from('NTLMSSP\0', 'latin1');
// Unicode, target name, NTLM, always sign, extended session security, target info, version, 128 and 56 bits; signing when the caller wants a session key.
const FLAGS = 0xa2888205;

export interface NtlmUser { username: string; domain: string; password: string }

/** NTLMv2 without key exchange, so the session key is the one both sides can compute. */
export class Ntlm {
  private first: Buffer;
  sessionKey: Buffer = Buffer.alloc(16);
  constructor(private user: NtlmUser, private o: { /** RFC 5929 end point hash of the TLS certificate. */ binding?: Buffer; spn?: string; sign?: boolean } = {}) {
    this.first = Buffer.alloc(40);
    SIG.copy(this.first); this.first.writeUInt32LE(1, 8); this.first.writeUInt32LE((FLAGS | (o.sign ? 0x10 : 0)) >>> 0, 12);
    Buffer.from([10, 0, 0x61, 0x4a, 0, 0, 0, 15]).copy(this.first, 32);
  }
  negotiate(): Buffer { return this.first; }

  authenticate(challenge: Buffer, now = Date.now(), nonce = randomBytes(8)): Buffer {
    if (challenge.length < 48 || !challenge.subarray(0, 8).equals(SIG) || challenge.readUInt32LE(8) !== 2) throw new Error('The server sent a broken NTLM challenge');
    const flags = challenge.readUInt32LE(20), server = challenge.subarray(24, 32);
    const at = challenge.readUInt32LE(44), info = challenge.subarray(at, at + challenge.readUInt16LE(40));
    const pairs: [number, Buffer][] = [];
    let time: Buffer | undefined;
    for (let p = 0; p + 4 <= info.length;) {
      const id = info.readUInt16LE(p), v = info.subarray(p + 4, p + 4 + info.readUInt16LE(p + 2));
      if (id === 0) break;
      if (id === 7) time = v;
      if (id !== 6 && id !== 9 && id !== 10) pairs.push([id, v]);
      p += 4 + v.length;
    }
    if (time) pairs.push([6, Buffer.from([2, 0, 0, 0])]);
    if (this.o.binding) { const h = Buffer.alloc(20); h.writeUInt32LE(this.o.binding.length, 16); pairs.push([10, createHash('md5').update(h).update(this.o.binding).digest()]); }
    if (this.o.spn) pairs.push([9, u16(this.o.spn)]);
    const av = Buffer.concat([...pairs.flatMap(([id, v]) => { const h = Buffer.alloc(4); h.writeUInt16LE(id); h.writeUInt16LE(v.length, 2); return [h, v]; }), Buffer.alloc(4)]);
    if (!time) { time = Buffer.alloc(8); time.writeBigUInt64LE(BigInt(now) * 10000n + 116444736000000000n); }

    const { username, password } = this.user;
    // "user@company.com" goes whole, with no domain.
    const domain = username.includes('@') ? '' : this.user.domain;
    const key = hmac(md4(u16(password)), u16(username.toUpperCase() + domain));
    const blob = Buffer.concat([Buffer.from([1, 1, 0, 0, 0, 0, 0, 0]), time, nonce, Buffer.alloc(4), av, Buffer.alloc(4)]);
    const proof = hmac(key, server, blob);
    this.sessionKey = hmac(key, proof);

    const parts = [Buffer.alloc(24), Buffer.concat([proof, blob]), u16(domain), u16(username), u16('SPEAKFRIEND'), Buffer.alloc(0)];
    const head = Buffer.alloc(88);
    SIG.copy(head); head.writeUInt32LE(3, 8);
    // The payload follows this order: domain, user, computer, then the two answers.
    let off = head.length;
    const where = [2, 3, 4, 0, 1, 5];
    for (const i of where) { const l = parts[i]!.length; head.writeUInt16LE(l, 12 + i * 8); head.writeUInt16LE(l, 14 + i * 8); head.writeUInt32LE(off, 16 + i * 8); off += l; }
    head.writeUInt32LE((flags & (FLAGS | 0x30) & ~0x40000000) >>> 0, 60);
    Buffer.from([10, 0, 0x61, 0x4a, 0, 0, 0, 15]).copy(head, 64);
    const out = Buffer.concat([head, ...where.map(i => parts[i]!)]);
    hmac(this.sessionKey, this.first, challenge, out).copy(out, 72);
    return out;
  }
}
