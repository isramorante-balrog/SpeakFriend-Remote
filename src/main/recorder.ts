import { createWriteStream, existsSync, mkdirSync, promises as fs, type WriteStream } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { Item, Recording } from '../shared/types.ts';
import type { Peer } from './context.ts';

const PIECE = 4 << 20, NAME = /^[^/\\\0]+\.(cast|webm)$/;

/** Recordings of sessions: asciicast for terminals (any asciinema player reads it) and WebM for desktops. */
export class Recorder {
  private live = new Map<string, { peer: Peer; out: WriteStream; file: string }>();
  constructor(private dir: () => string) {}

  private create(item: Item, ext: 'cast' | 'webm'): { file: string; out: WriteStream } {
    const dir = this.dir();
    mkdirSync(dir, { recursive: true });
    const name = item.name.replace(/[^\p{L}\p{N}._-]+/gu, '_').slice(0, 60) || 'session';
    const base = `${name}_${new Date().toISOString().replace(/[:.]/g, '-')}`;
    let file = path.join(dir, `${base}.${ext}`);
    for (let n = 2; existsSync(file); n++) file = path.join(dir, `${base}_${n}.${ext}`);
    const out = createWriteStream(file, { mode: 0o600, flags: 'wx' });
    out.on('error', () => {});
    return { file, out };
  }

  /** Only what the server prints is recorded, never the keys: a password that is not shown stays out. */
  cast(item: Item, cols: number, rows: number): { file: string; data(d: Buffer): void; resize(c: number, r: number): void; end(): void } {
    const { file, out } = this.create(item, 'cast'), t0 = Date.now(), dec = new TextDecoder();
    const line = (k: string, v: string) => { out.write(JSON.stringify([(Date.now() - t0) / 1000, k, v]) + '\n'); };
    out.write(JSON.stringify({ version: 2, width: cols, height: rows, timestamp: Math.floor(t0 / 1000), title: item.name, env: { TERM: 'xterm-256color' } }) + '\n');
    return { file, data: d => { const s = dec.decode(d, { stream: true }); if (s) line('o', s); }, resize: (c, r) => line('r', `${c}x${r}`), end: () => { line('o', ''); out.end(); } };
  }

  begin(peer: Peer, item: Item): { id: string; file: string } {
    const id = randomUUID(), f = this.create(item, 'webm');
    this.live.set(id, { peer, ...f });
    return { id, file: f.file };
  }
  async write(peer: Peer, id: string, data: Uint8Array): Promise<void> {
    const r = this.live.get(id);
    if (!r || r.peer !== peer) throw new Error('The recording has ended');
    await new Promise<void>((ok, no) => r.out.write(data, e => e ? no(e) : ok()));
  }
  end(peer: Peer, id: string): string | null {
    const r = this.live.get(id);
    if (!r || r.peer !== peer) return null;
    this.live.delete(id); r.out.end();
    return r.file;
  }
  closeFor(peer: Peer): void { for (const [k, r] of [...this.live]) if (r.peer === peer) this.end(peer, k); }
  closeAll(): void { for (const [k, r] of [...this.live]) this.end(r.peer, k); }

  async list(): Promise<Recording[]> {
    const names = await fs.readdir(this.dir()).catch(() => [] as string[]);
    const l = await Promise.all(names.filter(n => NAME.test(n)).map(async file => {
      const s = await fs.stat(path.join(this.dir(), file)).catch(() => null);
      return s?.isFile() ? { file, name: file.replace(/_\d{4}-\d\d-\d\dT[\dZ_-]+\.(cast|webm)$/, '').replace(/_/g, ' '), at: s.birthtimeMs || s.mtimeMs, size: s.size, kind: file.endsWith('.cast') ? 'term' as const : 'desk' as const } : null;
    }));
    return l.filter(x => x !== null).sort((a, b) => b.at - a.at);
  }
  private at(file: string): string { if (!NAME.test(file)) throw new Error('Invalid name'); return path.join(this.dir(), file); }
  async read(file: string, at: number): Promise<Uint8Array> {
    const h = await fs.open(this.at(file), 'r');
    try { const b = Buffer.alloc(PIECE), r = await h.read(b, 0, PIECE, Math.max(0, at)); return new Uint8Array(b.subarray(0, r.bytesRead)); } finally { await h.close(); }
  }
  async delete(file: string): Promise<Recording[]> { await fs.rm(this.at(file), { force: true }); return this.list(); }
  /** Removes recordings older than the days the person chose. */
  async prune(days: number): Promise<void> {
    if (!(days > 0)) return;
    const limit = Date.now() - days * 86400000, busy = new Set([...this.live.values()].map(r => path.basename(r.file)));
    for (const r of await this.list()) if (r.at < limit && !busy.has(r.file)) await fs.rm(this.at(r.file), { force: true });
  }
}
