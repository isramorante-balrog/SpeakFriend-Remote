import type { BulkResult, Item } from '../shared/types.ts';
import { emit, errText, type Ctx, type Peer } from './context.ts';
import { connectSsh } from './ssh.ts';

const MAX = 256 << 10, LANES = 8, LIMIT = 10 * 60000;

/** Runs one command on many SSH servers at once, each on its own connection. */
export class Bulk {
  private runs = new Map<string, { ac: AbortController; peer: Peer }>();
  constructor(private ctx: Ctx, private done: (i: Item, r: BulkResult, command: string) => void) {}

  async run(peer: Peer, id: string, items: Item[], command: string): Promise<void> {
    const ac = new AbortController(), queue = [...items];
    this.runs.set(id, { ac, peer });
    const lane = async () => {
      for (let i = queue.shift(); i; i = queue.shift()) {
        if (ac.signal.aborted) return;
        const r = await this.one(peer, id, i, command, ac.signal);
        emit(peer, 'bulk', id, r); this.done(i, r, command);
      }
    };
    try { await Promise.all(Array.from({ length: Math.min(LANES, items.length) }, lane)); } finally { this.runs.delete(id); }
  }

  private async one(peer: Peer, run: string, i: Item, command: string, signal: AbortSignal): Promise<BulkResult> {
    const t = Date.now(), r: BulkResult = { id: i.id, name: i.name, status: 'running', output: '' };
    emit(peer, 'bulk', run, { ...r });
    try {
      const link = await connectSsh(this.ctx, peer, i);
      try {
        await new Promise<void>((ok, no) => {
          const stop = () => no(new Error('CANCELLED')), late = setTimeout(() => no(new Error('The command did not finish in time')), LIMIT);
          const end = (e?: Error) => { clearTimeout(late); signal.removeEventListener('abort', stop); if (e) no(e); else ok(); };
          signal.addEventListener('abort', stop, { once: true });
          if (signal.aborted) stop();
          link.client.once('close', () => end(new Error('The server closed the connection')));
          link.client.exec(command, (e, ch) => {
            if (e) { end(e); return; }
            const add = (d: Buffer) => { if (r.output.length < MAX) r.output += d.toString('utf8'); };
            ch.on('data', add); ch.stderr.on('data', add);
            ch.on('exit', (code: number | null) => { r.code = code ?? -1; });
            ch.on('close', () => end());
            ch.end();
          });
        });
        r.status = r.code ? 'error' : 'ok';
      } finally { link.end(); }
    } catch (e) { r.status = 'error'; r.output += (r.output ? '\n' : '') + errText(e); }
    r.ms = Date.now() - t;
    return r;
  }
  stop(id: string): void { this.runs.get(id)?.ac.abort(); }
  closeFor(peer: Peer): void { for (const r of this.runs.values()) if (r.peer === peer) r.ac.abort(); }
  closeAll(): void { for (const r of this.runs.values()) r.ac.abort(); }
}
