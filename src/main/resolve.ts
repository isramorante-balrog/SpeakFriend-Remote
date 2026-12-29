import type { Credential, Doc, Item } from '../shared/types.ts';

export interface Creds { username: string; domain: string; password: string; privateKey?: string; passphrase?: string; ask: boolean; /** Where to read the password when it is time to connect. */ from?: Credential; /** The saved credential this came from. */ origin?: Credential; /** Written by the person just now. */ typed?: boolean }

const saved = (c: Credential | undefined): Creds => c
  ? { username: c.username, domain: c.domain, password: c.password ?? '', privateKey: c.privateKey || undefined, passphrase: c.passphrase || undefined, ask: false, origin: c, ...(c.source ? { from: c } : {}) }
  : { username: '', domain: '', password: '', ask: true };

/** Applies credential inheritance: walks up the folders until one defines how to sign in. */
export function resolveCreds(doc: Doc, item: Item): Creds {
  const seen = new Set<string>();
  let cur: Item | undefined = item;
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    // In a shared list each person can sign in with a credential of their own.
    const own = doc.mine[cur.id], mine = own ? doc.credentials.find(x => x.id === own) : undefined;
    if (mine) return saved(mine);
    const id = cur.credentialId;
    if (cur.credMode === 'saved') return saved(doc.credentials.find(x => x.id === id));
    if (cur.credMode === 'own') return { username: cur.username, domain: cur.domain, password: cur.password ?? '', ask: false };
    if (cur.credMode === 'ask') return { username: cur.username, domain: cur.domain, password: '', ask: true };
    const pid: string | null = cur.parentId;
    cur = pid ? doc.items.find(x => x.id === pid) : undefined;
  }
  return { username: item.username, domain: item.domain, password: '', ask: true };
}

/** How to sign in to the RD Gateway of a connection. */
export function gatewayCreds(doc: Doc, item: Item, same: Creds): Creds {
  const { gatewayAuth, gatewayCredentialId } = item.options, own = doc.mine[`gw:${item.id}`], mine = own ? doc.credentials.find(c => c.id === own) : undefined;
  if (mine && gatewayAuth === 'ask') return saved(mine);
  if (gatewayAuth === 'saved') return saved(doc.credentials.find(c => c.id === gatewayCredentialId));
  if (gatewayAuth === 'ask') return { username: same.username, domain: same.domain, password: '', ask: true };
  return same;
}

/** SSH hops to cross before reaching the item, outermost first. */
export function jumpChain(doc: Doc, item: Item): Item[] {
  const chain: Item[] = [];
  const seen = new Set([item.id]);
  let id = item.jumpId;
  while (id) {
    if (seen.has(id)) throw new Error('The SSH jump hosts form a loop');
    seen.add(id);
    const hop = doc.items.find(x => x.id === id);
    if (!hop) throw new Error('The configured SSH jump host no longer exists');
    chain.unshift(hop);
    id = hop.jumpId;
  }
  return chain;
}

/** Copy of the document that is safe to hand to the UI: no secrets, only flags. */
export function redact(doc: Doc): Doc {
  return {
    ...doc,
    deleted: {}, history: [], chats: [],
    ai: { ...doc.ai, keys: {}, has: Object.fromEntries(Object.entries(doc.ai.keys).map(([k, v]) => [k, !!v])) },
    projects: doc.projects.map(p => ({ ...p, sources: p.sources.map(({ text: _t, ...s }) => s) })),
    teams: doc.teams.map(({ id, updatedAt, name, file, member, memberName, role, owner, rev, status, detail, at }) => ({ id, updatedAt, name, file, member, memberName, role, owner, rev, status, detail, at })),
    items: doc.items.map(({ password, ...i }) => ({ ...i, hasPassword: !!password })),
    credentials: doc.credentials.map(({ password, privateKey, passphrase: _p, ...c }) => ({ ...c, hasPassword: !!password, hasKey: !!privateKey })),
  };
}
