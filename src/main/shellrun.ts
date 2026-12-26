import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export function winShell(): string {
  const ps7 = path.join(process.env.ProgramFiles ?? 'C:\\Program Files', 'PowerShell', '7', 'pwsh.exe');
  return existsSync(ps7) ? ps7 : 'powershell.exe';
}

export interface Ran { code: number; out: string; err: string }
const MAX = 1 << 20;

/** Runs a program without a window and collects what it prints. */
export function run(bin: string, args: string[], o: { env?: Record<string, string>; input?: string; timeout?: number; signal?: AbortSignal } = {}): Promise<Ran> {
  return new Promise((ok, no) => {
    const env = { ...process.env, ...o.env };
    delete env.ELECTRON_RUN_AS_NODE;
    // Its own group on Unix, so that a time limit ends everything the command started.
    const group = process.platform !== 'win32';
    const p = spawn(bin, args, { env, windowsHide: true, detached: group, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '', late = false;
    const kill = () => { try { if (group && p.pid) process.kill(-p.pid, 'SIGKILL'); else if (p.pid) spawn('taskkill', ['/pid', String(p.pid), '/t', '/f'], { windowsHide: true, stdio: 'ignore' }).on('error', () => p.kill()); } catch { /* already gone */ } };
    const t = setTimeout(() => { late = true; kill(); }, o.timeout ?? 60000);
    o.signal?.addEventListener('abort', kill, { once: true });
    p.stdout.setEncoding('utf8').on('data', (d: string) => { if (out.length < MAX) out += d; });
    p.stderr.setEncoding('utf8').on('data', (d: string) => { if (err.length < MAX) err += d; });
    p.stdin.on('error', () => {});
    p.once('error', e => { clearTimeout(t); no(e); });
    const end = (code: number | null) => {
      clearTimeout(t); o.signal?.removeEventListener('abort', kill);
      if (late) no(new Error('The command did not finish in time')); else ok({ code: code ?? 1, out, err });
    };
    // Something left running in the background may keep the pipes open: the command itself is what counts.
    p.once('exit', code => { setTimeout(() => end(code), 150); });
    p.stdin.end(o.input ?? '');
  });
}

/** A command line as the person would type it: PowerShell on Windows, sh elsewhere. */
export const runLine = (line: string, o: Parameters<typeof run>[2] = {}): Promise<Ran> => process.platform === 'win32'
  ? run(winShell(), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', line], o)
  : run('/bin/sh', ['-c', line], o);

/**
 * Commands this computer may run. The list stays outside the vault on purpose: a vault, a backup or a shared list
 * that arrives from elsewhere cannot run anything here until the person at this computer agrees.
 */
export class Trusted {
  private set: Set<string>;
  constructor(private file: string) { let l: string[] = []; try { l = JSON.parse(readFileSync(file, 'utf8')) as string[]; } catch { /* first time */ } this.set = new Set(l); }
  private id = (command: string) => createHash('sha256').update(command).digest('hex');
  has(command: string): boolean { return this.set.has(this.id(command)); }
  add(command: string): void { const n = this.set.size; if (this.set.add(this.id(command)).size > n) writeFileSync(this.file, JSON.stringify([...this.set]), { mode: 0o600 }); }
}
