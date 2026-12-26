import path from 'node:path';
import type { Credential } from '../shared/types.ts';
import type { Ctx, Peer } from './context.ts';
import type { Creds } from './resolve.ts';
import { Cancelled } from './ssh.ts';
import { run, runLine, type Ran } from './shellrun.ts';

const NAMES = { op: '1Password (op)', bw: 'Bitwarden (bw)', 'keepassxc': 'KeePassXC (keepassxc-cli)', pass: 'pass' };

/** Reads "user" and "password" out of what a manager or a command printed. */
export function parseSecret(text: string): { username?: string; password: string } {
  const t = text.trim();
  if (t.startsWith('{')) {
    try {
      const j = JSON.parse(t) as Record<string, unknown>, s = (...k: string[]) => { for (const x of k) if (typeof j[x] === 'string') return j[x] as string; return undefined; };
      const password = s('password', 'Password', 'secret', 'value');
      if (password !== undefined) return { username: s('username', 'user', 'login', 'UserName'), password };
    } catch { /* a password may start with a brace */ }
  }
  const [first = '', ...rest] = text.replace(/\r/g, '').split('\n');
  const user = rest.map(l => /^\s*(?:user(?:name)?|login|usuario)\s*[:=]\s*(.+?)\s*$/i.exec(l)?.[1]).find(Boolean);
  return { username: user, password: first };
}

/** Passwords that live in a password manager. They are read when they are needed and never saved in the vault. */
export class Secrets {
  /** What opens each manager, kept in memory until the vault is locked. */
  private open = new Map<string, string>();
  constructor(private ctx: Ctx, private allow: (peer: Peer, name: string, command: string, shared: boolean) => Promise<boolean>) {}
  forget(): void { this.open.clear(); }

  private async tool(bin: string, args: string[], o: Parameters<typeof run>[2] = {}): Promise<Ran> {
    // macOS starts apps with a short PATH that leaves out Homebrew.
    const extra = process.platform === 'win32' ? [] : ['/opt/homebrew/bin', '/usr/local/bin', '/Applications/KeePassXC.app/Contents/MacOS', '/snap/bin'];
    const extraWin = process.platform === 'win32' ? [path.join(process.env.ProgramFiles ?? 'C:\\Program Files', 'KeePassXC')] : [];
    const env = { ...o.env, PATH: [process.env.PATH ?? '', ...extra, ...extraWin].join(path.delimiter) };
    try { return await run(bin, args, { timeout: 90000, ...o, env }); }
    catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') throw new Error(`TOOL_MISSING: ${NAMES[bin === 'op' ? 'op' : bin === 'bw' ? 'bw' : bin === 'pass' ? 'pass' : 'keepassxc']}`, { cause: e }); throw e; }
  }

  private async master(peer: Peer, key: string, title: string): Promise<string> {
    const has = this.open.get(key);
    if (has !== undefined) return has;
    const r = await this.ctx.prompt(peer, { type: 'interactive', host: title, title: '', prompts: [{ prompt: this.ctx.settings().lang === 'es' ? 'Contraseña maestra' : 'Master password', echo: false }] });
    if (!r?.answers) throw new Cancelled();
    return r.answers[0] ?? '';
  }

  async read(peer: Peer, c: Credential): Promise<{ username?: string; password: string }> {
    const ref = (c.ref ?? '').trim();
    if (!ref) throw new Error('This credential does not say which entry to read');
    // An entry that looks like an option would change what the tool does.
    if (c.source !== 'command' && ref.startsWith('-')) throw new Error('The name of the entry is not valid');
    const fail = (r: Ran) => new Error(`SECRET_FAILED: ${(r.err || r.out).trim().split('\n').at(-1)?.slice(0, 300) || `exit ${r.code}`}`);
    switch (c.source) {
      case 'op': {
        if (ref.startsWith('op://')) { const r = await this.tool('op', ['read', '--no-newline', ref]); if (r.code) throw fail(r); return { password: r.out }; }
        const r = await this.tool('op', ['item', 'get', ref, ...(c.store ? ['--vault', c.store] : []), '--fields', 'label=username,label=password', '--format', 'json', '--reveal']);
        if (r.code) throw fail(r);
        const l = [JSON.parse(r.out) as unknown].flat() as { id?: string; label?: string; value?: string }[], get = (k: string) => l.find(f => f.id === k || f.label === k)?.value;
        return { username: get('username'), password: get('password') ?? '' };
      }
      case 'bw': {
        let session = this.open.get('bw') ?? process.env.BW_SESSION;
        const get = () => this.tool('bw', ['get', 'item', ref, '--nointeraction'], session ? { env: { BW_SESSION: session } } : {});
        let r = await get();
        if (r.code && /locked|session|master password|decrypt/i.test(r.err + r.out)) {
          const pw = await this.master(peer, 'bw!', 'Bitwarden');
          const u = await this.tool('bw', ['unlock', '--raw', '--nointeraction', '--passwordenv', 'SF_BW'], { env: { SF_BW: pw } });
          if (u.code) throw new Error('WRONG_PASSWORD');
          session = u.out.trim(); this.open.set('bw', session);
          r = await get();
        }
        if (r.code) throw fail(r);
        const j = JSON.parse(r.out) as { login?: { username?: string; password?: string } };
        if (!j.login) throw new Error('That Bitwarden entry is not a login');
        return { username: j.login.username ?? undefined, password: j.login.password ?? '' };
      }
      case 'keepassxc': {
        if (!c.store) throw new Error('Choose the KeePass database');
        const key = `kdbx:${c.store}`, pw = await this.master(peer, key, path.basename(c.store));
        const r = await this.tool('keepassxc-cli', ['show', '-q', '-s', '-a', 'UserName', '-a', 'Password', c.store, ref], { input: pw + '\n' });
        if (r.code) { this.open.delete(key); throw !r.err.trim() || /credentials|HMAC|invalid/i.test(r.err) ? new Error('WRONG_PASSWORD') : fail(r); }
        this.open.set(key, pw);
        const [username, password = ''] = r.out.replace(/\r/g, '').split('\n');
        return { username, password };
      }
      case 'pass': { const r = await this.tool('pass', ['show', ref]); if (r.code) throw fail(r); return parseSecret(r.out); }
      case 'command': {
        if (!await this.allow(peer, c.name, ref, !!c.team)) throw new Cancelled();
        const r = await runLine(ref, { timeout: 90000 });
        if (r.code) throw fail(r);
        return parseSecret(r.out);
      }
      default: throw new Error('Unknown password manager');
    }
  }

  async fill(peer: Peer, c: Creds): Promise<Creds> {
    const got = await this.read(peer, c.from!);
    // A name written in the credential wins over the one in the manager.
    let username = c.username || got.username || '', domain = c.domain;
    const bs = username.indexOf('\\');
    if (bs > 0) { domain ||= username.slice(0, bs); username = username.slice(bs + 1); }
    return { ...c, username, domain, password: got.password, ask: false, from: undefined };
  }
}
