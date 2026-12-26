import type { HistoryEntry, Item } from '../shared/types.ts';
import { errText, type Peer } from './context.ts';
import { Cancelled } from './ssh.ts';
import { runLine } from './shellrun.ts';

interface Live { item: Item; at: number; entry?: HistoryEntry; peer: Peer; user: string }

/** What a command can know about the session. Never the password. */
export const scriptEnv = (i: Item, user: string, ms?: number): Record<string, string> => ({
  SF_NAME: i.name, SF_HOST: i.host, SF_PORT: String(i.port), SF_PROTOCOL: i.protocol, SF_USER: user, ...(ms === undefined ? {} : { SF_SECONDS: String(Math.round(ms / 1000)) }),
});

/** Follows every session from start to end: commands around it, and how long it lasted. */
export class Sessions {
  private live = new Map<string, Live>();
  constructor(private o: {
    allow(peer: Peer, item: Item, command: string, why: 'before' | 'after'): Promise<boolean>;
    log(e: Omit<HistoryEntry, 'at'>): HistoryEntry | undefined; changed(): void;
  }) {}

  /** The command before connecting. Its failure stops the connection unless the person chose otherwise. */
  async before(peer: Peer, item: Item): Promise<void> {
    const cmd = item.options.before?.trim();
    if (!cmd) return;
    if (!await this.o.allow(peer, item, cmd, 'before')) throw new Cancelled();
    let why = '';
    try { const r = await runLine(cmd, { env: scriptEnv(item, item.username), timeout: 120000 }); if (r.code) why = (r.err || r.out).trim().split('\n').at(-1)?.slice(0, 300) || `exit ${r.code}`; }
    catch (e) { why = errText(e); }
    this.o.log({ itemId: item.id, name: item.name, protocol: item.protocol, host: item.host, ok: !why, detail: why || cmd.split('\n')[0]!.slice(0, 200), action: 'script' });
    if (why && !item.options.beforeOptional) throw new Error(`SCRIPT_FAILED: ${why}`);
  }

  begin(sid: string, peer: Peer, item: Item, entry?: HistoryEntry, user = item.username): void { this.live.set(sid, { item, at: Date.now(), entry, peer, user }); }

  end(sid: string): void {
    const s = this.live.get(sid);
    if (!s) return;
    this.live.delete(sid);
    const ms = Date.now() - s.at;
    if (s.entry) { s.entry.ms = ms; this.o.changed(); }
    const cmd = s.item.options.after?.trim();
    if (!cmd) return;
    void (async () => {
      if (!await this.o.allow(s.peer, s.item, cmd, 'after')) return;
      let why = '';
      try { const r = await runLine(cmd, { env: scriptEnv(s.item, s.user, ms), timeout: 120000 }); if (r.code) why = (r.err || r.out).trim().split('\n').at(-1)?.slice(0, 300) || `exit ${r.code}`; } catch (e) { why = errText(e); }
      this.o.log({ itemId: s.item.id, name: s.item.name, protocol: s.item.protocol, host: s.item.host, ok: !why, detail: why || cmd.split('\n')[0]!.slice(0, 200), action: 'script' });
      this.o.changed();
    })().catch(() => {});
  }
  endAll(): void { for (const k of [...this.live.keys()]) this.end(k); }
}
