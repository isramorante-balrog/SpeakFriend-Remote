import { app, BrowserWindow, clipboard, ClipboardItem, dialog, ipcMain, Menu, net as enet, nativeImage, Notification, screen, powerMonitor, powerSaveBlocker, protocol, safeStorage, session, shell, systemPreferences, Tray, type Session, type WebContents } from 'electron';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import dgram from 'node:dgram';
import { existsSync, promises as fs, readFileSync, watchFile, writeFileSync, unwatchFile } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { avdIds, type AiProvider, HISTORY_MAX, newItem, parseQuick, uid, type Clip, type Credential, type Doc, type Handoff, type HistoryEntry, type Item, type PromptReq, type PromptRes, type Rpc, type VaultStatus } from '../shared/types.ts';
import { checkUrl } from './ai.ts';
import { Assistant } from './assistant.ts';
import { costOf, Pilot } from './pilot.ts';
import { Bulk } from './bulk.ts';
import { emit, errText, type Ctx, type Peer } from './context.ts';
import { driveName, Drives } from './drives.ts';
import { Files } from './files.ts';
import { Gateway } from './gateway.ts';
import { Link } from './link.ts';
import { detect, fromSshConfig, toCsv, toRdpFile } from './importers.ts';
import { Pickup } from './pickup.ts';
import { Printer } from './print.ts';
import { Recorder } from './recorder.ts';
import { redact, resolveCreds, type Creds } from './resolve.ts';
import { Secrets } from './secrets.ts';
import { serialPorts } from './serial.ts';
import { Sessions } from './sessions.ts';
import { Trusted } from './shellrun.ts';
import { askCreds, Cancelled, tcpConnect } from './ssh.ts';
import { localItem, Terminals } from './terminals.ts';
import { rootOf, sameShared, Teams } from './teams.ts';
import { Tunnels } from './tunnels.ts';
import { Updates } from './updates.ts';
import { BrowserPeer, Web } from './web.ts';
import { exportBackup, importBackup, Vault } from './vault.ts';

// The app was called RDP Manager Pro until 1.2. The profile folder and the entry in the system keystore keep that name,
// or people who update would lose their connections. Chromium takes the keystore name before the app is ready.
app.setName('RDP Manager Pro');
app.setPath('userData', process.env.RMP_DATA_DIR ?? path.join(app.getPath('appData'), 'RDP Manager Pro'));
// The app only talks to the servers you add: no Chromium component or dictionary downloads.
for (const f of ['disable-component-update', 'disable-background-networking', 'no-pings']) app.commandLine.appendSwitch(f);
app.on('session-created', s => { s.setSpellCheckerLanguages([]); s.setSpellCheckerEnabled(false); });
app.setAppUserModelId('com.rdpmanagerpro.app');
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);
if (!app.requestSingleInstanceLock()) app.exit(0);

const pointer = () => path.join(app.getPath('userData'), 'location.json');
const defaultVault = () => path.join(app.getPath('userData'), 'vault.json');
function vaultPath(): string { try { return (JSON.parse(readFileSync(pointer(), 'utf8')) as { path: string }).path || defaultVault(); } catch { return defaultVault(); } }

const osAvailable = () => { try { return safeStorage.isEncryptionAvailable() && (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text'); } catch { return false; } };
const vault = new Vault(vaultPath(), {
  available: osAvailable,
  protect: b => safeStorage.encryptString(b.toString('base64')),
  unprotect: b => Buffer.from(safeStorage.decryptString(b), 'base64'),
});

const windows = new Set<BrowserWindow>();
const peers = (): Peer[] => [...[...windows].filter(w => !w.isDestroyed()).map(w => w.webContents), ...web.peers];
const need = (): Doc => { if (!vault.doc) throw new Error('The vault is locked'); return vault.doc; };
const find = (id: string): Item => { const i = need().items.find(x => x.id === id) ?? temp.get(id); if (!i) throw new Error('The connection no longer exists'); return i; };
/** Quick connections and local terminals that were never saved. */
const temp = new Map<string, Item>();

const prompts = new Map<string, { done: (r: PromptRes) => void; to: Peer }>();
const ctx: Ctx = {
  doc: need,
  settings: () => need().settings,
  prompt: (to: Peer, req: PromptReq) => new Promise(ok => {
    if (to.isDestroyed()) return ok(null);
    const id = uid();
    prompts.set(id, { done: ok, to });
    emit(to, 'prompt', id, req);
  }),
  remember: async (key, fingerprint, kind) => { need().knownHosts[key] = { fingerprint, kind, addedAt: Date.now() }; await commit(); },
  logDir: () => {
    const old = path.join(app.getPath('documents'), 'RDP Manager Pro', 'logs');
    return existsSync(old) ? old : path.join(app.getPath('documents'), 'SpeakFriend Remote', 'logs');
  },
  secret: (p, c) => secrets.fill(p, c),
  mayUse,
};

const trusted = new Trusted(path.join(app.getPath('userData'), 'trusted-commands.json'));
/** Commands that came from elsewhere run only after the person at this computer has read and accepted them. */
async function mayRun(p: Peer, name: string, command: string, why: 'before' | 'after' | 'secret' | 'local', shared: boolean): Promise<boolean> {
  if (trusted.has(command)) return true;
  if (!(await ctx.prompt(p, { type: 'run', name, command, why, shared }))?.ok) return false;
  trusted.add(command);
  return true;
}
const entryKey = (c: Credential): string => JSON.stringify(['entry', c.source, c.store ?? '', (c.ref ?? '').trim()]);
/**
 * Whoever edits a shared list chooses the address, and could point it at a server of their own to collect passwords.
 * So a personal password, or one read from the manager of this person, goes to each server only after a yes.
 */
async function mayUse(p: Peer, item: Item, c: Creds): Promise<boolean> {
  const o = c.origin, reads = !!o?.source, host = `${item.host}:${item.port}`;
  if (item.team ? !(reads || (o ? !o.team : c.typed)) : !reads || o?.source === 'command') return true;
  const key = item.team ? JSON.stringify(['use', o?.id ?? `typed/${item.id}`, o && reads ? entryKey(o) : '', host]) : entryKey(o!);
  if (trusted.has(key)) return true;
  if (!(await ctx.prompt(p, { type: 'use', name: item.name, host, credential: o?.name ?? '', entry: reads ? o!.ref ?? '' : '', shared: !!item.team }))?.ok) return false;
  trusted.add(key);
  return true;
}
/** What the person writes here is accepted by writing it, unless the same text already arrived from elsewhere. */
function accept(command: string | undefined, before: string | undefined, id: string): void {
  if (!command?.trim() || command === before) return;
  const c = command.trim(), d = need();
  const known = d.items.some(i => i.id !== id && [i.options.before, i.options.after, i.protocol === 'local' ? i.options.shell : undefined].some(x => x?.trim() === c)) || d.credentials.some(x => x.id !== id && x.source === 'command' && x.ref?.trim() === c);
  if (!known) trusted.add(c);
}

function log(e: Omit<HistoryEntry, 'at'>): HistoryEntry | undefined {
  if (!vault.doc) return undefined;
  const h = vault.doc.history, x: HistoryEntry = { at: Date.now(), ...e };
  // Two things in the same millisecond must stay apart when copies of the vault are merged.
  while (h[0] && h[0].at >= x.at && h[0].itemId === x.itemId) x.at = h[0].at + 1;
  h.unshift(x); h.length = Math.min(h.length, HISTORY_MAX);
  return x;
}
let soon: NodeJS.Timeout | undefined;
/** Saves a little later, so that many small notes cost one write. */
const later = (): void => { clearTimeout(soon); soon = setTimeout(() => void commit().catch(() => {}), 800); };
const secrets = new Secrets(ctx, (p, name, command, shared) => mayRun(p, name, command, 'secret', shared));
const recorder = new Recorder(() => path.join(path.dirname(ctx.logDir()), 'recordings'));
const sessions = new Sessions({ allow: (p, i, c, why) => mayRun(p, i.name, c, why, !!i.team), log, changed: later });
const bulk = new Bulk(ctx, (i, r, command) => { log({ itemId: i.id, name: i.name, protocol: i.protocol, host: i.host, ok: r.status === 'ok', detail: command.slice(0, 200), action: 'command', ms: r.ms }); later(); });
const assistant = new Assistant({
  doc: need, find, commit: () => commit(), log: e => { log(e); later(); }, fetch: (u, i) => enet.fetch(u, i),
  home: app.isPackaged ? undefined : process.env.RMP_AI_HOME,
});
const pilot = new Pilot({ doc: need, find, commit: () => commit(), log: e => { log(e); later(); }, fetch: (u, i) => enet.fetch(u, i) }, assistant);
const link = new Link({
  drives: id => !!vault.doc && assistant.drives(id) === 'yes', pilot,
  setup: () => need().ai.drive,
  dir: app.getPath('userData'), server: path.join(import.meta.dirname, '../link/index.cjs'),
  allowed: id => !!vault.doc && assistant.place(id).allowed === 'yes', find: id => id === 'local' ? localItem() : find(id), mask: t => assistant.mask(t).text,
  log: (i, ok, detail) => { log({ itemId: i.id, name: i.name, protocol: i.protocol, host: i.host, ok, detail, action: 'ai' }); later(); },
  prompt: (p, q, stop) => new Promise(ok => {
    if (p.isDestroyed() || stop.aborted) return ok(null);
    const id = uid();
    prompts.set(id, { done: ok, to: p });
    stop.addEventListener('abort', () => { if (prompts.delete(id)) { emit(p, 'prompt:end', id); ok(null); } }, { once: true });
    emit(p, 'prompt', id, q);
    // The person is looking at another app.
    if (p instanceof BrowserPeer) { if (Notification.isSupported()) new Notification({ title: 'SpeakFriend Remote', body: need().settings.lang === 'es' ? 'La IA pide ver una sesión. Responde en la pestaña del navegador.' : 'The AI asks to see a session. Answer in the browser tab.' }).show(); }
    else { const w = winOf(p); if (w.isMinimized()) w.restore(); w.show(); w.focus(); app.focus({ steal: true }); }
  }),
});
const teams = new Teams(need);
const ended = (sid: string): void => sessions.end(sid);
const terms = new Terminals(ctx, recorder, ended, (p, i) => mayRun(p, i.name, i.options.shell!.trim(), 'local', !!i.team));
const files = new Files(ctx, ended, (i, t) => {
  if (t.status === 'cancelled') return;
  log({ itemId: i.id, name: i.name, protocol: i.protocol, host: i.host, ok: t.status === 'done', detail: `${t.dir === 'up' ? '↑' : '↓'} ${t.name}${t.error ? `: ${t.error}` : ''}`, action: 'transfer' }); later();
});
const gateway = new Gateway(ctx, ended), printer = new Printer(), tunnels = new Tunnels(ctx, peers), drives = new Drives(), pickup = new Pickup(u => putClip({ [URIS]: u }));

/** Saves and tells every window about the new state. */
async function commit(): Promise<Doc> {
  await vault.save();
  const d = redact(need());
  for (const p of peers()) emit(p, 'doc', d);
  return d;
}
/** Changes the vault, or leaves it as it was when a shared list does not allow the change. */
async function edit(f: (d: Doc, touched: Set<string>) => void): Promise<Doc> {
  const d = need(), keep = structuredClone({ items: d.items, credentials: d.credentials, tunnels: d.tunnels, teams: d.teams, mine: d.mine, chats: d.chats, projects: d.projects, deleted: d.deleted }), touched = new Set<string>();
  try { f(d, touched); for (const t of teams.settle()) touched.add(t); }
  catch (e) { Object.assign(d, keep); throw e; }
  const r = await commit();
  for (const t of touched) if (d.teams.some(x => x.id === t)) void syncTeam(t);
  return r;
}
async function syncTeam(id: string): Promise<void> { if (vault.doc?.teams.some(t => t.id === id) && await teams.sync(id).catch(() => false)) await commit(); else if (vault.doc) await vault.save(); }

function track(item: Item, ok: boolean, detail?: string): HistoryEntry | undefined {
  if (!vault.doc) return undefined;
  const d = vault.doc, entry = log({ itemId: item.id, name: item.name, protocol: item.protocol, host: item.host, ok, detail });
  const saved = d.items.find(i => i.id === item.id);
  if (saved && ok) saved.lastUsed = Date.now();
  void commit().catch(() => {});
  return entry;
}
async function tracked<T>(p: Peer, sid: string, item: Item, f: () => Promise<T>): Promise<T> {
  try { await sessions.before(p, item); const r = await f(); sessions.begin(sid, p, item, track(item, true)); return r; }
  catch (e) { if (!(e instanceof Cancelled)) track(item, false, errText(e)); throw e; }
}

let idle: NodeJS.Timeout | undefined, looking: NodeJS.Timeout | undefined;
async function lock(): Promise<void> {
  clearInterval(idle); clearInterval(looking);
  unwatchFile(vault.file);
  link.stop(); pilot.closeAll(); assistant.closeAll(); bulk.closeAll(); recorder.closeAll(); secrets.forget();
  terms.closeAll(); files.closeAll(); tunnels.stopAll(); gateway.closeAll(); drives.closeAll();
  for (const p of prompts.values()) p.done(null);
  prompts.clear(); temp.clear();
  sessions.endAll(); clearTimeout(soon);
  if (vault.doc) await vault.save().catch(() => {});
  await vault.lock();
  for (const p of peers()) emit(p, 'locked');
}
function opened(peer: Peer): Doc {
  const d = need();
  watchFile(vault.file, { interval: 3000 }, () => {
    void vault.refresh().then(ch => { if (ch) { const r = redact(need()); for (const p of peers()) emit(p, 'doc', r); } }).catch(() => {});
  });
  clearInterval(idle);
  idle = setInterval(() => { const m = vault.doc?.settings.autoLockMinutes ?? 0; if (m > 0 && vault.mode === 'password' && powerMonitor.getSystemIdleTime() >= m * 60) void lock(); }, 15000);
  updates.start();
  void link.start().catch(() => {});
  clearInterval(looking);
  const look = () => { void teams.stale().then(async l => { for (const t of l) await syncTeam(t); }).catch(() => {}); };
  looking = setInterval(look, 5000); look();
  void recorder.prune(d.settings.recordDays).catch(() => {});
  for (const t of d.tunnels) if (t.autoStart) void tunnels.start(peer, t).catch(() => {});
  for (const p of peers()) if (p !== peer) emit(p, 'doc', redact(d));
  return redact(d);
}

const status = async (): Promise<VaultStatus> => {
  const p = await vault.peek();
  return { state: vault.doc ? 'open' : p.exists ? 'locked' : 'new', mode: p.mode, osAvailable: osAvailable(), path: vault.file };
};

const handlers = new Map<string, (peer: Peer, ...a: never[]) => unknown>();
function handle<K extends keyof Rpc>(ch: K, f: (peer: Peer, ...a: Parameters<Rpc[K]>) => Promise<ReturnType<Rpc[K]>> | ReturnType<Rpc[K]>): void {
  handlers.set(ch, f as never);
  ipcMain.handle(ch, async (e, ...a) => {
    if (!e.senderFrame || e.senderFrame !== e.sender.mainFrame || !e.senderFrame.url.startsWith('app://main/')) throw new Error('Forbidden');
    // Electron adds noise to thrown errors, so they travel as plain data.
    try { return { ok: true, value: await f(e.sender, ...a as Parameters<Rpc[K]>) }; } catch (err) { return { ok: false, error: errText(err) }; }
  });
}

/** Puts back the secrets the UI never had. Undefined means "not touched", an empty text means "remove". */
const keep = <T extends { password?: string }>(next: T, old: T | undefined): T => ({ ...next, password: next.password === undefined ? old?.password : next.password });

/** File dialogs belong to a window. A browser picks and downloads files by itself. */
const winOf = (p: Peer) => { const w = p instanceof BrowserPeer ? null : BrowserWindow.fromWebContents(p as WebContents); if (!w) throw new Error('Do this in the app window'); return w; };
async function saveAs(p: Peer, name: string, data: string | Uint8Array): Promise<string | null> {
  if (p instanceof BrowserPeer) { p.send('download', name, typeof data === 'string' ? new TextEncoder().encode(data) : data); return name; }
  const r = await dialog.showSaveDialog(winOf(p), { defaultPath: name });
  if (!r.filePath) return null;
  await fs.writeFile(r.filePath, data, { mode: 0o600 });
  return r.filePath;
}

/** The dialog also serves browsers, which cannot tell the app where a folder is. */
async function pickFolder(p: Peer): Promise<string | null> {
  const o = { properties: ['openDirectory' as const, 'createDirectory' as const] };
  if (p instanceof BrowserPeer) app.focus({ steal: true });
  const r = p instanceof BrowserPeer ? await dialog.showOpenDialog(o) : await dialog.showOpenDialog(winOf(p), o);
  return r.filePaths[0] ?? null;
}

const URIS = 'text/uri-list';
async function readClip(): Promise<Clip> {
  const got = new Map<string, Buffer>();
  for (const item of await clipboard.read()) for (const t of [URIS, 'text/plain', 'text/html', 'image/png'] as const) {
    if (!item.types.includes(t) || got.has(t)) continue;
    // Another program may clear the clipboard between both steps.
    const b = await item.getType(t).catch(() => null);
    if (b) got.set(t, Buffer.from(await b.arrayBuffer()));
  }
  const files = got.has(URIS) && /^file:/m.test(got.get(URIS)!.toString()), h = createHash('sha256');
  for (const [t, b] of got) if (!files || t === URIS) h.update(`${t}:${b.length};`).update(b);
  const stamp = h.digest('hex'), html = got.get('text/html'), image = got.get('image/png');
  if (files) return { stamp, text: '', files };
  return { stamp, text: got.get('text/plain')?.toString('utf8') ?? '', html: html && html.length < 4 << 20 ? html.toString('utf8') : undefined, image: image?.length ? new Uint8Array(image) : undefined, files };
}
const putClip = async (v: Record<string, string | Uint8Array>): Promise<void> => {
  await clipboard.write([new ClipboardItem(Object.fromEntries(Object.entries(v).map(([k, x]) => [k, new Blob([x as Uint8Array<ArrayBuffer>], { type: k })])))]);
};

/** While a tab is kept alive this computer does not go to sleep, because that would cut the session. The screen can still turn off. */
const awake = new Set<Peer>();
let blocker = -1;
function stayAwake(): void {
  if (awake.size && blocker < 0) blocker = powerSaveBlocker.start('prevent-app-suspension');
  else if (!awake.size && blocker >= 0) { powerSaveBlocker.stop(blocker); blocker = -1; }
}

/** Tests pretend to have several monitors; an installed copy never does. */
type Display = Pick<Electron.Display, 'id' | 'bounds' | 'scaleFactor'>;
const fake: Display[] | null = !app.isPackaged && process.env.RMP_SCREENS ? JSON.parse(process.env.RMP_SCREENS) as Display[] : null;
const displays = (): Display[] => fake ?? screen.getAllDisplays();
/** Windows that asked for the microphone for a connection that has it turned on. */
const micFor = new Set<Peer>();
const note = (name: string, detail: string): void => { log({ itemId: 'team', name, protocol: 'local', host: '', ok: true, detail, action: 'team' }); };
/** A backup never takes along passwords that the person may use but not see. */
const mayLeave = (d: Doc): Doc => ({
  ...d, teams: d.teams.map(({ id, updatedAt, name, file, member, memberName, role, owner, rev }) => ({ id, updatedAt, name, file, member, memberName, role, owner, rev })),
  items: d.items.map(i => teams.canWrite(i.team) ? i : { ...i, password: undefined }), credentials: d.credentials.map(c => teams.canWrite(c.team) ? c : { ...c, password: undefined, privateKey: undefined, passphrase: undefined }),
});

function wire(): void {
  handle('vault:status', status);
  handle('vault:create', async (p, mode, pw) => { await vault.create(mode, pw); return opened(p); });
  handle('vault:unlock', async (p, pw) => { if (!vault.doc) await vault.unlock(pw); return opened(p); });
  handle('vault:lock', lock);
  handle('vault:changePassword', async (_p, mode, cur, next) => {
    need();
    if (vault.mode === 'password' && !await vault.verify(cur)) throw new Error('WRONG_PASSWORD');
    await vault.rewrap(mode, next);
  });
  handle('vault:move', async (p, how) => {
    if (how === 'default') { await lock(); vault.file = defaultVault(); await fs.rm(pointer(), { force: true }); return status(); }
    if (how === 'open') {
      const r = await dialog.showOpenDialog(winOf(p), { filters: [{ name: 'Vault', extensions: ['json'] }], properties: ['openFile'] });
      if (!r.filePaths[0]) return null;
      await new Vault(r.filePaths[0], { available: () => false, protect: b => b, unprotect: b => b }).peek();
      await lock(); vault.file = r.filePaths[0];
    } else {
      need();
      if (vault.mode === 'os') throw new Error('Set a master password first: a vault tied to this computer cannot be opened on another one.');
      const r = await dialog.showSaveDialog(winOf(p), { defaultPath: 'speakfriend-remote-vault.json' });
      if (!r.filePath) return null;
      await vault.save();
      await fs.copyFile(vault.file, r.filePath);
      await lock(); vault.file = r.filePath;
    }
    writeFileSync(pointer(), JSON.stringify({ path: vault.file }));
    return status();
  });

  handle('doc:get', () => redact(need()));
  handle('doc:saveItems', (_p, items) => {
    const now = Date.now();
    return edit((d, touched) => {
      for (const { hasPassword: _h, ...raw } of items) {
        const at = d.items.findIndex(x => x.id === raw.id), old = d.items[at];
        const next: Item = { ...keep(raw as Item, old ?? temp.get(raw.id)), updatedAt: now, team: old?.team };
        if (raw.id.startsWith('team:')) { if (!old) throw new Error('Invalid name'); next.parentId = null; }
        if (old?.team) {
          // Favourites, folders of this computer and the like belong to each person and travel nowhere.
          if (sameShared(old, next) && old.order === next.order) next.updatedAt = old.updatedAt;
          else { if (!teams.canWrite(old.team)) throw new Error('TEAM_READONLY'); next.by = teams.get(old.team).memberName; touched.add(old.team); }
        }
        if (at < 0) d.items.push(next); else d.items[at] = next;
        temp.delete(raw.id);
        for (const k of ['before', 'after'] as const) accept(next.options[k], old?.options[k], next.id);
        if (next.protocol === 'local') accept(next.options.shell, old?.options.shell, next.id);
      }
      // A folder can never end up inside itself.
      for (const i of d.items) { const seen = new Set<string>(); for (let c: Item | undefined = i; c; c = d.items.find(x => x.id === c!.parentId)) { if (seen.has(c.id)) { i.parentId = null; break; } seen.add(c.id); } }
    });
  });
  handle('doc:deleteItems', (_p, ids) => {
    if (ids.some(i => i.startsWith('team:'))) throw new Error('TEAM_LEAVE');
    return edit((d, touched) => {
    const dead = new Set(ids), now = Date.now();
    for (let n = -1; n !== dead.size;) { n = dead.size; for (const i of d.items) if (i.parentId && dead.has(i.parentId)) dead.add(i.id); }
    for (const id of dead) { d.deleted[id] = now; const t = d.items.find(i => i.id === id)?.team; if (t) { if (!teams.canWrite(t)) throw new Error('TEAM_READONLY'); teams.forget(t, id); touched.add(t); } }
    d.items = d.items.filter(i => !dead.has(i.id));
    for (const t of d.tunnels.filter(x => dead.has(x.connectionId))) { tunnels.stop(t.id); d.deleted[t.id] = now; }
    d.tunnels = d.tunnels.filter(t => !dead.has(t.connectionId));
    assistant.dropItems(dead);
    });
  });
  handle('doc:saveCredential', (_p, { hasPassword: _h, hasKey: _k, ...c }) => {
    return edit((d, touched) => {
      const at = d.credentials.findIndex(x => x.id === c.id), old = d.credentials[at], team = old?.team ?? c.team;
      const next: Credential = { ...keep(c, old), privateKey: c.privateKey ?? old?.privateKey, passphrase: c.passphrase ?? old?.passphrase, updatedAt: Date.now(), team };
      if (team) { if (!teams.canWrite(team)) throw new Error('TEAM_READONLY'); next.by = teams.get(team).memberName; touched.add(team); }
      if (next.source) { next.password = undefined; next.privateKey = undefined; next.passphrase = undefined; }
      if (next.source === 'command') accept(next.ref, old?.source === 'command' ? old.ref : undefined, next.id);
      if (!team && next.source && next.source !== 'command' && (!old || entryKey(old) !== entryKey(next))) trusted.add(entryKey(next));
      if (at < 0) d.credentials.push(next); else d.credentials[at] = next;
    });
  });
  handle('secret:check', async (p, { hasPassword: _h, hasKey: _k, ...c }) => {
    if (c.source === 'command') accept(c.ref, need().credentials.find(x => x.id === c.id)?.ref, c.id);
    const r = await secrets.read(p, c);
    if (!r.password) throw new Error('That entry has no password');
    return { username: c.username || r.username || '' };
  });
  const put = <T extends { id: string; updatedAt: number }>(l: T[], v: T) => { const n = { ...v, updatedAt: Date.now() }, at = l.findIndex(x => x.id === v.id); if (at < 0) l.push(n); else l[at] = n; return commit(); };
  handle('doc:saveSnippet', (_p, s) => put(need().snippets, s));
  handle('doc:saveTunnel', (_p, t) => { tunnels.stop(t.id); return put(need().tunnels, t); });
  handle('doc:remove', (_p, kind, id) => {
    if (!['credentials', 'snippets', 'tunnels'].includes(kind)) throw new Error('Unknown kind');
    if (kind === 'tunnels') tunnels.stop(id);
    return edit((d, touched) => {
      const team = kind === 'credentials' ? d.credentials.find(x => x.id === id)?.team : undefined;
      if (team) { if (!teams.canWrite(team)) throw new Error('TEAM_READONLY'); teams.forget(team, id); touched.add(team); }
      (d[kind] as { id: string }[]) = (d[kind] as { id: string }[]).filter(x => x.id !== id);
      d.deleted[id] = Date.now();
    });
  });
  handle('doc:settings', (_p, s) => { const d = need(); d.settings = { ...d.settings, ...s }; d.settingsAt = Date.now(); return commit(); });
  handle('doc:forgetHost', (_p, k) => { delete need().knownHosts[k]; return commit(); });
  handle('doc:clearHistory', () => { need().history = []; return commit(); });
  handle('secret:reveal', (_p, kind, id) => {
    const x = kind === 'item' ? find(id) : need().credentials.find(c => c.id === id);
    if (x?.team && !teams.canWrite(x.team)) throw new Error('TEAM_SECRET');
    if (x) { log({ itemId: x.id, name: x.name, protocol: 'protocol' in x ? x.protocol : 'local', host: 'host' in x ? x.host : '', ok: true, action: 'reveal' }); later(); }
    return x?.password ?? '';
  });
  handle('log:list', () => need().history);
  handle('log:export', p => {
    const q = (v: unknown) => { let s = String(v ?? ''); if (/^[=+\-@\t]/.test(s)) s = `'${s}`; return /[",\r\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const rows = need().history.map(h => [new Date(h.at).toISOString(), h.action ?? 'connect', h.name, h.protocol, h.host, h.ok ? 'ok' : 'error', h.ms === undefined ? '' : Math.round(h.ms / 1000), h.detail].map(q).join(','));
    return saveAs(p, `activity-${new Date().toISOString().slice(0, 10)}.csv`, '\uFEFF' + ['time,action,name,protocol,host,result,seconds,detail', ...rows].join('\r\n') + '\r\n');
  });

  handle('term:open', async (p, sid, id, c, r) => { const i = id === 'local' ? localItem() : find(id); if (id === 'local') { await terms.open(p, sid, i, c, r); return; }
    let started = false;
    await tracked(p, sid, i, () => { started = true; return terms.open(p, sid, i, c, r); }).catch((e: unknown) => {
      // The terminal tells about its own failures; the ones of the command before connecting are told here.
      if (!started) emit(p, 'term:state', sid, e instanceof Cancelled ? 'closed' : 'error', errText(e));
      throw e;
    });
  });
  handle('term:break', (_p, sid) => terms.brk(sid));
  handle('serial:list', () => serialPorts());
  handle('rec:term', (_p, sid, on) => terms.record(sid, on));
  handle('rec:begin', (p, _sid, id) => {
    const i = find(id), r = recorder.begin(p, i);
    log({ itemId: i.id, name: i.name, protocol: i.protocol, host: i.host, ok: true, detail: path.basename(r.file), action: 'record' }); later();
    return r.id;
  });
  handle('rec:write', (p, id, d) => recorder.write(p, id, d));
  handle('rec:end', (p, id) => { recorder.end(p, id); });
  handle('rec:list', () => { need(); return recorder.list(); });
  handle('rec:read', (_p, f, at) => { need(); return recorder.read(f, at); });
  handle('rec:delete', (_p, f) => { need(); return recorder.delete(f); });
  handle('rec:folder', async () => { const d = path.join(path.dirname(ctx.logDir()), 'recordings'); await fs.mkdir(d, { recursive: true }); await shell.openPath(d); });
  handle('bulk:run', (p, run, ids, command) => {
    const l = ids.map(find).filter(i => i.kind === 'connection' && i.protocol === 'ssh');
    if (!l.length || !command.trim()) throw new Error('Choose at least one SSH connection');
    void bulk.run(p, run, l, command);
  });
  handle('bulk:stop', (_p, run) => bulk.stop(run));
  handle('term:write', (_p, sid, d) => terms.write(sid, d));
  handle('term:resize', (_p, sid, c, r) => terms.resize(sid, c, r));
  handle('term:ack', (_p, sid, n) => terms.ack(sid, n));
  handle('term:close', (_p, sid) => terms.close(sid));
  handle('term:log', (_p, sid, on) => terms.log(sid, on));

  handle('desk:open', async (p, sid, id) => {
    const i = find(id);
    await sessions.before(p, i).catch((e: unknown) => { if (!(e instanceof Cancelled)) track(i, false, errText(e)); throw e; });
    const c = await askCreds(ctx, p, i, resolveCreds(need(), i));
    if (!c) throw new Cancelled();
    return { url: gateway.ticket(p, sid, i, c), username: c.username, domain: c.domain, password: c.password, host: i.host, port: i.port };
  });
  handle('desk:print', async (p, sid, job, data, kind) => {
    const f = await printer.take(p, sid, job, data, kind);
    if (!f) return null;
    log({ itemId: sid, name: path.basename(f.name), protocol: 'rdp', host: '', ok: true, action: 'print' }); later();
    if (p instanceof BrowserPeer) { p.send('download', f.name, f.data); return f.name; }
    // Windows has nothing that opens PostScript, so the file is shown in its folder instead.
    if (kind === 'ps' && process.platform === 'win32') shell.showItemInFolder(f.path); else { const e = await shell.openPath(f.path); if (e) shell.showItemInFolder(f.path); }
    return f.path;
  });
  handle('desk:mic', async p => {
    if (p instanceof BrowserPeer) return true;
    if (process.platform === 'darwin' && !await systemPreferences.askForMediaAccess('microphone').catch(() => false)) return false;
    micFor.add(p);
    return true;
  });
  handle('screen:list', p => {
    const w = winOf(p), here = screen.getDisplayMatching(w.getBounds()).id;
    const l = displays();
    return l.map(d => ({ id: String(d.id), ...d.bounds, scale: d.scaleFactor, here: l === fake ? d === l[0] : d.id === here }));
  });
  handle('screen:full', (p, on) => { const w = winOf(p); if (fake) { if (on) w.setBounds(fake[0]!.bounds); return; } if (process.platform === 'darwin') w.setSimpleFullScreen(on); else w.setFullScreen(on); });
  handle('desk:result', (p, id, ok, detail, sid) => {
    const i = need().items.find(x => x.id === id) ?? temp.get(id);
    const why = detail?.startsWith('ws://') ? gateway.takeError(detail) : detail;
    if (detail?.startsWith('ws://') && !why) return; // the bridge saw nothing wrong; the engine reports next
    if (i && why !== 'CANCELLED') { const e = track(i, ok, why); if (ok && sid) sessions.begin(sid, p, i, e); }
    if (why && !ok) throw new Error(why);
  });
  handle('desk:native', async (_p, id) => {
    const i = find(id);
    const c = resolveCreds(need(), i);
    if (i.protocol === 'avd') {
      const ids = avdIds(i.options.url ?? '');
      if (process.platform !== 'win32') throw new Error('Direct links to the Windows App only work on Windows');
      if (!ids || !i.username) throw new Error('To open this in the Windows App, save the direct link of the desktop and your account');
      const q = new URLSearchParams({ workspaceId: ids.workspace, resourceid: ids.resource, username: i.username, version: '0' });
      await shell.openExternal(`ms-avd:connect?${q.toString()}`);
      return 'Windows App';
    }
    if (i.jumpId) throw new Error('The native client cannot use the SSH jump host. Create a tunnel and connect to it instead.');
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'rmp-'));
    const f = path.join(dir, 'connection.rdp');
    await fs.writeFile(f, toRdpFile(i, c.username, c.domain), { mode: 0o600 });
    setTimeout(() => void fs.rm(dir, { recursive: true, force: true }), 60000);
    if (process.platform === 'win32') { spawn('mstsc.exe', [f], { detached: true, stdio: 'ignore' }).unref(); return 'mstsc'; }
    if (process.platform === 'darwin') { const e = await shell.openPath(f); if (e) throw new Error('Install "Windows App" from the App Store to use the native client.'); return 'Windows App'; }
    for (const bin of ['xfreerdp3', 'xfreerdp']) {
      const ok = await new Promise<boolean>(res => { const k = spawn(bin, [f, '/dynamic-resolution', '+clipboard', ...(i.options.rdpSound === false ? [] : ['/sound']), ...(i.options.drives ?? []).filter(d => !d.path.includes(',')).map((d, n) => `/drive:${driveName(d.path)}${n ? n + 1 : ''},${d.path}`)], { detached: true, stdio: 'ignore' }); k.once('error', () => res(false)); k.once('spawn', () => { k.unref(); res(true); }); });
      if (ok) return bin;
    }
    throw new Error('Install FreeRDP (xfreerdp) to use the native client.');
  });

  handle('fs:open', async (p, sid, id) => { const i = find(id); const as = i.protocol === 'ssh' ? { ...i, protocol: 'sftp' as const } : i; return tracked(p, sid, as, () => files.open(p, sid, as)); });
  handle('fs:close', (_p, sid) => files.close(sid));
  handle('fs:list', (_p, sid, side, q) => files.list(sid, side, q));
  handle('fs:mkdir', (_p, sid, side, q) => files.mkdir(sid, side, q));
  handle('fs:rename', (_p, sid, side, a, b) => files.rename(sid, side, a, b));
  handle('fs:delete', (_p, sid, side, q, dir) => files.delete(sid, side, q, dir));
  handle('fs:chmod', (_p, sid, q, m) => files.chmod(sid, q, m));
  handle('fs:read', (_p, sid, side, q) => files.read(sid, side, q));
  handle('fs:write', (_p, sid, side, q, t) => files.write(sid, side, q, t));
  handle('fs:transfer', (_p, sid, dir, src, dest) => files.transfer(sid, dir, src, dest));
  handle('fs:cancel', (_p, id) => files.cancel(id));
  handle('fs:ping', (_p, sid) => files.ping(sid));

  handle('drive:open', (p, sid, folders) => { need(); return drives.open(p, sid, folders); });
  handle('drive:stop', (_p, sid, id) => drives.unshare(sid, id));
  handle('drive:op', (p, sid, q) => drives.op(p, sid, q));
  handle('drive:close', (_p, sid) => { drives.end(sid); pickup.forget(sid); });
  handle('save:begin', async (p, where) => {
    if (where === 'clipboard') return pickup.begin(p, null);
    // A browser saves without asking, like any download.
    const dir = p instanceof BrowserPeer ? app.getPath('downloads') : await pickFolder(p);
    return dir ? pickup.begin(p, dir) : null;
  });
  handle('save:write', (p, id, name, data) => pickup.write(p, id, name, data));
  handle('save:end', (p, id, ok) => pickup.end(p, id, ok));

  handle('tunnel:start', (p, id) => { const t = need().tunnels.find(x => x.id === id); if (!t) throw new Error('The tunnel no longer exists'); return tunnels.start(p, t); });
  handle('tunnel:stop', (_p, id) => tunnels.stop(id));
  handle('tunnel:states', () => tunnels.states());

  handle('net:probe', async (_p, ids) => {
    const out: Record<string, number> = {};
    const list = [...ids];
    // -1 is down and -2 cannot be known from here because it sits behind a jump host.
    await Promise.all(Array.from({ length: 24 }, async () => {
      for (let id = list.pop(); id; id = list.pop()) {
        const i = need().items.find(x => x.id === id);
        if (!i || !i.host || i.protocol === 'local' || i.protocol === 'serial') continue;
        if (i.jumpId || i.options.gatewayHost) { out[id] = -2; continue; }
        const t = performance.now();
        out[id] = await tcpConnect(i.host, i.port, 3000).then(s => { s.destroy(); return Math.max(1, Math.round(performance.now() - t)); }, () => -1);
      }
    }));
    return out;
  });
  handle('net:wake', async (_p, id) => {
    const i = find(id);
    const hex = (i.mac ?? '').replace(/[^0-9a-f]/gi, '');
    if (hex.length !== 12) throw new Error('This connection has no valid MAC address');
    const pkt = Buffer.concat([Buffer.alloc(6, 255), ...Array.from({ length: 16 }, () => Buffer.from(hex, 'hex'))]);
    const targets = new Set(['255.255.255.255']);
    for (const l of Object.values(os.networkInterfaces())) for (const a of l ?? []) if (a.family === 'IPv4' && !a.internal) targets.add(a.address.split('.').map((o, k) => Number(o) | (~Number(a.netmask.split('.')[k]) & 255)).join('.'));
    const s = dgram.createSocket('udp4');
    try {
      await new Promise<void>((ok, no) => { s.once('error', no); s.bind(0, ok); });
      s.setBroadcast(true);
      const r = await Promise.allSettled([...targets].map(t => new Promise<void>((ok, no) => s.send(pkt, 9, t, e => e ? no(e) : ok()))));
      if (r.every(x => x.status === 'rejected')) throw new Error('The wake packet could not be sent on any network');
    } finally { s.close(); }
  });

  let pending: { name: string; text: string } | null = null;
  handle('io:import', async (p, pw, file) => {
    const read = (name: string, b: Buffer) => { pending = { name, text: b[0] === 0xff && b[1] === 0xfe ? b.toString('utf16le').replace(/^\uFEFF/, '') : b.toString('utf8') }; };
    if (file) read(path.basename(file.name), Buffer.from(file.data));
    else if (!pw || !pending) {
      const r = await dialog.showOpenDialog(winOf(p), { properties: ['openFile'], filters: [{ name: 'Connections', extensions: ['xml', 'rdg', 'rdp', 'csv', 'reg', 'mxtsessions', 'json', 'config', 'conf', 'txt'] }, { name: '*', extensions: ['*'] }] });
      if (!r.filePaths[0]) return null;
      read(path.basename(r.filePaths[0]), await fs.readFile(r.filePaths[0]));
    }
    const { name, text } = pending!;
    if (/"format"\s*:\s*"rdp-manager-pro-backup"/.test(text.slice(0, 200))) {
      if (!pw) return { items: [], warnings: [], needsPassword: true };
      const b = await importBackup(text, pw), d = need(), now = Date.now();
      const add = <T extends { id: string; updatedAt: number }>(cur: T[], inc: T[]) => { for (const x of inc) if (!cur.some(y => y.id === x.id)) { cur.push({ ...x, updatedAt: now }); delete d.deleted[x.id]; } };
      const before = d.items.length;
      // Connections of a shared list come back as personal ones, unless the list is already here.
      const own = <T extends { id: string; team?: string }>(l: T[]) => l.filter(x => !x.team || !d.teams.some(t => t.id === x.team)).map(x => ({ ...x, team: undefined })), renames = new Map((b.teams ?? []).map(t => [rootOf(t.id), uid()]));
      b.items = own(b.items).map(i => ({ ...i, id: renames.get(i.id) ?? i.id, parentId: i.parentId ? renames.get(i.parentId) ?? i.parentId : null })); b.credentials = own(b.credentials);
      add(d.items, b.items); add(d.credentials, b.credentials); add(d.snippets, b.snippets); add(d.tunnels, b.tunnels); add(d.projects, b.projects); add(d.chats, b.chats);
      for (const [k, v] of Object.entries(b.ai?.keys ?? {})) if (v && !d.ai.keys[k as AiProvider]) d.ai.keys[k as AiProvider] = v;
      d.knownHosts = { ...b.knownHosts, ...d.knownHosts };
      pending = null;
      await commit();
      return { items: redact(d).items.slice(before), warnings: [] };
    }
    const r = detect(name, text, pw);
    if (r.needsPassword) return r;
    pending = null;
    return store(r);
  });
  const store = async (r: { items: Item[]; warnings: string[] }) => {
    const now = Date.now();
    need().items.push(...r.items.map(i => ({ ...i, updatedAt: now })));
    await commit();
    return { warnings: r.warnings, items: redact({ ...need(), items: r.items }).items };
  };
  handle('io:sshConfig', async () => {
    const f = path.join(os.homedir(), '.ssh', 'config');
    const t = await fs.readFile(f, 'utf8').catch(() => { throw new Error(`There is no ${f}`); });
    return store(fromSshConfig(t));
  });
  handle('io:export', async (p, kind, pw) => {
    const body = kind === 'csv' ? '\uFEFF' + toCsv(need().items) : await exportBackup(mayLeave(need()), pw ?? '');
    log({ itemId: 'export', name: kind === 'csv' ? 'CSV' : 'Backup', protocol: 'local', host: '', ok: true, action: 'export' }); later();
    const day = new Date().toISOString().slice(0, 10);
    return saveAs(p, kind === 'csv' ? `connections-${day}.csv` : `speakfriend-remote-backup-${day}.json`, body);
  });

  handle('prompt:answer', (_p, id, r) => { prompts.get(id)?.done(r); prompts.delete(id); });
  handle('app:openWindow', (_p, id) => { find(id); void createWindow(id); });
  handle('app:pickFolder', p => pickFolder(p));
  handle('app:pickFile', async (p, kind) => {
    const o = { properties: ['openFile' as const], filters: [kind === 'kdbx' ? { name: 'KeePass', extensions: ['kdbx'] } : { name: 'SpeakFriend Remote', extensions: ['sfteam'] }] };
    if (p instanceof BrowserPeer) app.focus({ steal: true });
    return (p instanceof BrowserPeer ? await dialog.showOpenDialog(o) : await dialog.showOpenDialog(winOf(p), o)).filePaths[0] ?? null;
  });

  handle('team:create', async (p, name, me) => {
    need();
    if (!name.trim() || !me.trim()) throw new Error('Write a name for the list and your own name');
    const o = { defaultPath: teams.defaultFile(name.trim()), filters: [{ name: 'SpeakFriend Remote', extensions: ['sfteam'] }] };
    if (p instanceof BrowserPeer) app.focus({ steal: true });
    const r = p instanceof BrowserPeer ? await dialog.showSaveDialog(o) : await dialog.showSaveDialog(winOf(p), o);
    if (!r.filePath) return null;
    const t = await teams.create(r.filePath, name.trim(), me.trim());
    note(t.name, 'create');
    return { doc: await commit(), id: t.id };
  });
  handle('team:join', async (_p, file, code) => { need(); const t = await teams.join(file, code); note(t.name, 'join'); return { doc: await commit(), id: t.id }; });
  handle('team:members', (_p, id) => teams.members(id));
  handle('team:invite', async (_p, id, name, role) => { const code = await teams.invite(id, name, role); note(teams.get(id).name, `+ ${name} (${role})`); await commit(); return code; });
  handle('team:role', async (_p, id, m, role) => { const l = await teams.setRole(id, m, role); note(teams.get(id).name, `${l.find(x => x.id === m)?.name} = ${role}`); await commit(); return l; });
  handle('team:remove', async (_p, id, m) => { const who = teams.members(id).find(x => x.id === m)?.name, l = await teams.remove(id, m); note(teams.get(id).name, `- ${who}`); await commit(); return l; });
  handle('team:sync', async (_p, id) => { await teams.sync(id); return commit(); });
  handle('team:leave', (_p, id) => { note(teams.get(id).name, 'leave'); teams.leave(id); return commit(); });
  handle('team:mine', (_p, item, cred) => { const d = need(); if (cred) d.mine[item] = cred; else d.mine[item] = ''; return commit(); });
  handle('app:awake', (p, on) => { if (on) awake.add(p); else awake.delete(p); stayAwake(); });
  handle('app:external', async (_p, u) => { if (/^https?:\/\//i.test(u)) await shell.openExternal(u); });
  handle('app:version', () => app.getVersion());
  handle('app:saveFile', (p, name, data) => saveAs(p, path.basename(name), data));
  handle('app:handoff', p => { const k = p instanceof BrowserPeer ? 'web' : 'app', h = handoff[k]; handoff[k] = undefined; return h ?? null; });
  handle('update:state', () => updates.state);
  handle('update:check', () => updates.check());
  handle('update:install', () => updates.install());
  handle('web:state', () => web.state());
  handle('web:open', async (p, h) => {
    await web.start();
    handoff.web = h;
    await shell.openExternal(web.invite());
    if (!(p instanceof BrowserPeer)) winOf(p).minimize();
  });
  handle('web:leave', async (_p, h) => { handoff.app = h; if (!await showWindow()) for (const w of windows) emit(w.webContents, 'handoff'); });
  handle('web:background', async (_p, on) => { if (on) await web.start(); web.setBackground(on); await startWithSystem(on); return web.state(); });
  handle('web:off', async () => { await startWithSystem(false); if (!windows.size) await showWindow(); web.stop(); return web.state(); });
  handle('web:revoke', (_p, id) => { web.revoke(id); return web.state(); });
  handle('fs:stage', async (p, at, name, data) => {
    if (!(p instanceof BrowserPeer)) throw new Error('Forbidden');
    const mine = staged.get(p) ?? new Set<string>(); staged.set(p, mine);
    const f = at ?? path.join(await fs.mkdtemp(path.join(os.tmpdir(), 'rmp-up-')), path.basename(name) || 'file');
    if (at && !mine.has(at)) throw new Error('Forbidden');
    mine.add(f);
    await fs.appendFile(f, data, { mode: 0o600 });
    return f;
  });
  handle('ai:save', (_p, c) => {
    const a = need().ai;
    if (c.localUrl !== undefined) {
      const url = checkUrl(c.localUrl);
      // The key of one server is not for another.
      if (new URL(url).origin !== new URL(a.localUrl).origin && c.keys?.local === undefined) delete a.keys.local;
      a.localUrl = url;
    }
    for (const [k, v] of Object.entries(c.keys ?? {})) { const key = v.trim(); if (/[^\x21-\x7e]/.test(key)) throw new Error('AI_KEY: '); if (key) a.keys[k as AiProvider] = key; else delete a.keys[k as AiProvider]; }
    a.models = { ...a.models, ...c.models };
    if (c.provider) a.provider = c.provider;
    if (c.terminal !== undefined) a.terminal = c.terminal;
    if (c.cap !== undefined && c.cap >= 0) a.cap = c.cap;
    a.at = Date.now();
    return commit();
  });
  handle('ai:models', (_p, k) => assistant.models(k));
  handle('ai:place', (_p, id) => assistant.place(id));
  handle('ai:chats', () => assistant.chats());
  handle('ai:chat', (_p, id) => assistant.chat(id));
  handle('ai:rename', async (_p, id, title) => { const c = assistant.chat(id); if (title.trim()) { c.title = title.trim().slice(0, 120); c.updatedAt = Date.now(); await commit(); } });
  handle('ai:forget', async (_p, ids) => { assistant.forget(ids); await commit(); });
  handle('ai:saveProject', (_p, x) => { assistant.saveProject(x); return commit(); });
  handle('ai:deleteProject', (_p, id) => { assistant.deleteProject(id); return commit(); });
  handle('ai:source', (_p, id, s) => need().projects.find(x => x.id === id)?.sources.find(x => x.id === s)?.text ?? '');
  handle('ai:mask', (_p, t) => assistant.mask(t));
  handle('ai:preview', (_p, q) => assistant.preview(q));
  handle('ai:copy', async (_p, q) => {
    const r = assistant.copy(q);
    await putClip(q.image ? { 'image/png': q.image } : { 'text/plain': r.text });
    return { count: r.count };
  });
  handle('ai:ask', (p, run, q) => assistant.ask(p, run, q));
  handle('ai:stop', (_p, run) => assistant.stop(run));
  handle('pilot:start', async (p, run, q) => {
    const a = need().ai;
    a.drive = { model: q.model, mode: q.mode, steps: q.steps, minutes: q.minutes, usd: q.usd }; a.at = Date.now();
    await pilot.start(p, run, q);
  });
  handle('pilot:cost', (_p, model, steps) => costOf(model, steps) ?? null);
  handle('pilot:stop', (p, run) => pilot.stop(p, run));
  handle('pilot:drop', (p, run) => pilot.drop(p, run));
  handle('pilot:pause', (p, run, on) => pilot.pause(p, run, on));
  handle('pilot:say', (p, run, ok, t) => pilot.say(p, run, ok, t));
  handle('pilot:did', (p, run, seq, d) => pilot.did(p, run, seq, d));
  handle('ai:link', async (_p, on) => { need(); if (on !== undefined) await link.set(on); return { on: link.on, program: link.program }; });
  handle('ai:bundle', async p => {
    const f = await saveAs(p, 'speakfriend-remote.mcpb', await fs.readFile(path.join(import.meta.dirname, '../link/speakfriend-remote.mcpb')));
    if (f && !(p instanceof BrowserPeer)) shell.showItemInFolder(f);
    return f;
  });
  handle('ai:tabs', (p, l) => link.setTabs(p, l));
  handle('clip:read', () => clipboard.readText());
  handle('clip:write', (_p, t) => clipboard.writeText(t));
  handle('clip:get', async (_p, last) => { const c = await readClip(); return c.stamp === last ? null : c; });
  handle('clip:put', async (_p, c) => {
    const v = { ...(c.text ? { 'text/plain': c.text } : {}), ...(c.html ? { 'text/html': c.html } : {}), ...(c.image?.length ? { 'image/png': c.image } : {}) };
    if (Object.keys(v).length) await putClip(v);
    return (await readClip()).stamp;
  });
  handle('clip:files', async (p, sid) => {
    const item = (await clipboard.read()).find(i => i.types.includes(URIS));
    return item ? pickup.offer(p, sid, await (await item.getType(URIS)).text()) : [];
  });
  handle('clip:chunk', (p, sid, i, at, size) => pickup.chunk(p, sid, i, at, size));
  // Registers a connection that is not saved, so it can be opened like any other.
  const quick = (text: unknown) => {
    const i = vault.doc ? parseQuick(String(text)) : null;
    if (i) temp.set(i.id, i);
    return i ? newItem(i) : null;
  };
  handlers.set('quick', (_p, text) => quick(text));
  ipcMain.handle('quick', (e, text: string) => e.senderFrame !== e.sender.mainFrame || !e.senderFrame?.url.startsWith('app://main/') ? null : quick(text));
}

const CSP = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' ws://127.0.0.1:*; media-src 'self' blob:; frame-src 'none'; base-uri 'none'; form-action 'none'";

/** Ends everything a window or browser tab had open. */
function leave(p: Peer): void {
  link.closeFor(p); pilot.closeFor(p); assistant.closeFor(p); bulk.closeFor(p); recorder.closeFor(p); printer.closeFor(p); micFor.delete(p);
  terms.closeFor(p); files.closeFor(p); drives.closeFor(p); pickup.closeFor(p);
  awake.delete(p); stayAwake();
  for (const [k, x] of prompts) if (x.to === p) { x.done(null); prompts.delete(k); }
}
/** Files dropped on a browser, kept only while its tab is open. */
const staged = new WeakMap<Peer, Set<string>>();
const handoff: { app?: Handoff; web?: Handoff } = {};
const web = new Web({
  file: path.join(app.getPath('userData'), 'browser.json'), root: path.join(import.meta.dirname, '../renderer'), csp: CSP, platform: process.platform, version: app.getVersion(),
  call: async (p, ch, args) => { const f = handlers.get(ch); if (!f) throw new Error('Unknown call'); return f(p, ...args as never[]); },
  approve: async (name, code) => {
    const es = (vault.doc?.settings.lang ?? app.getLocale()).startsWith('es');
    app.focus({ steal: true });
    const r = await dialog.showMessageBox({
      type: 'question', title: 'SpeakFriend Remote', message: es ? `¿Dejar entrar a ${name}?` : `Let ${name} in?`,
      detail: es ? `Podrá usar todas tus conexiones desde este equipo. Permítelo solo si lo acabas de pedir y el navegador muestra el número ${code}.` : `It will be able to use all your connections from this computer. Allow it only if you just asked for it and the browser shows the number ${code}.`,
      buttons: es ? ['No permitir', 'Permitir'] : ['Do not allow', 'Allow'], defaultId: 0, cancelId: 0, noLink: true,
    });
    return r.response === 1;
  },
  gone: p => { leave(p); for (const f of staged.get(p) ?? []) void fs.rm(path.dirname(f), { recursive: true, force: true }); },
  changed: () => { for (const p of peers()) emit(p, 'web', web.state()); tray(); },
});

const updates = new Updates({
  version: app.getVersion(), exe: process.execPath, packaged: app.isPackaged,
  fetch: u => enet.fetch(u, { headers: { 'User-Agent': 'speakfriend-remote' }, cache: 'no-store', credentials: 'omit' }),
  wanted: () => vault.doc?.settings.checkUpdates ?? false,
  changed: s => { for (const p of peers()) emit(p, 'update', s); },
  restart: exe => {
    // Comes back the way it was: with a window, or only serving the browser.
    if (exe) app.relaunch({ execPath: exe, args: windows.size ? [] : ['--background'] });
    app.quit();
  },
});

let icon: Tray | undefined;
function tray(): void {
  if (!web.on) { icon?.destroy(); icon = undefined; return; }
  if (icon) return;
  try { icon = new Tray(nativeImage.createFromPath(path.join(import.meta.dirname, '../renderer/icon.png')).resize({ width: process.platform === 'darwin' ? 18 : 24 })); } catch { return; }
  const es = app.getLocale().startsWith('es');
  icon.setToolTip('SpeakFriend Remote');
  icon.setContextMenu(Menu.buildFromTemplate([
    { label: es ? 'Abrir en el navegador' : 'Open in the browser', click: () => void shell.openExternal(web.invite()) },
    { label: es ? 'Abrir la ventana' : 'Open the window', click: () => void showWindow() },
    { type: 'separator' }, { label: es ? 'Salir' : 'Quit', click: () => app.quit() },
  ]));
  icon.on('click', () => { if (process.platform !== 'darwin') void showWindow(); });
}
/** Brings the window back. True if it had to be created. */
async function showWindow(): Promise<boolean> {
  const w = [...windows][0];
  if (!w) { await createWindow(); return true; }
  if (w.isMinimized()) w.restore();
  w.show(); w.focus();
  return false;
}
async function startWithSystem(on: boolean): Promise<void> {
  if (!app.isPackaged) return;
  if (process.platform !== 'linux') { app.setLoginItemSettings({ openAtLogin: on, args: ['--background'] }); return; }
  const dir = path.join(app.getPath('appData'), 'autostart'), f = path.join(dir, 'rdp-manager-pro.desktop');
  if (!on) { await fs.rm(f, { force: true }); return; }
  await fs.mkdir(dir, { recursive: true });
  const exe = (process.env.APPIMAGE ?? process.execPath).replace(/(["`$\\])/g, '\\$1');
  await fs.writeFile(f, `[Desktop Entry]\nType=Application\nName=SpeakFriend Remote\nExec="${exe}" --background\nX-GNOME-Autostart-enabled=true\n`);
}

async function createWindow(solo?: string): Promise<BrowserWindow> {
  const mac = process.platform === 'darwin';
  const w = new BrowserWindow({
    width: 1360, height: 860, minWidth: 820, minHeight: 520, show: false, backgroundColor: '#14161a',
    icon: path.join(import.meta.dirname, '../renderer/icon.png'),
    titleBarStyle: mac ? 'hiddenInset' : 'hidden', trafficLightPosition: { x: 13, y: 13 },
    ...(mac ? {} : { titleBarOverlay: { color: '#14161a', symbolColor: '#aab1bd', height: 40 } }),
    webPreferences: { preload: path.join(import.meta.dirname, '../preload/preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, webviewTag: true, spellcheck: false, backgroundThrottling: false },
  });
  windows.add(w);
  const wc = w.webContents;
  const gone = () => leave(wc);
  w.once('ready-to-show', () => w.show());
  wc.on('destroyed', gone); wc.on('render-process-gone', gone);
  w.on('closed', () => windows.delete(w));
  wc.setWindowOpenHandler(({ url, frameName }) => {
    // One bare window for each extra monitor of a remote desktop. The page that opens it draws inside.
    const m = url === 'about:blank' ? /^monitor:(.+)$/.exec(frameName) : null, d = m && displays().find(x => String(x.id) === m[1]);
    if (d) return { action: 'allow', overrideBrowserWindowOptions: { ...d.bounds, parent: w, frame: false, backgroundColor: '#000000', skipTaskbar: true, fullscreen: !fake && process.platform !== 'darwin', simpleFullscreen: !fake && process.platform === 'darwin', enableLargerThanScreen: true, webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, preload: undefined } } };
    if (/^https?:/i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  wc.on('will-navigate', e => e.preventDefault());
  wc.on('will-attach-webview', (e, prefs, params) => {
    delete prefs.preload;
    prefs.nodeIntegration = false; prefs.contextIsolation = true; prefs.sandbox = true;
    const avd = /^persist:avd-(main|[0-9a-f]{16})$/.test(params.partition ?? '');
    if (!/^https?:\/\//i.test(params.src ?? '') || (!avd && params.partition !== 'persist:web')) { e.preventDefault(); return; }
    if (avd) microsoft(session.fromPartition(params.partition!), w);
  });
  await w.loadURL(`app://main/index.html${solo ? `#${encodeURIComponent(solo)}` : ''}`);
  return w;
}

const MS = /(^|\.)(cloud\.microsoft|microsoft\.com|microsoftonline\.com|microsoftonline\.us|chinacloudapi\.cn|azure\.us|azure\.cn|live\.com)$/i;
const fromMs = (url: string): boolean => { try { const u = new URL(url); return u.protocol === 'https:' && MS.test(u.hostname); } catch { return false; } };
const msSessions = new Map<Session, { media?: boolean }>();
/** The web client of Azure Virtual Desktop needs the clipboard, the full keyboard and, if the person agrees, the microphone and camera. */
function microsoft(s: Session, w: BrowserWindow): void {
  if (msSessions.has(s)) return;
  const mine: { media?: boolean } = {};
  msSessions.set(s, mine);
  // Microsoft checks for a supported browser by name. The engine is the same Chromium.
  s.setUserAgent(s.getUserAgent().replace(/ (?!Mozilla|AppleWebKit|Chrome|Safari)[\w.-]+\/[\w.-]+(?= |$)/g, ''));
  const free = new Set(['clipboard-read', 'clipboard-sanitized-write', 'fullscreen', 'pointerLock', 'keyboardLock', 'storage-access', 'top-level-storage-access']);
  s.setPermissionCheckHandler((_wc, perm, origin) => fromMs(origin) && (free.has(perm) || (perm === 'media' && !!mine.media)));
  s.setPermissionRequestHandler((_wc, perm, cb, d) => {
    if (!fromMs(d.requestingUrl)) return cb(false);
    if (perm !== 'media') return cb(free.has(perm));
    if (mine.media !== undefined) return cb(mine.media);
    const es = (vault.doc?.settings.lang ?? app.getLocale()).startsWith('es');
    void dialog.showMessageBox(w, { type: 'question', message: es ? '¿Dejar que el escritorio de Azure use el micrófono o la cámara?' : 'Let the Azure desktop use the microphone or camera?', detail: es ? 'Vale hasta que cierres la aplicación.' : 'This lasts until you close the app.', buttons: es ? ['No permitir', 'Permitir'] : ['Do not allow', 'Allow'], defaultId: 0, cancelId: 0, noLink: true }).then(async r => {
      mine.media = r.response === 1;
      if (mine.media && process.platform === 'darwin') for (const k of ['microphone', 'camera'] as const) await systemPreferences.askForMediaAccess(k).catch(() => false);
      cb(mine.media);
    });
  });
}
app.on('web-contents-created', (_e, wc) => {
  if (msSessions.has(wc.session)) {
    wc.setWindowOpenHandler(({ url }) => {
      // Signing in uses a small window that talks to the page that opened it. A desktop opens in the same tab.
      if (url === 'about:blank' || /^https:\/\/login\./i.test(url) && fromMs(url)) return { action: 'allow', overrideBrowserWindowOptions: { width: 520, height: 700, autoHideMenuBar: true, webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true } } };
      if (fromMs(url)) void wc.loadURL(url); else if (/^https?:/i.test(url)) void shell.openExternal(url);
      return { action: 'deny' };
    });
    return;
  }
  if (wc.getType() !== 'webview') return;
  wc.setWindowOpenHandler(({ url }) => { if (/^https?:/i.test(url)) void wc.loadURL(url); return { action: 'deny' }; });
});
app.on('second-instance', (_e, argv) => { if (!argv.includes('--background')) void showWindow(); });
// With browser access on, the app keeps serving it from the tray.
app.on('window-all-closed', () => { if (!web.on) app.quit(); });
app.on('activate', () => { if (!windows.size) void createWindow(); });
let quitting = false;
app.on('before-quit', e => {
  if (quitting) return;
  e.preventDefault(); quitting = true;
  // Pending writes finish before leaving.
  web.stop(false);
  void lock().catch(() => {}).then(() => pickup.clean()).then(() => printer.clean()).finally(() => app.quit());
});

void app.whenReady().then(async () => {
  app.setName('SpeakFriend Remote');
  const root = path.join(import.meta.dirname, '../renderer');
  protocol.handle('app', async req => {
    const u = new URL(req.url);
    const f = path.normalize(path.join(root, decodeURIComponent(u.pathname)));
    if (u.host !== 'main' || !f.startsWith(root + path.sep)) return new Response('Not found', { status: 404 });
    const r = await enet.fetch(pathToFileURL(f).toString()).catch(() => null);
    if (!r?.ok) return new Response('Not found', { status: 404 });
    const h = new Headers(r.headers);
    if (f.endsWith('.html')) h.set('Content-Security-Policy', CSP);
    if (f.endsWith('.wasm')) h.set('Content-Type', 'application/wasm');
    return new Response(r.body, { headers: h });
  });
  for (const s of [session.defaultSession, session.fromPartition('persist:web')]) {
    const app = s === session.defaultSession;
    // The microphone only for a window with a remote desktop that has it turned on, and never the camera.
    s.setPermissionRequestHandler((w, perm, cb, d) => cb(app && (perm === 'fullscreen' || (perm === 'media' && micFor.has(w) && (d as { mediaTypes?: string[] }).mediaTypes?.join() === 'audio'))));
    s.setPermissionCheckHandler((w, perm, _o, d) => app && perm === 'media' && d.mediaType === 'audio' && !!w && micFor.has(w));
  }
  // macOS needs an Edit menu for copy and paste; elsewhere a menu would steal Alt and Ctrl keys from sessions.
  Menu.setApplicationMenu(process.platform === 'darwin' ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]) : null);
  wire();
  await gateway.listen();
  if (web.wanted) await web.start().catch(() => {});
  // The program can be at another path after an update, so the entry that starts it with the system is written again.
  if (web.state().background) await startWithSystem(true).catch(() => {});
  const hidden = process.argv.includes('--background') || (process.platform === 'darwin' && app.getLoginItemSettings().wasOpenedAtLogin);
  if (!hidden || !web.on) await createWindow();
});
