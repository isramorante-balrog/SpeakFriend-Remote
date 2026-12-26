import { createHash, createHmac } from 'node:crypto';
import { promises as fs, createWriteStream } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { Transform, type Duplex } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { XMLParser } from 'fast-xml-parser';
import type { FileEntry, Item } from '../shared/types.ts';
import type { Ctx, Peer } from './context.ts';
import { MAX_EDIT, type Job, type Remote } from './remote.ts';
import { trustTls } from './trust.ts';
import { resolveCreds, type Creds } from './resolve.ts';
import { askCreds, Cancelled, openSocket } from './ssh.ts';

const sha = (d: string | Buffer) => createHash('sha256').update(d).digest('hex');
const mac = (k: string | Buffer, d: string) => createHmac('sha256', k).update(d).digest();
export const uri = (s: string): string => encodeURIComponent(s).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());

/** AWS Signature Version 4. */
export function signV4(o: { method: string; host: string; path: string; query: Record<string, string>; headers: Record<string, string>; hash: string; region: string; key: string; secret: string; now?: Date }): Record<string, string> {
  const at = (o.now ?? new Date()).toISOString().replace(/[-:]|\.\d{3}/g, ''), day = at.slice(0, 8);
  const h: Record<string, string> = { ...o.headers, host: o.host, 'x-amz-content-sha256': o.hash, 'x-amz-date': at };
  const names = Object.keys(h).map(k => k.toLowerCase()).sort(), low = Object.fromEntries(Object.entries(h).map(([k, v]) => [k.toLowerCase(), v.trim().replace(/\s+/g, ' ')]));
  const query = Object.entries(o.query).map(([k, v]) => [uri(k), uri(v)] as const).sort((a, b) => a[0] < b[0] ? -1 : 1).map(([k, v]) => `${k}=${v}`).join('&');
  const canon = [o.method, o.path, query, ...names.map(k => `${k}:${low[k]}`), '', names.join(';'), o.hash].join('\n');
  const scope = `${day}/${o.region}/s3/aws4_request`;
  const key = mac(mac(mac(mac('AWS4' + o.secret, day), o.region), 's3'), 'aws4_request');
  const sig = mac(key, ['AWS4-HMAC-SHA256', at, scope, sha(canon)].join('\n')).toString('hex');
  return { ...h, Authorization: `AWS4-HMAC-SHA256 Credential=${o.key}/${scope}, SignedHeaders=${names.join(';')}, Signature=${sig}` };
}

const xml = new XMLParser({ parseTagValue: false, isArray: n => ['Bucket', 'Contents', 'CommonPrefixes'].includes(n) });
type Node = Record<string, unknown>;
const list = (v: unknown): Node[] => Array.isArray(v) ? v as Node[] : v ? [v as Node] : [];
const str = (v: unknown): string => typeof v === 'string' ? v : '';

const WHY: Record<string, string> = {
  AccessDenied: 'Permission denied', NoSuchBucket: 'That bucket does not exist', NoSuchKey: 'No such file', BucketNotEmpty: 'The folder is not empty',
  BucketAlreadyExists: 'An item with that name already exists', BucketAlreadyOwnedByYou: 'An item with that name already exists', RequestTimeTooSkewed: 'The clock of this computer is wrong, and the server rejects the signature',
};
interface Res { status: number; headers: http.IncomingHttpHeaders; body: http.IncomingMessage }
const PART = 8 << 20;

/** S3 and everything that speaks it: MinIO, Cloudflare R2, Wasabi, Backblaze and others. Paths look like /bucket/folder/file. */
export class S3Remote implements Remote {
  parallel = 3;
  private agent: http.Agent;
  private regions = new Map<string, string>();
  private aws: boolean;
  private constructor(ctx: Ctx, peer: Peer, private item: Item, private c: Creds) {
    const plain = !!item.options.plainHttp;
    this.aws = /(^|\.)amazonaws\.com(\.cn)?$/i.test(item.host);
    // Node accepts a connection that arrives later through the callback.
    const make = (o: { host?: string }, done: (e: Error | null, s?: Duplex) => void) => {
      const host = o.host ?? item.host;
      openSocket(ctx, peer, { ...item, host }).then(async s => plain ? s : await trustTls(ctx, peer, s, host, item.port)).then(s => done(null, s), (e: Error) => done(e));
      return undefined;
    };
    this.agent = plain ? new http.Agent({ keepAlive: true, maxSockets: 8 }) : new https.Agent({ keepAlive: true, maxSockets: 8 });
    (this.agent as unknown as { createConnection: typeof make }).createConnection = make;
  }
  static async open(ctx: Ctx, peer: Peer, item: Item): Promise<S3Remote> {
    const c = await askCreds(ctx, peer, item, resolveCreds(ctx.doc(), item));
    if (!c) throw new Cancelled();
    const r = new S3Remote(ctx, peer, item, c);
    // The keys are checked now. An account that may not list its buckets can still open one of them.
    const at = item.options.remotePath || '/';
    try { await r.list(at); } catch (e) { r.close(); throw e; }
    return r;
  }

  private region(bucket: string): string { return this.regions.get(bucket) ?? (this.item.options.region || /^s3[.-]([a-z0-9-]+)\.amazonaws/i.exec(this.item.host)?.[1] || (this.aws ? 'us-east-1' : 'us-east-1')); }

  private async send(method: string, bucket: string, key: string, o: { query?: Record<string, string>; headers?: Record<string, string>; body?: Buffer; signal?: AbortSignal; ok?: number[] } = {}, again = true): Promise<Res> {
    const { host: base, port, options } = this.item, region = this.region(bucket), query = o.query ?? {}, body = o.body ?? Buffer.alloc(0);
    const virtual = !!bucket && (this.aws ? !bucket.includes('.') : !!options.bucketHost);
    const server = this.aws && bucket ? base.replace(/^s3([.-][a-z0-9-]+)?\.amazonaws/i, `s3.${region}.amazonaws`) : base, host = virtual ? `${bucket}.${server}` : server;
    const name = port === (options.plainHttp ? 80 : 443) ? host : `${host}:${port}`;
    const p = '/' + [...(virtual || !bucket ? [] : [bucket]), ...(key ? key.split('/') : [])].map(uri).join('/') + (bucket && !virtual && !key ? '/' : '');
    const headers = signV4({ method, host: name, path: p, query, headers: o.headers ?? {}, hash: sha(body), region, key: this.c.username, secret: this.c.password });
    const q = Object.entries(query).map(([k, v]) => `${uri(k)}=${uri(v)}`).join('&');
    const r = await new Promise<Res>((ok, no) => {
      const x = (options.plainHttp ? http : https).request({ host, port, method, path: p + (q ? '?' + q : ''), headers: { ...headers, 'content-length': body.length }, agent: this.agent, signal: o.signal, timeout: 60000 }, m => ok({ status: m.statusCode ?? 0, headers: m.headers, body: m }));
      x.on('timeout', () => x.destroy(new Error('The server did not answer in time'))); x.on('error', no); x.end(body);
    });
    if ((o.ok ?? [200, 204, 206]).includes(r.status)) return r;
    const text = (await this.all(r)).toString('utf8'), e = (xml.parse(text || '<a/>') as Node)['Error'] as Node | undefined, code = str(e?.['Code']);
    // Each bucket lives in one region, and the server says which.
    const right = str(r.headers['x-amz-bucket-region']) || str(e?.['Region']);
    if (again && bucket && right && right !== region) { this.regions.set(bucket, right); return this.send(method, bucket, key, o, false); }
    if (['InvalidAccessKeyId', 'SignatureDoesNotMatch', 'InvalidSecurity'].includes(code)) throw new Error(`AUTH_FAILED: ${this.c.username}@${base}`);
    throw new Error(WHY[code] ?? (r.status === 404 ? 'No such file' : r.status === 403 ? 'Permission denied' : str(e?.['Message']) || `The server answered with error ${r.status}`));
  }
  private async all(r: Res, max = 64 << 20): Promise<Buffer> { const l: Buffer[] = []; let n = 0; for await (const d of r.body as AsyncIterable<Buffer>) { n += d.length; if (n > max) { r.body.destroy(); throw new Error('The file is too large to edit here (5 MB limit). Download it instead.'); } l.push(d); } return Buffer.concat(l); }
  private async done(r: Promise<Res>): Promise<string> { return (await this.all(await r)).toString('utf8'); }
  private split(p: string): { bucket: string; key: string } {
    const [bucket = '', ...rest] = p.split('/').filter(Boolean);
    return { bucket, key: rest.join('/') };
  }

  home() { return Promise.resolve('/'); }
  async ping() { await this.list(this.item.options.remotePath || '/'); }
  async list(p: string) {
    const { bucket, key } = this.split(p);
    if (!bucket) {
      const x = xml.parse(await this.done(this.send('GET', '', ''))) as Node, b = (x['ListAllMyBucketsResult'] as Node | undefined)?.['Buckets'] as Node | undefined;
      return { path: '/', entries: list(b?.['Bucket']).map(v => ({ name: str(v['Name']), dir: true, link: false, size: 0, mtime: Date.parse(str(v['CreationDate'])) || 0 })) };
    }
    const prefix = key ? key + '/' : '', entries: FileEntry[] = [];
    for await (const page of this.pages(bucket, prefix, '/')) {
      for (const d of list(page['CommonPrefixes'])) { const name = str(d['Prefix']).slice(prefix.length).replace(/\/$/, ''); if (name) entries.push({ name, dir: true, link: false, size: 0, mtime: 0 }); }
      for (const f of list(page['Contents'])) { const name = str(f['Key']).slice(prefix.length); if (name) entries.push({ name, dir: false, link: false, size: Number(f['Size']), mtime: Date.parse(str(f['LastModified'])) || 0 }); }
    }
    return { path: '/' + [bucket, key].filter(Boolean).join('/'), entries };
  }
  private async *pages(bucket: string, prefix: string, delimiter = ''): AsyncGenerator<Node> {
    for (let token = ''; ;) {
      const r = (xml.parse(await this.done(this.send('GET', bucket, '', { query: { 'list-type': '2', prefix, ...(delimiter ? { delimiter } : {}), ...(token ? { 'continuation-token': token } : {}) } })), false) as Node)['ListBucketResult'] as Node;
      yield r;
      token = str(r['NextContinuationToken']);
      if (r['IsTruncated'] !== 'true' || !token) return;
    }
  }
  async mkdir(p: string) {
    const { bucket, key } = this.split(p);
    if (key) { await this.done(this.send('PUT', bucket, key + '/')); return; }
    const region = this.region('');
    await this.done(this.send('PUT', bucket, '', region === 'us-east-1' ? {} : { body: Buffer.from(`<CreateBucketConfiguration xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><LocationConstraint>${region}</LocationConstraint></CreateBucketConfiguration>`) }));
  }
  /** S3 cannot rename: everything is copied inside the server and the original is deleted afterwards. */
  async rename(a: string, b: string) {
    const x = this.split(a), y = this.split(b);
    if (!x.key || !y.key) throw new Error('A bucket cannot be renamed');
    const keys: { from: string; to: string; size: number }[] = [];
    for await (const page of this.pages(x.bucket, x.key)) for (const f of list(page['Contents'])) { const k = str(f['Key']); if (k === x.key || k.startsWith(x.key + '/')) keys.push({ from: k, to: y.key + k.slice(x.key.length), size: Number(f['Size']) }); }
    if (!keys.length) throw new Error('No such file');
    if (keys.some(k => k.size > 5 * 1024 ** 3)) throw new Error('Files over 5 GB cannot be renamed on this server');
    const queue = [...keys];
    const copy = async () => { for (let k = queue.shift(); k; k = queue.shift()) { const t = await this.done(this.send('PUT', y.bucket, k.to, { headers: { 'x-amz-copy-source': '/' + [x.bucket, ...k.from.split('/')].map(uri).join('/') } })); if (/<Error>/.test(t)) throw new Error('The server could not copy the file'); } };
    await Promise.all(Array.from({ length: 6 }, copy));
    for (const k of keys) await this.done(this.send('DELETE', x.bucket, k.from));
  }
  async unlink(p: string) { const { bucket, key } = this.split(p); await this.done(this.send('DELETE', bucket, key)); }
  async rmdir(p: string) { const { bucket, key } = this.split(p); await this.done(this.send('DELETE', bucket, key ? key + '/' : '')); }
  chmod(): Promise<void> { return Promise.reject(new Error('This storage has no permissions of this kind')); }
  async read(p: string) { const { bucket, key } = this.split(p); return this.all(await this.send('GET', bucket, key), MAX_EDIT); }
  async write(p: string, b: Buffer) { const { bucket, key } = this.split(p); if (!key) throw new Error('Choose a bucket first'); await this.done(this.send('PUT', bucket, key, { body: b })); }
  async get(remote: string, target: string, _s: number, j: Job) {
    const { bucket, key } = this.split(remote);
    try {
      const r = await this.send('GET', bucket, key, { signal: j.signal });
      await pipeline(r.body, new Transform({ transform(d: Buffer, _e, done) { j.progress(d.length); done(null, d); } }), createWriteStream(target), { signal: j.signal });
    } catch (e) { throw j.signal.aborted ? new Cancelled() : e; }
  }
  async put(local: string, remote: string, size: number, j: Job) {
    const { bucket, key } = this.split(remote);
    if (!key) throw new Error('Choose a bucket first');
    const h = await fs.open(local, 'r');
    const part = async (at: number, n: number) => { const b = Buffer.alloc(n), r = await h.read(b, 0, n, at); if (r.bytesRead !== n) throw new Error(`${path.basename(local)} changed while it was being copied`); return b; };
    let id = '';
    try {
      if (size <= PART * 2) { await this.done(this.send('PUT', bucket, key, { body: await part(0, size), signal: j.signal })); j.progress(size); return; }
      id = str(((xml.parse(await this.done(this.send('POST', bucket, key, { query: { uploads: '' } }))) as Node)['InitiateMultipartUploadResult'] as Node)['UploadId']);
      // At most ten thousand pieces.
      const step = Math.max(PART, Math.ceil(size / 9000)), tags: string[] = [];
      let at = 0, bad = false;
      const lane = async () => {
        while (at < size && !bad) {
          j.signal.throwIfAborted();
          const p = at, n = Math.min(step, size - p), k = p / step; at += n;
          try { const r = await this.send('PUT', bucket, key, { query: { partNumber: String(k + 1), uploadId: id }, body: await part(p, n), signal: j.signal }); await this.all(r); tags[k] = str(r.headers.etag); } catch (e) { bad = true; throw e; }
          j.progress(n);
        }
      };
      const r = await Promise.allSettled(Array.from({ length: 4 }, lane)), e = r.find(x => x.status === 'rejected');
      if (e) throw e.reason;
      const t = await this.done(this.send('POST', bucket, key, { query: { uploadId: id }, body: Buffer.from(`<CompleteMultipartUpload>${tags.map((x, i) => `<Part><PartNumber>${i + 1}</PartNumber><ETag>${x.replace(/[<&]/g, '')}</ETag></Part>`).join('')}</CompleteMultipartUpload>`) }));
      // This request can fail after answering that all is well.
      if (/<Error>/.test(t)) throw new Error('The server could not join the pieces of the file');
      id = '';
    } catch (e) { throw j.signal.aborted ? new Cancelled() : e; }
    finally { await h.close(); if (id) await this.done(this.send('DELETE', bucket, key, { query: { uploadId: id } })).catch(() => {}); }
  }
  close() { this.agent.destroy(); }
}
