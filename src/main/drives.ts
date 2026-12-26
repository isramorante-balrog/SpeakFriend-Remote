import { constants, promises as fs, type Stats } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DriveFile, DriveReply, DriveRequest, SharedDrive } from '../shared/types.ts';
import type { Peer } from './context.ts';

/** NTSTATUS answers ([MS-ERREF] 2.3.1). For a missing file xrdp only understands NO_SUCH_FILE; Windows takes it as well. */
export const ST = {
  OK: 0, INVALID_HANDLE: 0xc0000008, INVALID_PARAMETER: 0xc000000d, ACCESS_DENIED: 0xc0000022, NOT_FOUND: 0xc000000f, COLLISION: 0xc0000035,
  PATH_NOT_FOUND: 0xc000003a, SHARING: 0xc0000043, DISK_FULL: 0xc000007f, READ_ONLY: 0xc00000a2, NOT_SUPPORTED: 0xc00000bb, IS_DIRECTORY: 0xc00000ba,
  NOT_EMPTY: 0xc0000101, NOT_DIRECTORY: 0xc0000103, TOO_MANY: 0xc000011f, IO: 0xc0000185, NAME_INVALID: 0xc0000033,
} as const;
const ERR: Record<string, number> = {
  ENOENT: ST.NOT_FOUND, EACCES: ST.ACCESS_DENIED, EPERM: ST.ACCESS_DENIED, EEXIST: ST.COLLISION, ENOTEMPTY: ST.NOT_EMPTY, EISDIR: ST.IS_DIRECTORY, ENOTDIR: ST.NOT_DIRECTORY,
  ENOSPC: ST.DISK_FULL, EDQUOT: ST.DISK_FULL, EBUSY: ST.SHARING, EMFILE: ST.TOO_MANY, ENFILE: ST.TOO_MANY, EROFS: ST.READ_ONLY, ELOOP: ST.ACCESS_DENIED, ENAMETOOLONG: ST.NAME_INVALID,
};
class Status extends Error { constructor(readonly status: number) { super(`NTSTATUS ${status.toString(16)}`); } }

const WRITE_ACCESS = 0x50000006; // FILE_WRITE_DATA, FILE_APPEND_DATA, GENERIC_WRITE, GENERIC_ALL
const DIRECTORY = 0x1, NON_DIRECTORY = 0x40, DELETE_ON_CLOSE = 0x1000;
// The remaining one, 3, opens the file or makes it.
const SUPERSEDE = 0, OPEN = 1, CREATE = 2, OVERWRITE = 4, OVERWRITE_IF = 5;
const MAX_READ = 16 << 20;

interface Handle { root: Root; path: string; dir: boolean; fh?: fs.FileHandle; writable: boolean; remove: boolean }
interface Root extends SharedDrive { real: string }
interface Session { peer: Peer; roots: Map<number, Root>; handles: Map<number, Handle>; next: number; tail: Promise<unknown> }

const inside = (root: string, p: string) => { const r = path.relative(root, p); return r === '' || (r !== '..' && !r.startsWith('..' + path.sep) && !path.isAbsolute(r)); };

/** A Windows search pattern, with the old DOS wildcards that Explorer and cmd still send. */
export function matcher(pattern: string): (name: string) => boolean {
  if (pattern === '*' || pattern === '*.*' || pattern === '') return () => true;
  const re = [...pattern].map(c => c === '*' || c === '<' ? '.*' : c === '?' ? '.' : c === '>' ? '.?' : c === '"' ? '\\.?' : c.replace(/[\\^$.|+()[\]{}/-]/g, '\\$&')).join('');
  const r = new RegExp(`^${re}$`, 'iu');
  return n => r.test(n);
}

/** Splits a path sent by the server. Anything that could leave the shared folder is refused. */
export function parts(p: string): string[] {
  const out = p.split(/[\\/]/).filter(x => x && x !== '.');
  for (const x of out) if (x === '..' || x.includes('\0') || (process.platform === 'win32' && /[:<>"|?*]|[. ]$/.test(x))) throw new Status(ST.NAME_INVALID);
  return out;
}

/** The name the remote computer shows. Old servers accept only a short one without symbols. */
export const driveName = (folder: string): string => {
  const drive = /^([a-z]):\\?$/i.exec(folder);
  if (drive) return drive[1]!.toUpperCase();
  return (path.basename(folder) || os.hostname()).normalize('NFD').replace(/[^A-Za-z0-9 _-]+/g, '').trim().slice(0, 24) || 'Shared';
};

/**
 * Serves local folders to remote desktops. The RDP engine runs in the window, which has no access to files,
 * so it sends here each operation the server asks for.
 */
export class Drives {
  private map = new Map<string, Session>();

  /** Shares folders with one session. Those that cannot be read are left out and named. */
  async open(peer: Peer, sid: string, folders: { path: string; readOnly?: boolean }[]): Promise<{ drives: SharedDrive[]; missing: string[] }> {
    const s = this.map.get(sid) ?? { peer, roots: new Map<number, Root>(), handles: new Map<number, Handle>(), next: 1, tail: Promise.resolve() };
    this.map.set(sid, s);
    const drives: SharedDrive[] = [], missing: string[] = [];
    for (const f of folders) {
      try {
        const real = await fs.realpath(f.path);
        if ([...s.roots.values()].some(r => r.real === real)) continue;
        await fs.readdir(real);
        const used = new Set([...s.roots.values()].map(r => r.name.toLowerCase())), base = driveName(real);
        let name = base;
        for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base} ${n}`;
        const id = Math.max(100, ...s.roots.keys()) + 1;
        const root: Root = { id, name, path: f.path, readOnly: !!f.readOnly, real };
        s.roots.set(id, root);
        drives.push({ id, name, path: f.path, readOnly: root.readOnly });
      } catch { missing.push(f.path); }
    }
    return { drives, missing };
  }

  /** Stops sharing one folder. Open files are closed at once. */
  async unshare(sid: string, id: number): Promise<void> {
    const s = this.map.get(sid);
    if (!s) return;
    s.roots.delete(id);
    for (const [k, h] of s.handles) if (h.root.id === id) { s.handles.delete(k); await h.fh?.close().catch(() => {}); }
  }

  /** Requests run one by one: a later one can depend on what an earlier one left on disk. */
  op(peer: Peer, sid: string, q: DriveRequest): Promise<DriveReply> {
    const s = this.map.get(sid);
    if (!s || s.peer !== peer) return Promise.resolve({ id: q.id, status: ST.INVALID_HANDLE });
    const run = s.tail.then(async (): Promise<DriveReply> => {
      try { return { id: q.id, status: ST.OK, ...await this.run(s, q) }; }
      catch (e) { return { id: q.id, status: e instanceof Status ? e.status : ERR[(e as NodeJS.ErrnoException).code ?? ''] ?? ST.IO }; }
    });
    s.tail = run;
    return run;
  }

  private async run(s: Session, q: DriveRequest): Promise<Partial<DriveReply>> {
    if (q.op === 'reset') { await this.drop(s); return {}; }
    if (q.op === 'announced') return {};
    if (q.op === 'create') return this.create(s, q);
    const h = s.handles.get(q.fileId);
    if (!h || h.root.id !== q.deviceId) throw new Status(ST.INVALID_HANDLE);
    switch (q.op) {
      case 'close': return this.release(s, q.fileId, h);
      case 'flush': if (h.writable) await h.fh?.sync(); return {};
      case 'stat': return { stat: { ...this.describe(await fs.stat(h.path)), deletePending: h.remove } };
      case 'volume': { const v = await fs.statfs(h.root.real); return { total: v.blocks * v.bsize, free: v.bavail * v.bsize }; }
      case 'list': return { entries: await this.list(h.root, q.path) };
      case 'read': {
        if (!h.fh) throw new Status(h.dir ? ST.IS_DIRECTORY : ST.ACCESS_DENIED);
        const b = new Uint8Array(Math.min(q.length, MAX_READ));
        let n = 0;
        for (;;) { const r = await h.fh.read(b, n, b.length - n, q.offset + n); n += r.bytesRead; if (!r.bytesRead || n === b.length) break; }
        return { data: b.subarray(0, n) };
      }
      case 'write': {
        const fh = this.writer(h);
        // Offsets past what a number can hold mean "at the end".
        let at = Number.isSafeInteger(q.offset) && q.offset >= 0 ? q.offset : (await fh.stat()).size;
        for (let n = 0; n < q.data.length;) { const r = await fh.write(q.data, n, q.data.length - n, at); n += r.bytesWritten; at += r.bytesWritten; }
        return { length: q.data.length };
      }
      case 'setSize': await this.writer(h).truncate(q.size); return {};
      case 'setBasic': {
        this.mutable(h.root);
        const st = await fs.stat(h.path);
        if (q.written > 0 || q.accessed > 0) await fs.utimes(h.path, (q.accessed > 0 ? q.accessed : st.atimeMs) / 1000, (q.written > 0 ? q.written : st.mtimeMs) / 1000);
        return {};
      }
      case 'setDelete': {
        this.mutable(h.root);
        if (q.delete && h.path === h.root.real) throw new Status(ST.ACCESS_DENIED);
        if (q.delete && h.dir && (await fs.readdir(h.path)).length) throw new Status(ST.NOT_EMPTY);
        h.remove = q.delete;
        return {};
      }
      case 'rename': {
        this.mutable(h.root);
        if (h.path === h.root.real) throw new Status(ST.ACCESS_DENIED);
        const to = await this.locate(h.root, q.to);
        // Changing only upper and lower case finds the same file on Windows and macOS.
        if (to.stat && !q.replace && !(to.stat.ino === (await fs.stat(h.path)).ino && to.path.toLowerCase() === h.path.toLowerCase())) throw new Status(ST.COLLISION);
        const target = to.stat ? path.join(path.dirname(to.path), parts(q.to).at(-1)!) : to.path, from = h.path;
        await fs.rename(from, target);
        for (const x of s.handles.values()) if (x.path === from || x.path.startsWith(from + path.sep)) x.path = target + x.path.slice(from.length);
        return {};
      }
    }
  }

  private mutable(r: Root): void { if (r.readOnly) throw new Status(ST.READ_ONLY); }
  private writer(h: Handle): fs.FileHandle { this.mutable(h.root); if (!h.fh || !h.writable) throw new Status(ST.ACCESS_DENIED); return h.fh; }

  /** Finds a path inside the shared folder. Links are followed only while they stay inside it. */
  private async locate(root: Root, p: string): Promise<{ path: string; stat?: Stats }> {
    const list = parts(p), full = path.join(root.real, ...list);
    const real = await fs.realpath(full).catch((e: NodeJS.ErrnoException) => { if (e.code === 'ENOENT') return null; throw e; });
    if (real !== null) {
      if (!inside(root.real, real)) throw new Status(ST.ACCESS_DENIED);
      return { path: real, stat: await fs.stat(real) };
    }
    // A link that points nowhere could make a new file appear outside.
    if (await fs.lstat(full).then(() => true, () => false)) throw new Status(ST.ACCESS_DENIED);
    const parent = await fs.realpath(path.dirname(full)).catch(() => { throw new Status(ST.PATH_NOT_FOUND); });
    if (!inside(root.real, parent)) throw new Status(ST.ACCESS_DENIED);
    return { path: path.join(parent, list.at(-1)!) };
  }

  private async create(s: Session, q: Extract<DriveRequest, { op: 'create' }>): Promise<Partial<DriveReply>> {
    const root = s.roots.get(q.deviceId);
    if (!root) throw new Status(ST.INVALID_HANDLE);
    const at = await this.locate(root, q.path), had = !!at.stat;
    const wantDir = !!(q.options & DIRECTORY);
    if (at.stat) {
      if (q.disposition === CREATE) throw new Status(ST.COLLISION);
      if (wantDir && !at.stat.isDirectory()) throw new Status(ST.NOT_DIRECTORY);
      if (q.options & NON_DIRECTORY && at.stat.isDirectory()) throw new Status(ST.IS_DIRECTORY);
      // Opening a pipe or a device could wait forever.
      if (!at.stat.isDirectory() && !at.stat.isFile()) throw new Status(ST.ACCESS_DENIED);
    } else if (q.disposition === OPEN || q.disposition === OVERWRITE) throw new Status(ST.NOT_FOUND);
    const dir = at.stat ? at.stat.isDirectory() : wantDir;
    const clears = had && !dir && (q.disposition === SUPERSEDE || q.disposition === OVERWRITE || q.disposition === OVERWRITE_IF);
    const remove = !!(q.options & DELETE_ON_CLOSE);
    if (!had || clears || remove) this.mutable(root);
    if (remove && at.path === root.real) throw new Status(ST.ACCESS_DENIED);
    const asks = !!(q.desiredAccess & WRITE_ACCESS) && !dir;
    if (asks) this.mutable(root);
    const h: Handle = { root, path: at.path, dir, writable: asks || !had || clears, remove };
    if (dir) { if (!had) await fs.mkdir(at.path); h.writable = false; }
    else {
      const flags = (h.writable ? constants.O_RDWR : constants.O_RDONLY) | (had ? 0 : constants.O_CREAT | constants.O_EXCL) | (constants.O_NOFOLLOW ?? 0);
      h.fh = await fs.open(at.path, flags).catch(async (e: NodeJS.ErrnoException) => {
        // A file that can be written but not read, or whose content nobody asked for.
        if (h.writable || !['EACCES', 'EPERM'].includes(e.code ?? '') || q.desiredAccess & 0x80000001) throw e;
        return undefined;
      });
      if (clears) await h.fh?.truncate(0);
    }
    const fileId = s.next++;
    s.handles.set(fileId, h);
    const information = !had ? 2 : clears ? (q.disposition === SUPERSEDE ? 0 : 3) : 1;
    return { fileId, information, stat: this.describe(await fs.stat(at.path)) };
  }

  private async release(s: Session, id: number, h: Handle): Promise<Partial<DriveReply>> {
    s.handles.delete(id);
    await h.fh?.close();
    if (h.remove) { if (h.dir) await fs.rmdir(h.path); else await fs.unlink(h.path); }
    return {};
  }

  private describe(st: Stats): DriveFile {
    const dir = st.isDirectory();
    return { dir, size: dir ? 0 : st.size, created: st.birthtimeMs || st.mtimeMs, accessed: st.atimeMs, written: st.mtimeMs, changed: st.ctimeMs, attributes: (dir ? 0x10 : 0x20) };
  }

  private async list(root: Root, query: string): Promise<DriveFile[]> {
    const cut = Math.max(query.lastIndexOf('\\'), query.lastIndexOf('/'));
    const match = matcher(query.slice(cut + 1)), at = await this.locate(root, query.slice(0, Math.max(0, cut)));
    if (!at.stat) throw new Status(ST.PATH_NOT_FOUND);
    // macOS finds a file by either form of its accents, and Windows expects the composed one.
    const names = (await fs.readdir(at.path)).map(n => process.platform === 'darwin' ? n.normalize('NFC') : n).filter(match), out: DriveFile[] = [];
    if (match('.')) { const d = this.describe(at.stat); out.push({ ...d, name: '.' }, { ...d, name: '..' }); }
    const found = new Array<DriveFile | null>(names.length).fill(null);
    let next = 0;
    await Promise.all(Array.from({ length: 16 }, async () => {
      for (let i = next++; i < names.length; i = next++) {
        const name = names[i]!, st = await fs.stat(path.join(at.path, name)).catch(() => null);
        if (st && (st.isFile() || st.isDirectory())) found[i] = { ...this.describe(st), name, ...(name.startsWith('.') ? { attributes: this.describe(st).attributes! | 0x2 } : {}) };
      }
    }));
    for (const f of found) if (f) out.push(f);
    return out;
  }

  private async drop(s: Session): Promise<void> {
    const all = [...s.handles.values()];
    s.handles.clear();
    // The session is gone, so what was marked for deletion stays: losing the connection must never delete a file.
    await Promise.all(all.map(h => h.fh?.close().catch(() => {})));
  }
  end(sid: string): void { const s = this.map.get(sid); if (!s) return; this.map.delete(sid); void s.tail.then(() => this.drop(s)); }
  closeFor(peer: Peer): void { for (const [k, s] of [...this.map]) if (s.peer === peer) this.end(k); }
  closeAll(): void { for (const k of [...this.map.keys()]) this.end(k); }
}
