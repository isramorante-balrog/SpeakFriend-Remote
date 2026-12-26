import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, expect, test } from 'vitest';
import { rootOf, Teams, type TeamKept } from '../../src/main/teams.ts';
import { emptyDoc } from '../../src/main/vault.ts';
import { newItem, type Doc } from '../../src/shared/types.ts';

interface Pc { doc: Doc; teams: Teams }
const pc = (): Pc => { const doc = emptyDoc(); return { doc, teams: new Teams(() => doc) }; };
const names = (p: Pc) => p.doc.items.filter(i => i.kind === 'connection').map(i => i.name).sort();
let file: string, own: Pc, ed: Pc, view: Pc, id: string;

beforeEach(async () => {
  file = path.join(mkdtempSync(path.join(tmpdir(), 'sf-')), 'x.sfteam');
  own = pc(); ed = pc(); view = pc();
  id = (await own.teams.create(file, 'Infra', 'Ana')).id;
  own.doc.items.push(newItem({ id: 'web', name: 'Web', host: '10.0.0.1', parentId: rootOf(id), options: { drives: [{ name: 'C', path: 'C:\\', readOnly: false }], before: 'echo hola' } as never }));
  own.teams.settle(); await own.teams.sync(id);
  await ed.teams.join(file, await own.teams.invite(id, 'Beto', 'editor'));
  await view.teams.join(file, await own.teams.invite(id, 'Vera', 'viewer'));
});

test('members get the connections, and nothing that reaches into the owner computer', () => {
  expect([names(ed), names(view)]).toEqual([['Web'], ['Web']]);
  expect(ed.doc.items.find(i => i.id === 'web')!.options.drives).toBeUndefined();
  expect(readFileSync(file, 'utf8')).not.toMatch(/10\.0\.0\.1|Infra/);
});
test('two people who change different things at once keep both changes', async () => {
  for (const [p, n] of [[own, 'A'], [ed, 'B']] as const) { p.doc.items.push(newItem({ name: n, parentId: rootOf(id) })); p.teams.settle(); }
  await own.teams.sync(id); await ed.teams.sync(id); await own.teams.sync(id);
  expect(names(own)).toEqual(['A', 'B', 'Web']); expect(names(ed)).toEqual(['A', 'B', 'Web']);
});
test('a viewer cannot change the list, not even with an app that skips the check', async () => {
  view.doc.items.push(newItem({ name: 'Trampa', parentId: rootOf(id) }));
  expect(() => view.teams.settle()).toThrow('TEAM_READONLY');
  const t = view.doc.teams[0] as TeamKept;
  view.doc.items.forEach(i => { i.team = id; }); t.role = 'editor';
  await (view.teams as unknown as { write(t: TeamKept, h: unknown, b: unknown): Promise<void> }).write(t, t.head, { items: view.doc.items, credentials: [], deleted: {} });
  await own.teams.sync(id);
  expect(names(own)).toEqual(['Web']);
  await ed.teams.sync(id);
  expect(names(ed)).toEqual(['Web']);
});
test('whoever is removed loses the list, and an old copy of the file does not bring them back', async () => {
  copyFileSync(file, file + '.old');
  await own.teams.remove(id, view.doc.teams[0]!.member);
  await view.teams.sync(id);
  expect(names(view)).toEqual([]); expect(view.doc.teams[0]!.status).toBe('out');
  await ed.teams.sync(id);
  writeFileSync(file, readFileSync(file + '.old'));
  await own.teams.sync(id);
  expect(own.teams.members(id).map(m => m.name)).toEqual(['Ana', 'Beto']);
  await ed.teams.sync(id);
  expect(names(ed)).toEqual(['Web']);
});
test('only the owner changes roles, and a wrong code opens nothing', async () => {
  await expect(ed.teams.setRole(id, view.doc.teams[0]!.member, 'editor')).rejects.toThrow('TEAM_OWNER');
  await expect(pc().teams.join(file, 'AAAAA-AAAAA-AAAAA-AAAAA')).rejects.toThrow('TEAM_CODE');
});
test('a personal credential stays personal', async () => {
  own.doc.credentials.push({ id: 'c', name: 'Mía', username: 'ana', domain: '', password: 'Secreta', updatedAt: 1 } as never);
  Object.assign(own.doc.items.find(i => i.id === 'web')!, { credMode: 'saved', credentialId: 'c', updatedAt: Date.now() + 5 });
  own.teams.settle(); await own.teams.sync(id); await ed.teams.sync(id);
  expect(own.doc.mine['web']).toBe('c');
  expect(ed.doc.items.find(i => i.id === 'web')!.credMode).toBe('ask'); expect(ed.doc.credentials).toEqual([]);
});
