import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { ClipFile } from '../shared/types.ts';
import type { Peer } from './context.ts';

/** Turns a name sent by a remote computer into a path that cannot leave the folder it is saved in. */
export function safePath(rel: string): string[] {
  return rel.split(/[\\/]/).filter(x => x && x !== '.' && x !== '..').map(x => {
    const n = x.replace(/[<>:"|?*\x00-\x1f]/g, '_').replace(/[. ]+$/, '').slice(0, 200) || '_';
    return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(n) ? `_${n}` : n;
  });
}

/** The files and folders behind a list of file addresses, with everything inside the folders. */
export async function expand(uris: string, max = 20000): Promise<{ at: string; file: ClipFile }[]> {
  const out: { at: string; file: ClipFile }[] = [];
  const walk = async (at: string, dir: string): Promise<void> => {
    const st = await fs.stat(at).catch(() => null);
    if (!st || !(st.isFile() || st.isDirectory()) || out.length >= max) return;
    // macOS may split the accents from their letters, and other systems would show that name differently.
    const name = path.basename(at).normalize('NFC');
    out.push({ at, file: { name, path: dir || undefined, size: st.isDirectory() ? 0 : st.size, lastModified: Math.round(st.mtimeMs), isDirectory: st.isDirectory() } });
    // A link to a folder above would never end.
    if (st.isDirectory() && dir.split('\\').length < 40 && !(dir && (await fs.lstat(at)).isSymbolicLink())) for (const n of await fs.readdir(at).catch(() => [])) await walk(path.join(at, n), dir ? `${dir}\\${name}` : name);
  };
  for (const u of uris.split(/\r?\n/)) if (u.startsWith('file:')) { let at: string; try { at = fileURLToPath(u); } catch { continue; } await walk(path.resolve(at), ''); }
  return out;
}

interface Batch { peer: Peer; mode: 'folder' | 'clipboard'; dir: string; open?: { name: string; path: string; fh: fs.FileHandle }; top: Map<string, string> }

/** Files that arrive in pieces from a remote computer. */
export class Pickup {
  private map = new Map<string, Batch>();
  private temp = new Set<string>();
  private n = 0;
  /** Files of this computer offered to each session, so it can ask for them by number and never by path. */
  private offered = new Map<string, { peer: Peer; list: { at: string; file: ClipFile }[] }>();
  constructor(private put: (uris: string) => Promise<void>) {}

  async begin(peer: Peer, folder: string | null): Promise<string> {
    const dir = folder ?? await fs.mkdtemp(path.join(os.tmpdir(), 'speakfriend-'));
    if (folder) await fs.mkdir(folder, { recursive: true }); else this.temp.add(dir);
    const id = String(++this.n);
    this.map.set(id, { peer, mode: folder ? 'folder' : 'clipboard', dir, top: new Map() });
    return id;
  }
  private get(peer: Peer, id: string): Batch { const b = this.map.get(id); if (!b || b.peer !== peer) throw new Error('The copy was cancelled'); return b; }

  /** The first part of the path keeps its name for the whole batch; if it is taken, a number is added instead of replacing. */
  private async place(b: Batch, rel: string): Promise<string> {
    const [first, ...rest] = safePath(rel);
    if (!first) throw new Error('Invalid file name');
    let top = b.top.get(first);
    if (!top) {
      const { name, ext } = path.parse(first);
      top = first;
      for (let n = 2; await fs.lstat(path.join(b.dir, top)).then(() => true, () => false); n++) top = `${name} (${n})${ext}`;
      b.top.set(first, top);
    }
    return path.join(b.dir, top, ...rest);
  }
  async write(peer: Peer, id: string, rel: string, data: Uint8Array | null): Promise<void> {
    const b = this.get(peer, id);
    if (b.open?.name !== rel) {
      await b.open?.fh.close(); b.open = undefined;
      const at = await this.place(b, rel);
      if (!data) { await fs.mkdir(at, { recursive: true }); return; }
      await fs.mkdir(path.dirname(at), { recursive: true });
      b.open = { name: rel, path: at, fh: await fs.open(at, 'wx') };
    }
    if (data?.length) await b.open!.fh.writeFile(data);
  }
  /** Finishes a batch. A copy that stopped halfway leaves nothing behind that looks complete. */
  async end(peer: Peer, id: string, ok: boolean): Promise<string> {
    const b = this.get(peer, id);
    this.map.delete(id);
    await b.open?.fh.close();
    if (!ok) { if (b.open) await fs.rm(b.open.path, { force: true }); return b.dir; }
    const list = [...b.top.values()].map(x => path.join(b.dir, x));
    if (b.mode === 'clipboard') await this.put(list.map(p => pathToFileURL(p).href).join('\r\n'));
    return list.length === 1 ? list[0]! : b.dir;
  }
  async offer(peer: Peer, sid: string, uris: string): Promise<ClipFile[]> { const list = await expand(uris); this.offered.set(sid, { peer, list }); return list.map(x => x.file); }
  async chunk(peer: Peer, sid: string, index: number, at: number, size: number): Promise<Uint8Array> {
    const o = this.offered.get(sid), f = o?.peer === peer ? o.list[index] : undefined;
    if (!f || f.file.isDirectory) throw new Error('The file is no longer available');
    const fh = await fs.open(f.at, 'r');
    try {
      const b = new Uint8Array(Math.min(size, 16 << 20));
      let n = 0;
      for (;;) { const r = await fh.read(b, n, b.length - n, at + n); n += r.bytesRead; if (!r.bytesRead || n === b.length) break; }
      return b.subarray(0, n);
    } finally { await fh.close(); }
  }
  forget(sid: string): void { this.offered.delete(sid); }
  closeFor(peer: Peer): void {
    for (const [k, o] of this.offered) if (o.peer === peer) this.offered.delete(k);
    for (const [k, b] of [...this.map]) if (b.peer === peer) void this.end(peer, k, false).catch(() => {});
  }
  async clean(): Promise<void> { await Promise.all([...this.temp].map(d => fs.rm(d, { recursive: true, force: true }).catch(() => {}))); }
}
