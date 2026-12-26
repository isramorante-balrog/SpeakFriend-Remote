import { useEffect, useState } from 'react';
import { Copy, RefreshCw, Trash2, Users } from 'lucide-react';
import type { Team, TeamMember, TeamRole } from '../../shared/types.ts';
import { call, explain, L, when } from '../bridge.ts';
import { act, confirm, fail, get, setDoc, toast, useStore } from '../store.ts';
import { Dialog, Field, IconBtn } from '../ui/kit.tsx';

export const roleName = (r: TeamRole): string => ({ owner: L('Dueño', 'Owner'), editor: L('Puede editar', 'Can edit'), viewer: L('Solo usar', 'Use only') })[r];

export function TeamsDialog() {
  const teams = useStore(s => s.doc!.teams), [open, setOpen] = useState(''), [form, setForm] = useState<'' | 'new' | 'join'>(''), [name, setName] = useState(''), [me, setMe] = useState(''), [file, setFile] = useState(''), [code, setCode] = useState(''), [busy, setBusy] = useState(false);
  const team = teams.find(t => t.id === open);
  if (team) return <Members team={team} back={() => setOpen('')} />;
  const end = (r: { doc: Parameters<typeof setDoc>[0]; id: string } | null) => { if (!r) return; setDoc(r.doc); setForm(''); setName(''); setCode(''); setFile(''); setOpen(r.id); };
  const go = (f: () => Promise<Parameters<typeof end>[0]>) => { setBusy(true); f().then(end, fail).finally(() => setBusy(false)); };
  if (form) return <Dialog title={form === 'new' ? L('Lista compartida nueva', 'New shared list') : L('Unirse a una lista', 'Join a list')} onClose={() => setForm('')} onSubmit={() => go(() => form === 'new' ? call('team:create', name, me) : call('team:join', file, code))}
    foot={<><i /><button type="button" onClick={() => setForm('')}>{L('Volver', 'Back')}</button><button className="primary" disabled={busy || (form === 'new' ? !name.trim() || !me.trim() : !file || code.replace(/[^A-Za-z0-9]/g, '').length < 20)}>{form === 'new' ? L('Elegir dónde guardarla', 'Choose where to save it') : L('Unirse', 'Join')}</button></>}>
    {form === 'new' ? <><Field label={L('Nombre de la lista', 'Name of the list')}><input autoFocus value={name} onChange={e => setName(e.target.value)} /></Field><Field label={L('Tu nombre', 'Your name')} hint={L('Así te ven los demás.', 'This is how the others see you.')}><input value={me} onChange={e => setMe(e.target.value)} /></Field><p className="lead">{L('Guarda el archivo en una carpeta que todos puedan abrir y escribir: OneDrive, Dropbox, Google Drive o una carpeta de red.', 'Save the file in a folder everyone can open and write to: OneDrive, Dropbox, Google Drive or a network folder.')}</p></>
      : <><Field label={L('Archivo de la lista (.sfteam)', 'File of the list (.sfteam)')}><div className="secret"><input readOnly value={file} /><button type="button" onClick={act(async () => { const f = await call('app:pickFile', 'team'); if (f) setFile(f); })}>{L('Elegir', 'Choose')}</button></div></Field><Field label={L('Código de invitación', 'Invitation code')} hint={L('Te lo da el dueño de la lista. No lo compartas.', 'The owner of the list gives it to you. Do not share it.')}><input className="mono" value={code} spellCheck={false} autoComplete="off" onChange={e => setCode(e.target.value)} /></Field></>}
  </Dialog>;
  return <Dialog title={L('Listas compartidas', 'Shared lists')} foot={<><i /><button type="button" onClick={() => setForm('join')}>{L('Unirse a una', 'Join one')}</button><button type="button" className="primary" onClick={() => setForm('new')}>{L('Lista nueva', 'New list')}</button></>}>
    <p className="lead">{L('Conexiones y credenciales que varias personas usan a la vez, cada una con su permiso. Viajan cifradas en un archivo dentro de una carpeta que ya compartan, sin servidor ni cuentas.', 'Connections and credentials that several people use together, each with their own permission. They travel encrypted in a file inside a folder you already share, with no server or accounts.')}</p>
    <ul className="list">{teams.map(t => <li key={t.id}><Users size={16} /><div><b>{t.name}</b><small>{roleName(t.role)} · {state(t)}</small></div><button type="button" onClick={() => setOpen(t.id)}>{L('Abrir', 'Open')}</button></li>)}</ul>
    {!teams.length && <p className="none">{L('Todavía no hay listas compartidas.', 'There are no shared lists yet.')}</p>}
  </Dialog>;
}
const state = (t: Team): string => t.status === 'ok' ? L(`al día, ${when(t.at ?? 0)}`, `up to date, ${when(t.at ?? 0)}`) : t.status === 'missing' ? L('no se encuentra el archivo; sigues con tu copia', 'the file cannot be reached; you keep working with your copy') : t.detail ? explain(new Error(t.detail)) : L('sin revisar todavía', 'not checked yet');

function Members({ team, back }: { team: Team; back: () => void }) {
  const [list, setList] = useState<TeamMember[]>([]), [name, setName] = useState(''), [role, setRole] = useState<TeamRole>('viewer'), [code, setCode] = useState<{ name: string; code: string } | null>(null), [busy, setBusy] = useState(false);
  const owner = team.role === 'owner', load = () => call('team:members', team.id).then(setList, fail);
  useEffect(() => { void load(); }, [team.at, team.status]);
  const leave = async () => {
    const body = owner ? L('Dejas de ser parte y nadie más podrá invitar ni quitar personas. El archivo y las copias de los demás se quedan.', 'You stop being part of it and nobody else will be able to invite or remove people. The file and the copies of the others stay.') : L('Sus conexiones desaparecen de tu bóveda. Para volver necesitas un código nuevo o el que ya tenías.', 'Its connections disappear from your vault. To come back you need a new code or the one you had.');
    if (await confirm(L(`¿Salir de "${team.name}"?`, `Leave "${team.name}"?`), body, L('Salir', 'Leave'), true)) { setDoc(await call('team:leave', team.id)); back(); }
  };
  return <Dialog title={team.name} onClose={back} onSubmit={() => { if (!owner || !name.trim() || busy) return; setBusy(true); call('team:invite', team.id, name.trim(), role).then(c => { setCode({ name: name.trim(), code: c }); setName(''); return load(); }, fail).finally(() => setBusy(false)); }}
    foot={<><button type="button" className="danger" onClick={act(leave)}>{L('Salir de la lista', 'Leave the list')}</button><i /><button type="button" onClick={act(async () => { setDoc(await call('team:sync', team.id)); const t = get().doc!.teams.find(x => x.id === team.id); toast(t?.status === 'ok' ? L('Lista al día', 'List up to date') : state(t ?? team), t?.status === 'ok' ? 'ok' : 'error'); })}><RefreshCw size={14} />{L('Sincronizar', 'Sync')}</button><button type="button" onClick={back}>{L('Volver', 'Back')}</button></>}>
    <p className={`lead ${team.status && team.status !== 'ok' ? 'bad' : ''}`}>{state(team)}</p><p className="mono path-text">{team.file}</p>
    <h3>{L('Personas', 'People')}</h3>
    <ul className="list">{list.map(m => <li key={m.id}><div><b>{m.name}{m.id === team.member ? ` (${L('tú', 'you')})` : ''}</b></div>
      {owner && m.role !== 'owner' ? <><select value={m.role} aria-label={L(`Permiso de ${m.name}`, `Permission of ${m.name}`)} onChange={e => { call('team:role', team.id, m.id, e.target.value as TeamRole).then(setList, fail); }}><option value="viewer">{roleName('viewer')}</option><option value="editor">{roleName('editor')}</option></select>
        <IconBtn label={L('Quitar', 'Remove')} onClick={act(async () => { if (await confirm(L(`¿Quitar a ${m.name}?`, `Remove ${m.name}?`), L('Deja de recibir cambios. Ya conoció las contraseñas de la lista: cámbialas en los servidores.', 'They stop receiving changes. They already knew the passwords of the list: change them on the servers.'), L('Quitar', 'Remove'), true)) setList(await call('team:remove', team.id, m.id)); })}><Trash2 size={14} /></IconBtn></> : <small>{roleName(m.role)}</small>}</li>)}</ul>
    {owner && <><h3>{L('Invitar', 'Invite')}</h3><div className="row"><input value={name} placeholder={L('Nombre de la persona', 'Name of the person')} aria-label={L('Nombre de la persona', 'Name of the person')} onChange={e => setName(e.target.value)} /><select value={role} aria-label={L('Permiso', 'Permission')} onChange={e => setRole(e.target.value as TeamRole)}><option value="viewer">{roleName('viewer')}</option><option value="editor">{roleName('editor')}</option></select><button className="primary" disabled={!name.trim() || busy}>{L('Crear código', 'Create code')}</button></div>
      <small>{L('"Solo usar" puede conectarse y no puede cambiar nada. La aplicación no le muestra las contraseñas, pero su equipo las recibe para poder conectarse: comparte solo con personas de confianza.', '"Use only" can connect and cannot change anything. The app does not show them the passwords, but their computer receives them in order to connect: share only with people you trust.')}</small>
      {code && <div className="result" role="status"><b>{L(`Código para ${code.name}`, `Code for ${code.name}`)}</b><div className="address"><code>{code.code}</code><IconBtn label={L('Copiar', 'Copy')} onClick={() => { call('clip:write', code.code).then(() => toast(L('Copiado', 'Copied')), fail); }}><Copy size={14} /></IconBtn></div><small>{L('Se muestra una sola vez. Envíalo por un medio distinto a la carpeta compartida.', 'It is shown only once. Send it through something other than the shared folder.')}</small></div>}</>}
  </Dialog>;
}
