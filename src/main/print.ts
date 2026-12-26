import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Peer } from './context.ts';

const MAX = 128 << 20;

/** Puts together what a remote computer prints. */
export class Printer {
  private jobs = new Map<string, { peer: Peer; parts: Uint8Array[]; size: number }>();
  private dirs: string[] = [];
  async take(peer: Peer, sid: string, job: number, data: Uint8Array | null, kind: 'pdf' | 'ps'): Promise<{ path: string; name: string; data: Uint8Array } | null> {
    const k = `${sid}/${job}`, j = this.jobs.get(k) ?? { peer, parts: [], size: 0 };
    if (data) {
      j.size += data.length; j.parts.push(data); this.jobs.set(k, j);
      if (j.size > MAX) { this.jobs.delete(k); throw new Error('The document is too large to print'); }
      return null;
    }
    this.jobs.delete(k);
    const all = Buffer.concat(j.parts), start = all.subarray(0, 1024).toString('latin1');
    if (!all.length) return null;
    // It opens with the programs of this computer, so nothing else may pass as a document.
    if (!(kind === 'pdf' ? start.includes('%PDF-') : /^(\x1b%-12345X|\x04)?[\s\S]{0,400}%!/.test(start))) throw new Error('PRINT_FORMAT');
    const dir = await mkdtemp(path.join(os.tmpdir(), 'rmp-print-'));
    this.dirs.push(dir);
    const d = new Date(), two = (n: number) => String(n).padStart(2, '0');
    const name = `Print ${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}.${two(d.getMinutes())}.${two(d.getSeconds())}.${kind}`, file = path.join(dir, name);
    await writeFile(file, all, { mode: 0o600 });
    return { path: file, name, data: all };
  }
  closeFor(p: Peer): void { for (const [k, j] of this.jobs) if (j.peer === p) this.jobs.delete(k); }
  async clean(): Promise<void> { for (const d of this.dirs.splice(0)) await rm(d, { recursive: true, force: true }).catch(() => {}); }
}
