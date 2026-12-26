import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, vi } from 'vitest';
import { md4, Ntlm } from '../../src/main/ntlm.ts';
import { packet, Packets, splitHost } from '../../src/main/rdgateway.ts';
import { signV4 } from '../../src/main/s3.ts';
import { parseSecret } from '../../src/main/secrets.ts';
import { Trusted } from '../../src/main/shellrun.ts';
import { cmac, kdf } from '../../src/main/smb.ts';
import { wall } from '../../src/renderer/views/monitors.ts';
import { parseQuick } from '../../src/shared/types.ts';

vi.mock('../../src/renderer/bridge.ts', () => ({ call: vi.fn() }));
const hex = (s: string) => Buffer.from(s.replace(/\s/g, ''), 'hex');

test('MD4 matches RFC 1320 and a known Windows password hash', () => {
  expect(md4(Buffer.from('abc')).toString('hex')).toBe('a448017aaf21d8525fc10ae87aa6729d');
  expect(md4(Buffer.from('password', 'utf16le')).toString('hex')).toBe('8846f7eaee8fb117ad06bdd830b7586c');
});
test('NTLMv2 matches the example in MS-NLMP 4.2.4', () => {
  const u = (s: string) => Buffer.from(s, 'utf16le');
  const info = Buffer.concat([hex('02000c00'), u('Domain'), hex('01000c00'), u('Server'), hex('00000000')]);
  const c = Buffer.alloc(56);
  c.write('NTLMSSP\0', 'latin1'); c.writeUInt32LE(2, 8); c.writeUInt32LE(0xa2888205, 20); hex('0123456789abcdef').copy(c, 24);
  c.writeUInt16LE(info.length, 40); c.writeUInt16LE(info.length, 42); c.writeUInt32LE(56, 44);
  const n = new Ntlm({ username: 'User', domain: 'Domain', password: 'Password' });
  const out = n.authenticate(Buffer.concat([c, info]), -11644473600000, Buffer.alloc(8, 0xaa));
  expect(out.includes(hex('68cd0ab851e51c96aabc927bebef6a1c'))).toBe(true);
  expect(n.sessionKey.toString('hex')).toBe('8de40ccadbc14a82f15cb0ad0de95ca3');
  expect(() => n.authenticate(Buffer.from('nonsense'))).toThrow();
});
test('AES-CMAC matches RFC 4493 and the SMB 3 signing key matches the example by Microsoft', () => {
  const k = hex('2b7e151628aed2a6abf7158809cf4f3c'), m = hex('6bc1bee22e409f96e93d7e117393172aae2d8a571e03ac9c9eb76fac45af8e5130c81c46a35ce411');
  expect(cmac(k, Buffer.alloc(0)).toString('hex')).toBe('bb1d6929e95937287fa37d129b756746');
  expect(cmac(k, m.subarray(0, 16)).toString('hex')).toBe('070a16b46b4d4144f79bdd9dd04a287c');
  expect(cmac(k, m).toString('hex')).toBe('dfa66747de9ae63030ca32611497c827');
  expect(kdf(hex('7cd451825d0450d235424e44ba6e78cc'), 'SMB2AESCMAC', Buffer.from('SmbSign\0')).toString('hex')).toBe('0b7e9c5cac36c0f6ea9ab275298cedce');
});
test('S3 signatures match the examples by Amazon', () => {
  const base = { method: 'GET', host: 'examplebucket.s3.amazonaws.com', region: 'us-east-1', key: 'AKIAIOSFODNN7EXAMPLE', secret: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY', now: new Date('2013-05-24T00:00:00Z'), hash: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855' };
  expect(signV4({ ...base, path: '/test.txt', query: {}, headers: { Range: 'bytes=0-9' } })['Authorization']).toMatch(/Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41$/);
  expect(signV4({ ...base, path: '/', query: { prefix: 'J', 'max-keys': '2' }, headers: {} })['Authorization']).toMatch(/Signature=34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7$/);
});
test('gateway packets survive being cut and joined, and an absurd length is refused', () => {
  const all = Buffer.concat([packet(2, Buffer.from('hola')), packet(5, Buffer.alloc(0)), packet(10, Buffer.alloc(300, 7))]), p = new Packets();
  const got = [...all].flatMap(b => p.feed(Buffer.from([b])));
  expect(got.map(x => [x.type, x.body.length])).toEqual([[2, 4], [5, 0], [10, 300]]);
  expect(new Packets().feed(all).length).toBe(3);
  expect(() => new Packets().feed(hex('0200000003000000'))).toThrow();
  expect(() => new Packets().feed(hex('02000000ffffffff'))).toThrow();
});
test('gateway addresses', () => {
  expect(splitHost('https://gw.corp.com/')).toEqual({ host: 'gw.corp.com', port: 443 });
  expect(splitHost('[2001:db8::1]:8443')).toEqual({ host: '2001:db8::1', port: 8443 });
  expect(() => splitHost('  ')).toThrow();
});
test('passwords read from a manager or a command', () => {
  expect(parseSecret('s3 cret \r\nusername: ana\r\n')).toEqual({ username: 'ana', password: 's3 cret ' });
  expect(parseSecret('{"user":"ana","password":"x"}')).toEqual({ username: 'ana', password: 'x' });
  expect(parseSecret('{abc')).toEqual({ username: undefined, password: '{abc' });
});
test('trusted commands are remembered by fingerprint, and any change needs a new yes', () => {
  const f = path.join(mkdtempSync(path.join(tmpdir(), 'sf-')), 't.json'), t = new Trusted(f);
  expect(t.has('echo 1')).toBe(false);
  t.add('echo 1');
  expect(new Trusted(f).has('echo 1')).toBe(true);
  expect(new Trusted(f).has('echo 1 ')).toBe(false);
  expect(readFileSync(f, 'utf8')).not.toContain('echo');
});
test('several monitors: the main one at 0,0, even sizes, and one density when scales differ', () => {
  const a = { id: '1', here: false, x: -1280, y: 100, width: 1280, height: 1023, scale: 1 }, b = { id: '2', here: true, x: 0, y: 0, width: 1920, height: 1080, scale: 1 };
  const w = wall([a, b])!;
  expect([w.width, w.height]).toEqual([3200, 1122]);
  expect([...w.layout]).toEqual([-1280, 100, -1, 1121, 0, 0, 0, 1919, 1079, 1]);
  expect(w.regions.map(r => [r.x, r.y])).toEqual([[0, 100], [1280, 0]]);
  expect(wall([a, { ...b, scale: 2 }])!.density).toBe(1);
  expect(wall([{ ...a, scale: 2 }, { ...b, scale: 2 }])!.width).toBe(6400);
  expect(wall([b])).toBeNull();
});
test('quick connect understands serial ports and Windows shares', () => {
  expect(parseQuick('COM3 115200')).toMatchObject({ protocol: 'serial', host: 'COM3', options: { baud: 115200 } });
  expect(parseQuick('/dev/ttyUSB0')).toMatchObject({ protocol: 'serial', host: '/dev/ttyUSB0' });
  expect(parseQuick('\\\\nas\\fotos\\2026')).toMatchObject({ protocol: 'smb', host: 'nas', options: { remotePath: '/fotos/2026' } });
  expect(parseQuick('smb://nas')).toMatchObject({ protocol: 'smb', port: 445 });
});
