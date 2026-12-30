import { createHash, createPrivateKey, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, randomBytes, sign, verify } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { newItem, uid, type ConnOptions, type Credential, type Doc, type Item, type Team, type TeamMember, type TeamRole } from '../shared/types.ts';
import { deriveKey, seal, unseal } from './vault.ts';

// A shared list is one file that travels through a network or cloud folder. Everything in it is encrypted with a list
// key that is sealed to each member. The owner signs who the members are and what each may do, and whoever changes the
// connections signs them: a change signed by a viewer, or by nobody, is ignored by everyone else.

interface Person extends TeamMember { sign: string; open: string }
interface Roster { rev: number; id: string; owner: string; members: Person[]; keys: Record<string, { from: string; data: string }> }
/** The signed list of members, as text so that the signature always covers the same bytes. */
interface Head { roster: string; sig: string; boxes: Record<string, { salt: string; data: string }> }
interface Body { items: Item[]; credentials: Credential[]; deleted: Record<string, number> }
interface TeamFile extends Head { format: 'speakfriend-team'; version: 1; body: string; by: string; bodySig: string }
/** What the vault keeps besides what the UI sees. */
export interface TeamKept extends Team { head?: Head; gone?: Record<string, number> }

const KDF = { N: 32768, r: 8, p: 1 }, MAX = 64 << 20;
export const rootOf = (team: string): string => `team:${team}`;
/** Options that reach into this computer. Another member never decides them. */
const LOCAL: (keyof ConnOptions)[] = ['drives', 'localPath', 'rdpMic', 'rdpPrinter', 'agentForward', 'autoRecord', 'autoLog', 'ai', 'aiDrive'];

const b64 = (b: Buffer) => b.toString('base64'), raw = (s: string) => Buffer.from(s, 'base64');
const pub = (s: string) => createPublicKey({ key: raw(s), format: 'der', type: 'spki' }), priv = (s: string) => createPrivateKey({ key: raw(s), format: 'der', type: 'pkcs8' });
const pair = (kind: 'ed25519' | 'x25519') => {
  const k = kind === 'ed25519' ? generateKeyPairSync('ed25519') : generateKeyPairSync('x25519');
  return { pub: b64(k.publicKey.export({ format: 'der', type: 'spki' })), priv: b64(k.privateKey.export({ format: 'der', type: 'pkcs8' })) };
};
const mix = (mine: string, theirs: string) => Buffer.from(hkdfSync('sha256', diffieHellman({ privateKey: priv(mine), publicKey: pub(theirs) }), Buffer.alloc(0), 'speakfriend-team-key', 32));
const sealTo = (to: string, key: Buffer) => { const e = pair('x25519'); return { from: e.pub, data: seal(mix(e.priv, to), key) }; };
const stamp = (id: string, rev: number, by: string, body: string) => Buffer.from(`team-body/${id}/${rev}/${by}/${createHash('sha256').update(body).digest('hex')}`);

/** 100 random bits in groups that are easy to dictate. */
export function newCode(): string {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return [...randomBytes(20)].map(b => abc[b & 31]).join('').replace(/(.{5})(?=.)/g, '$1-');
}
const tidy = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, '');

const readHead = (h: Head, owner?: string): Roster => {
  const r = JSON.parse(h.roster) as Roster;
  if (owner !== undefined && r.owner !== owner) throw new Error('TEAM_FORGED');
  if (!verify(null, Buffer.from(h.roster), pub(r.owner), raw(h.sig))) throw new Error('TEAM_FORGED');
  return r;
};

async function load(file: string): Promise<TeamFile> {
  if ((await fs.stat(file)).size > MAX) throw new Error('Not a shared list');
  let f: TeamFile;
  try { f = JSON.parse(await fs.readFile(file, 'utf8')) as TeamFile; } catch (e) { if ((e as NodeJS.ErrnoException).code) throw e; throw new Error('Not a shared list', { cause: e }); }
  if (f.format !== 'speakfriend-team' || f.version !== 1) throw new Error('Not a shared list');
  return f;
}
async function store(file: string, f: TeamFile): Promise<void> {
  const tmp = `${file}.${process.pid}.${randomBytes(3).toString('hex')}.tmp`;
  try { await fs.writeFile(tmp, JSON.stringify(f)); await fs.rename(tmp, file); }
  catch (e) { await fs.rm(tmp, { force: true }).catch(() => {}); throw e; }
}

const shared = (i: Item) => { const { updatedAt: _u, by: _b, order: _o, ...x } = outItem(i); return JSON.stringify(Object.entries({ ...x, options: Object.entries(x.options).filter(([, v]) => v !== undefined).sort(([a], [b]) => a < b ? -1 : 1) }).filter(([, v]) => v !== undefined).sort(([a], [b]) => a < b ? -1 : 1)); };
/** True when two copies of a shared item differ only in what each person keeps for themselves. */
export const sameShared = (a: Item, b: Item): boolean => shared(a) === shared(b);

/** What leaves this computer: no personal marks and nothing that points to personal data. */
const outItem = (i: Item): Item => {
  const { lastUsed: _l, hasPassword: _h, team: _t, ...x } = i, options = { ...i.options };
  for (const k of LOCAL) delete options[k];
  return { ...x, favorite: false, options };
};
const outCred = ({ team: _t, hasKey: _k, hasPassword: _h, ...c }: Credential): Credential => c;
const inItem = (i: Item, team: string, was: Item | undefined): Item => {
  const options = { ...i.options };
  for (const k of LOCAL) { delete options[k]; if (was?.options[k] !== undefined) (options as Record<string, unknown>)[k] = was.options[k]; }
  return { ...i, team, options, favorite: was?.favorite ?? false, lastUsed: was?.lastUsed, ...(i.id === rootOf(team) ? { parentId: null, order: was?.order ?? i.order } : {}) };
};
const sorted = (b: Body) => JSON.stringify([[...b.items].sort((x, y) => x.id < y.id ? -1 : 1).map(i => [i.id, i.updatedAt]), [...b.credentials].sort((x, y) => x.id < y.id ? -1 : 1).map(c => [c.id, c.updatedAt]), Object.entries(b.deleted).sort()]);

const local = (d: Doc, t: TeamKept): Body => ({ items: d.items.filter(i => i.team === t.id).map(outItem), credentials: d.credentials.filter(c => c.team === t.id).map(outCred), deleted: t.gone ?? {} });
function merge(a: Body, b: Body): Body {
  const deleted = { ...a.deleted };
  for (const [k, v] of Object.entries(b.deleted)) deleted[k] = Math.max(v, deleted[k] ?? 0);
  const pick = <T extends { id: string; updatedAt: number }>(x: T[], y: T[]) => {
    const m = new Map(x.map(v => [v.id, v]));
    for (const v of y) { const o = m.get(v.id); if (!o || v.updatedAt > o.updatedAt) m.set(v.id, v); }
    return [...m.values()].filter(v => !((deleted[v.id] ?? 0) >= v.updatedAt));
  };
  return { items: pick(a.items, b.items), credentials: pick(a.credentials, b.credentials), deleted };
}

export class Teams {
  private busy = new Map<string, Promise<unknown>>();
  private seen = new Map<string, string>();
  constructor(private doc: () => Doc) {}

  get(id: string): TeamKept { const t = this.doc().teams.find(x => x.id === id); if (!t) throw new Error('The shared list no longer exists'); return t; }
  canWrite(id: string | undefined): boolean { return !id || this.doc().teams.find(t => t.id === id)?.role !== 'viewer'; }

  private async key(t: TeamKept, r: Roster): Promise<Buffer> {
    const k = r.keys[t.member];
    if (!k || !t.open) throw new Error('TEAM_OUT');
    return unseal(mix(t.open, k.from), k.data);
  }
  private async write(t: TeamKept, head: Head, body: Body): Promise<void> {
    const r = readHead(head, t.owner), data = seal(await this.key(t, r), Buffer.from(JSON.stringify(body)));
    await store(t.file, { format: 'speakfriend-team', version: 1, ...head, body: data, by: t.member, bodySig: b64(sign(null, stamp(t.id, r.rev, t.member, data), priv(t.sign!))) });
    this.seen.set(t.id, await this.mark(t.file));
  }
  private async read(t: TeamKept, f: TeamFile, r: Roster): Promise<Body> {
    const who = r.members.find(m => m.id === f.by);
    if (!who || who.role === 'viewer' || !verify(null, stamp(t.id, r.rev, f.by, f.body), pub(who.sign), raw(f.bodySig))) throw new Error('TEAM_FORGED');
    const b = JSON.parse(unseal(await this.key(t, r), f.body).toString('utf8')) as Body;
    // Only its own top folder may use the reserved names.
    return { ...b, items: b.items.filter(i => !i.id.startsWith('team:') || i.id === rootOf(t.id)) };
  }
  private async mark(file: string): Promise<string> { const s = await fs.stat(file); return `${s.mtimeMs}/${s.size}`; }

  private one<T>(id: string, f: () => Promise<T>): Promise<T> {
    const p = (this.busy.get(id) ?? Promise.resolve()).then(f, f);
    this.busy.set(id, p.catch(() => {}));
    return p;
  }

  async create(file: string, name: string, memberName: string): Promise<TeamKept> {
    const id = uid(), member = uid(), s = pair('ed25519'), o = pair('x25519'), now = Date.now();
    const roster: Roster = { rev: 1, id, owner: s.pub, members: [{ id: member, name: memberName, role: 'owner', addedAt: now, sign: s.pub, open: o.pub }], keys: { [member]: sealTo(o.pub, randomBytes(32)) } };
    const t: TeamKept = { id, updatedAt: now, name, file, member, memberName, role: 'owner', owner: s.pub, sign: s.priv, open: o.priv, rev: 1, status: 'ok', at: now, gone: {}, head: this.signed(roster, {}, s.priv) };
    const d = this.doc(), root = newItem({ id: rootOf(id), kind: 'folder', name, credMode: 'ask', updatedAt: now, team: id });
    d.items.push(root); d.teams.push(t);
    try { await this.write(t, t.head!, local(d, t)); } catch (e) { d.items = d.items.filter(i => i !== root); d.teams = d.teams.filter(x => x !== t); throw e; }
    return t;
  }
  private signed(r: Roster, boxes: Head['boxes'], key: string): Head { const roster = JSON.stringify(r); return { roster, sig: b64(sign(null, Buffer.from(roster), priv(key))), boxes }; }

  async join(file: string, code: string): Promise<TeamKept> {
    const f = await load(file), r = readHead(f);
    for (const [member, box] of Object.entries(f.boxes)) {
      let keys: { sign: string; open: string };
      try { keys = JSON.parse(unseal(await deriveKey(tidy(code), raw(box.salt), KDF), box.data).toString('utf8')) as typeof keys; } catch { continue; }
      const me = r.members.find(m => m.id === member);
      if (!me) continue;
      const d = this.doc(), old = d.teams.find(t => t.id === r.id) as TeamKept | undefined;
      if (old && old.owner !== r.owner) throw new Error('TEAM_FORGED');
      const t: TeamKept = { id: r.id, updatedAt: Date.now(), name: '', file, member, memberName: me.name, role: me.role, owner: r.owner, ...keys, rev: r.rev, gone: old?.gone ?? {} };
      d.teams = [...d.teams.filter(x => x.id !== r.id), t];
      try { await this.sync(t.id); if (this.get(t.id).status !== 'ok') throw new Error(this.get(t.id).detail ?? 'TEAM_FORGED'); }
      catch (e) { d.teams = d.teams.filter(x => x !== t); throw e; }
      return t;
    }
    throw new Error('TEAM_CODE');
  }

  /** Brings in what others changed and sends what changed here. True when something on screen has to change. */
  sync(id: string): Promise<boolean> {
    return this.one(id, async () => {
      const t = this.get(id), before = `${t.status}/${t.detail}/${t.role}/${t.name}`;
      let changed = false;
      try {
        const f = await load(t.file), theirs = readHead(f, t.owner), mark = await this.mark(t.file);
        if (theirs.id !== t.id) throw new Error('TEAM_FORGED');
        // An older list of members never replaces a newer one: a removed person cannot come back that way.
        const stale = theirs.rev < t.rev && !!t.head;
        const head: Head = stale ? t.head! : { roster: f.roster, sig: f.sig, boxes: f.boxes }, r = stale ? readHead(head, t.owner) : theirs;
        const me = r.members.find(m => m.id === t.member);
        if (!me) { this.drop(t); t.status = 'out'; t.detail = 'TEAM_OUT'; this.seen.set(id, mark); return true; }
        t.head = head; t.rev = r.rev; t.role = me.role; t.memberName = me.name;
        let remote: Body | null = null, bad: Error | null = null;
        try { if (!stale) remote = await this.read(t, f, r); } catch (e) { bad = e as Error; }
        const mine = local(this.doc(), t), all = remote ? t.role === 'viewer' ? remote : merge(mine, remote) : mine;
        if (sorted(all) !== sorted(mine)) { this.apply(t, all); changed = true; }
        if (t.role !== 'viewer' && (!remote || sorted(all) !== sorted(remote))) await this.write(t, head, local(this.doc(), t));
        else if (bad) throw bad;
        else this.seen.set(id, mark);
        t.status = 'ok'; t.detail = undefined; t.at = Date.now();
      } catch (e) {
        const x = e as NodeJS.ErrnoException;
        t.status = x.code ? 'missing' : 'error'; t.detail = x.message;
      }
      return changed || before !== `${t.status}/${t.detail}/${t.role}/${t.name}`;
    });
  }
  private apply(t: TeamKept, b: Body): void {
    const d = this.doc(), was = new Map(d.items.map(i => [i.id, i])), others = d.items.filter(i => i.team !== t.id), taken = new Set(others.map(i => i.id));
    const items = b.items.filter(i => !taken.has(i.id)).map(i => inItem(i, t.id, was.get(i.id))), ids = new Set(items.map(i => i.id)), root = rootOf(t.id);
    d.items = [...others, ...items.map(i => i.id !== root && (!i.parentId || !ids.has(i.parentId)) ? { ...i, parentId: root } : i)];
    d.credentials = [...d.credentials.filter(c => c.team !== t.id), ...b.credentials.map(c => ({ ...c, team: t.id }))];
    t.gone = b.deleted;
    t.name = items.find(i => i.id === root)?.name ?? t.name;
  }
  /** Takes the list out of this vault. The file and the other members are not touched. */
  drop(t: TeamKept): void {
    const d = this.doc();
    const ids = new Set(d.items.filter(i => i.team === t.id).map(i => i.id));
    d.items = d.items.filter(i => !ids.has(i.id)); d.credentials = d.credentials.filter(c => c.team !== t.id);
    d.tunnels = d.tunnels.filter(x => !ids.has(x.connectionId));
    for (const i of ids) { delete d.mine[i]; delete d.mine[`gw:${i}`]; }
  }

  /** Lists whose file changed since the last look, or that could not be reached then. */
  async stale(): Promise<string[]> {
    const out: string[] = [];
    for (const t of this.doc().teams) {
      if (t.status === 'out') continue;
      const m = await this.mark(t.file).catch(() => '');
      if (m ? m !== this.seen.get(t.id) : t.status !== 'missing') out.push(t.id);
    }
    return out;
  }

  members(id: string): TeamMember[] {
    const t = this.get(id);
    return t.head ? readHead(t.head, t.owner).members.map(({ id: m, name, role, addedAt }) => ({ id: m, name, role, addedAt })) : [];
  }

  /** Only the owner holds the key that signs this, whatever another copy of the app tries. */
  private async change(id: string, f: (r: Roster, boxes: Head['boxes'], key: Buffer) => Promise<{ fresh?: boolean } | void>): Promise<TeamMember[]> {
    await this.sync(id);
    return this.one(id, async () => {
      const t = this.get(id);
      if (t.role !== 'owner') throw new Error('TEAM_OWNER');
      if (t.status !== 'ok') throw new Error(t.detail ?? 'The shared list cannot be reached');
      const r = readHead(t.head!, t.owner), boxes = { ...t.head!.boxes };
      let key = await this.key(t, r);
      const x = await f(r, boxes, key);
      // Whoever leaves keeps the old key, so what is written from now on uses a new one.
      if (x?.fresh) key = randomBytes(32);
      r.rev++; r.keys = Object.fromEntries(r.members.map(m => [m.id, sealTo(m.open, key)]));
      const head = this.signed(r, boxes, t.sign!), was = { head: t.head, rev: t.rev };
      t.head = head; t.rev = r.rev;
      try { await this.write(t, head, local(this.doc(), t)); } catch (e) { t.head = was.head; t.rev = was.rev; throw e; }
      t.updatedAt = Date.now();
      return this.members(id);
    });
  }
  async invite(id: string, name: string, role: TeamRole): Promise<string> {
    if (role === 'owner' || !name.trim()) throw new Error('Write a name and choose a role');
    const code = newCode();
    await this.change(id, async (r, boxes) => {
      const s = pair('ed25519'), o = pair('x25519'), member = uid(), salt = randomBytes(16);
      r.members.push({ id: member, name: name.trim(), role, addedAt: Date.now(), sign: s.pub, open: o.pub });
      boxes[member] = { salt: b64(salt), data: seal(await deriveKey(tidy(code), salt, KDF), Buffer.from(JSON.stringify({ sign: s.priv, open: o.priv }))) };
    });
    return code;
  }
  setRole(id: string, member: string, role: TeamRole): Promise<TeamMember[]> {
    return this.change(id, async r => { const m = r.members.find(x => x.id === member); if (!m || m.role === 'owner' || role === 'owner') throw new Error('The owner of the list cannot be changed'); m.role = role; });
  }
  remove(id: string, member: string): Promise<TeamMember[]> {
    return this.change(id, async (r, boxes) => {
      if (r.members.find(x => x.id === member)?.role === 'owner') throw new Error('The owner of the list cannot be changed');
      r.members = r.members.filter(x => x.id !== member); delete boxes[member];
      return { fresh: true };
    });
  }

  leave(id: string): void { const t = this.get(id), d = this.doc(); this.drop(t); d.teams = d.teams.filter(x => x.id !== id); d.deleted[id] = Date.now(); this.seen.delete(id); }

  /**
   * Keeps the marks right after a change: what sits under a shared folder belongs to that list, and what leaves it does not.
   * Returns the lists that have something to send.
   */
  settle(): Set<string> {
    const d = this.doc(), touched = new Set<string>(), now = Date.now(), by = new Map(d.items.map(i => [i.id, i]));
    const teamOf = (i: Item): string | undefined => {
      const seen = new Set<string>();
      for (let c: Item | undefined = i; c && !seen.has(c.id); c = c.parentId ? by.get(c.parentId) : undefined) { seen.add(c.id); if (c.id.startsWith('team:')) return c.id.slice(5); }
      return undefined;
    };
    const renamed = new Map<string, string>();
    for (const i of d.items) {
      const next = teamOf(i), was = i.team;
      if (next !== was) {
        if (!this.canWrite(was) || !this.canWrite(next)) throw new Error('TEAM_READONLY');
        // The copy that stays here gets a new name, so that it is never mixed up with the shared one again.
        if (was) { const t = this.get(was); (t.gone ??= {})[i.id] = now; touched.add(was); d.deleted[i.id] = now; renamed.set(i.id, uid()); }
        i.team = next; i.updatedAt = Math.max(now, i.updatedAt);
        if (next) touched.add(next);
      }
      if (!next) continue;
      const mineCred = (id: string | undefined) => { const c = d.credentials.find(x => x.id === id); return !!c && c.team !== next; };
      if (i.credMode === 'saved' && mineCred(i.credentialId)) { d.mine[i.id] = i.credentialId!; i.credMode = 'ask'; i.credentialId = undefined; }
      if (i.options.gatewayAuth === 'saved' && mineCred(i.options.gatewayCredentialId)) { d.mine[`gw:${i.id}`] = i.options.gatewayCredentialId!; i.options = { ...i.options, gatewayAuth: 'ask', gatewayCredentialId: undefined }; }
      if (i.jumpId && by.get(i.jumpId) && teamOf(by.get(i.jumpId)!) !== next) throw new Error('TEAM_JUMP');
    }
    if (renamed.size) {
      const to = (x: string) => renamed.get(x) ?? x;
      for (const i of d.items) { i.id = to(i.id); if (i.parentId) i.parentId = to(i.parentId); if (i.jumpId) i.jumpId = to(i.jumpId); }
      for (const t of d.tunnels) t.connectionId = to(t.connectionId);
      d.mine = Object.fromEntries(Object.entries(d.mine).map(([k, v]) => [k.startsWith('gw:') ? `gw:${to(k.slice(3))}` : to(k), v]));
    }
    return touched;
  }
  /** An entry deleted here is deleted for everyone. */
  forget(team: string, id: string): void { (this.get(team).gone ??= {})[id] = Date.now(); }
  defaultFile(name: string): string { return `${path.basename(name).replace(/[^\p{L}\p{N}._ -]+/gu, '_') || 'team'}.sfteam`; }
}
