import { useEffect, useRef, useState } from 'react';
import { CircleCheck, CircleX, LoaderCircle } from 'lucide-react';
import { uid, type BulkResult, type Item } from '../../shared/types.ts';
import { call, explain, L, on } from '../bridge.ts';
import { act, closeModal, fail, setDoc, toast, useStore } from '../store.ts';
import { Check, Dialog, Field } from '../ui/kit.tsx';
import { COLORS } from './Edit.tsx';

/** The same command on many SSH servers, with the answer of each one. */
export function BulkDialog({ ids }: { ids: string[] }) {
  const items = useStore(s => s.doc!.items).filter(i => ids.includes(i.id)), snippets = useStore(s => s.doc!.snippets);
  const [cmd, setCmd] = useState(''), [run, setRun] = useState(''), [res, setRes] = useState<Record<string, BulkResult>>({}), cur = useRef('');
  useEffect(() => on('bulk', (r, x) => { if (r === cur.current) setRes(s => ({ ...s, [x.id]: x })); }), []);
  useEffect(() => () => { if (cur.current) call('bulk:stop', cur.current).catch(() => {}); }, []);
  const done = Object.values(res).filter(r => r.status !== 'running').length, busy = !!run && done < items.length, bad = Object.values(res).filter(r => r.status === 'error').length;
  const start = (l: Item[]) => {
    if (!cmd.trim()) return;
    const id = uid(); cur.current = id; setRun(id);
    setRes(s => Object.fromEntries(Object.entries(s).filter(([k]) => !l.some(i => i.id === k))));
    call('bulk:run', id, l.map(i => i.id), cmd).catch((e: unknown) => { setRun(''); fail(e); });
  };
  const save = act(async () => { const text = items.map(i => { const r = res[i.id]; return `===== ${i.name} (${i.host}) ${r ? r.status === 'ok' ? 'OK' : `ERROR ${r.code ?? ''}` : '-'}\n${r?.output ?? ''}`; }).join('\n'); const f = await call('app:saveFile', 'results.txt', new TextEncoder().encode(text)); if (f) toast(L(`Guardado en ${f}`, `Saved to ${f}`)); });
  return <Dialog title={L(`Ejecutar en ${items.length} servidores`, `Run on ${items.length} servers`)} size="wide tall" onSubmit={() => { if (!busy) start(items); }} foot={<>{!!run && <span role="status">{done}/{items.length}{bad ? ` · ${bad} ${L('con error', 'failed')}` : ''}</span>}<i />{done > 0 && !busy && <button type="button" onClick={save}>{L('Guardar resultados', 'Save results')}</button>}{bad > 0 && !busy && <button type="button" onClick={() => start(items.filter(i => res[i.id]?.status === 'error'))}>{L('Repetir los que fallaron', 'Retry the failed ones')}</button>}
    {busy ? <button type="button" onClick={() => { call('bulk:stop', run).catch(fail); cur.current = ''; setRun(''); }}>{L('Detener', 'Stop')}</button> : <button className="primary" disabled={!cmd.trim()}>{L('Ejecutar en todos', 'Run on all')}</button>}</>}>
    {snippets.length > 0 && <Field label={L('Comando guardado', 'Saved command')} wide><select value="" onChange={e => { const s = snippets.find(x => x.id === e.target.value); if (s) setCmd(s.body); }}><option value="">{L('Elegir', 'Choose')}</option>{snippets.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>}
    <Field label={L('Comando', 'Command')} wide hint={L('Se ejecuta a la vez en todos, sin pantalla: los programas que hacen preguntas no funcionan aquí.', 'It runs on all of them at once, without a screen: programs that ask questions do not work here.')}><textarea autoFocus className="code" rows={3} spellCheck={false} value={cmd} onChange={e => setCmd(e.target.value)} /></Field>
    <div className="bulk">{items.map(i => { const r = res[i.id]; return <details key={i.id} open={r?.status === 'error' || undefined}><summary>{r ? r.status === 'running' ? <LoaderCircle size={14} className="spin" /> : r.status === 'ok' ? <CircleCheck size={14} className="ok" /> : <CircleX size={14} className="bad" /> : <i className="gap" />}<b>{i.name}</b><small>{i.host}</small><small>{r?.ms !== undefined ? `${(r.ms / 1000).toFixed(1)} s` : ''}{r?.code ? ` · ${L('código', 'code')} ${r.code}` : ''}</small></summary>{r?.output && <pre>{r.code === undefined && r.status === 'error' ? explain(new Error(r.output)) : r.output}</pre>}</details>; })}</div>
  </Dialog>;
}

/** Changes the same thing in many connections. What is not ticked stays as it is in each one. */
export function BulkEditDialog({ ids }: { ids: string[] }) {
  const doc = useStore(s => s.doc!), items = doc.items.filter(i => ids.includes(i.id));
  const [use, setUse] = useState<Record<string, boolean>>({}), [cred, setCred] = useState('inherit'), [folder, setFolder] = useState(''), [plus, setPlus] = useState(''), [minus, setMinus] = useState(''), [color, setColor] = useState(''), [jump, setJump] = useState('');
  const words = (s: string) => s.split(',').map(t => t.trim()).filter(Boolean);
  const inside = new Set(ids); for (let n = 0; n !== inside.size;) { n = inside.size; doc.items.forEach(i => { if (i.parentId && inside.has(i.parentId)) inside.add(i.id); }); }
  const save = () => {
    const next = items.map(i => ({
      ...i,
      ...(use.cred ? cred === 'inherit' ? { credMode: 'inherit' as const, credentialId: undefined } : { credMode: 'saved' as const, credentialId: cred } : {}),
      ...(use.folder ? { parentId: folder || null } : {}), ...(use.color ? { color: color || undefined } : {}), ...(use.jump && i.kind === 'connection' ? { jumpId: jump && jump !== i.id ? jump : undefined } : {}),
      tags: [...new Set([...i.tags.filter(t => !use.minus || !words(minus).includes(t)), ...(use.plus ? words(plus) : [])])],
    }));
    call('doc:saveItems', next).then(d => { setDoc(d); closeModal(); toast(L(`${next.length} elementos cambiados`, `${next.length} items changed`)); }, fail);
  };
  const row = (k: string, label: string, field: React.ReactNode) => <><Check label={label} value={!!use[k]} onChange={v => setUse({ ...use, [k]: v })} /><fieldset disabled={!use[k]}>{field}</fieldset></>;
  return <Dialog title={L(`Cambiar ${items.length} elementos`, `Change ${items.length} items`)} onSubmit={save} foot={<><i /><button type="button" onClick={closeModal}>{L('Cancelar', 'Cancel')}</button><button className="primary" disabled={!Object.values(use).some(Boolean)}>{L('Guardar', 'Save')}</button></>}>
    <p className="lead">{L('Marca lo que quieras cambiar. Lo demás se queda como está en cada uno.', 'Tick what you want to change. The rest stays as it is in each one.')}</p>
    <div className="pairs">
      {row('cred', L('Acceso', 'Sign in'), <select aria-label={L('Acceso', 'Sign in')} value={cred} onChange={e => setCred(e.target.value)}><option value="inherit">{L('Heredar de la carpeta', 'Inherit from the folder')}</option>{doc.credentials.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>)}
      {row('folder', L('Carpeta', 'Folder'), <select aria-label={L('Carpeta', 'Folder')} value={folder} onChange={e => setFolder(e.target.value)}><option value="">{L('Raíz', 'Root')}</option>{doc.items.filter(i => i.kind === 'folder' && !inside.has(i.id)).map(i => <option key={i.id} value={i.id}>{i.name}</option>)}</select>)}
      {row('jump', L('Salto SSH', 'SSH jump host'), <select aria-label={L('Salto SSH', 'SSH jump host')} value={jump} onChange={e => setJump(e.target.value)}><option value="">{L('Conexión directa', 'Direct connection')}</option>{doc.items.filter(i => i.protocol === 'ssh' && i.kind === 'connection' && !ids.includes(i.id)).map(i => <option key={i.id} value={i.id}>{i.name}</option>)}</select>)}
      {row('plus', L('Agregar etiquetas', 'Add tags'), <input aria-label={L('Agregar etiquetas', 'Add tags')} value={plus} placeholder={L('Separadas por comas', 'Separated by commas')} onChange={e => setPlus(e.target.value)} />)}
      {row('minus', L('Quitar etiquetas', 'Remove tags'), <input aria-label={L('Quitar etiquetas', 'Remove tags')} value={minus} placeholder={L('Separadas por comas', 'Separated by commas')} onChange={e => setMinus(e.target.value)} />)}
      {row('color', L('Color', 'Colour'), <div className="colors">{COLORS.map(c => <button type="button" key={c} aria-label={c || L('Sin color', 'No colour')} aria-pressed={color === c} className={color === c ? 'on' : ''} style={{ background: c || 'transparent' }} onClick={() => setColor(c)} />)}</div>)}
    </div></Dialog>;
}
