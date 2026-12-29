import { useEffect, useMemo, useRef, useState } from 'react';
import { Folder, FileText, MessageSquare, Plus, Trash2 } from 'lucide-react';
import { uid, type AiChat, type AiChatInfo, type AiConfig, type AiProject, type AiProvider } from '../../shared/types.ts';
import { bytes, call, explain, L, when } from '../bridge.ts';
import { act, ask, closeModal, confirm, fail, get, setDoc, toast, useStore } from '../store.ts';
import { Check, Dialog, Field, IconBtn, ProtoIcon } from '../ui/kit.tsx';
import { aiName, Message, PROVIDERS, usd } from '../views/AiPanel.tsx';
import { LinkSettings } from './Link.tsx';
import { Secret } from './Edit.tsx';

export function AiDialog({ page: first = 'chats', project }: { page?: 'chats' | 'projects'; project?: string }) {
  const [page, setPage] = useState(first), projects = useStore(s => s.doc!.projects);
  const [edit, setEdit] = useState<AiProject | null>(() => projects.find(p => p.id === project) ?? null), [read, setRead] = useState<AiChat | null>(null);
  if (edit) return <ProjectDialog key={edit.id} p={edit} back={() => { if (project) closeModal(); else setEdit(null); }} />;
  if (read) return <Dialog title={read.title} size="wide tall" onClose={() => setRead(null)} foot={<><i /><button type="button" onClick={() => setRead(null)}>{L('Volver', 'Back')}</button></>}><div className="talk plain">{read.summary && <details className="msg sum"><summary>{L('Resumen de lo anterior', 'Summary of the earlier part')}</summary><p>{read.summary}</p></details>}{read.messages.map((m, i) => <Message key={i} m={m} />)}</div></Dialog>;
  const create = () => setEdit({ id: uid(), updatedAt: 0, name: '', notes: '', sources: [], items: [] });
  return <Dialog title={L('Conversaciones y proyectos de IA', 'AI conversations and projects')} size="wide tall" foot={page === 'projects' ? <><i /><button type="button" className="primary" onClick={create}><Plus size={14} />{L('Proyecto nuevo', 'New project')}</button></> : undefined}>
    <div className="tabsrow"><button type="button" className={page === 'chats' ? 'on' : ''} onClick={() => setPage('chats')}>{L('Conversaciones', 'Conversations')}</button><button type="button" className={page === 'projects' ? 'on' : ''} onClick={() => setPage('projects')}>{L('Proyectos', 'Projects')}</button></div>
    {page === 'chats' ? <Chats read={setRead} /> : <>
      <p className="lead">{L('Un proyecto junta conexiones que comparten notas, fuentes y conversaciones. Por ejemplo, los equipos de un cliente. Lo de un proyecto nunca se usa en otro.', 'A project joins connections that share notes, sources and conversations. For example, the computers of one client. What belongs to one project is never used in another.')}</p>
      <ul className="list">{projects.map(p => <li key={p.id}><Folder size={16} /><div><b>{p.name}</b><small>{p.items.length} {L('conexiones o carpetas', 'connections or folders')} · {p.sources.length} {L('fuentes', 'sources')}</small></div><button type="button" onClick={() => setEdit(p)}>{L('Abrir', 'Open')}</button></li>)}</ul>
      {!projects.length && <p className="none">{L('Todavía no hay proyectos.', 'There are no projects yet.')}</p>}</>}
  </Dialog>;
}

function Chats({ read }: { read: (c: AiChat) => void }) {
  const doc = useStore(s => s.doc), [list, setList] = useState<AiChatInfo[]>([]);
  useEffect(() => { call('ai:chats').then(setList, fail); }, [doc]);
  const drop = (ids: string[], what: string) => act(async () => { if (await confirm(L('¿Borrar de tu bóveda?', 'Delete from your vault?'), `${what}. ${L('No se puede deshacer. Lo que ya recibió el servicio de IA sigue sus propias reglas.', 'It cannot be undone. What the AI service already received follows its own rules.')}`, L('Borrar', 'Delete'), true)) await call('ai:forget', ids); });
  return <><p className="lead">{L('Se guardan cifradas en tu bóveda, sin las capturas.', 'They are kept encrypted in your vault, without the screenshots.')}</p>
    <ul className="list">{list.map(c => <li key={c.id}><MessageSquare size={16} /><div><b>{c.title}</b><small>{c.where || L('Terminal local o conexión eliminada', 'Local terminal or deleted connection')} · {when(c.updatedAt)} · {c.count / 2} {L('preguntas', 'questions')}</small></div>
      <button type="button" onClick={() => { call('ai:chat', c.id).then(read, fail); }}>{L('Ver', 'See')}</button><button type="button" onClick={act(async () => { const t = await ask(L('Cambiar nombre', 'Rename'), L('Nombre', 'Name'), c.title); if (t) await call('ai:rename', c.id, t); })}>{L('Renombrar', 'Rename')}</button><IconBtn label={L('Borrar', 'Delete')} onClick={drop([c.id], c.title)}><Trash2 size={14} /></IconBtn></li>)}</ul>
    {list.length ? <div className="row"><button type="button" onClick={drop(list.map(c => c.id), L(`${list.length} conversaciones`, `${list.length} conversations`))}>{L('Borrar todas', 'Delete all')}</button></div> : <p className="none">{L('Todavía no hay conversaciones.', 'There are no conversations yet.')}</p>}</>;
}

function ProjectDialog({ p, back }: { p: AiProject; back: () => void }) {
  const doc = useStore(s => s.doc!), [v, setV] = useState(p), [q, setQ] = useState(''), [see, setSee] = useState<{ name: string; text: string } | null>(null), file = useRef<HTMLInputElement>(null), saved = doc.projects.some(x => x.id === p.id);
  const up = (x: Partial<AiProject>) => setV(o => ({ ...o, ...x }));
  const rows = useMemo(() => {
    const out: { id: string; d: number }[] = [], walk = (parent: string | null, d: number) => { for (const i of doc.items.filter(x => x.parentId === parent).sort((a, b) => Number(b.kind === 'folder') - Number(a.kind === 'folder') || a.order - b.order)) { out.push({ id: i.id, d }); if (i.kind === 'folder') walk(i.id, d + 1); } };
    walk(null, 0);
    return out.map(r => ({ d: r.d, i: doc.items.find(x => x.id === r.id)! })).filter(r => !q.trim() || r.i.name.toLowerCase().includes(q.trim().toLowerCase()));
  }, [doc.items, q]);
  const add = async (l: FileList | null) => {
    for (const f of l ?? []) {
      if (f.size > 800000) { toast(L(`${f.name} es muy grande para una fuente.`, `${f.name} is too large for a source.`), 'error'); continue; }
      try { const text = new TextDecoder('utf-8', { fatal: true }).decode(await f.arrayBuffer()); if (text.includes('\0')) throw new Error('binary'); setV(o => ({ ...o, sources: [...o.sources, { id: uid(), name: f.name, text, size: text.length, on: true }] })); }
      catch { toast(L(`${f.name} no es un archivo de texto.`, `${f.name} is not a text file.`), 'error'); }
    }
    if (file.current) file.current.value = '';
  };
  const cost = Math.ceil((v.notes.length + v.sources.filter(s => s.on).reduce((a, s) => a + s.size, 0)) / 3.6);
  if (see) return <Dialog title={see.name} size="full" onClose={() => setSee(null)}><pre className="notes whole">{see.text}</pre></Dialog>;
  return <Dialog title={saved ? p.name : L('Proyecto nuevo', 'New project')} size="wide tall" onClose={back} onSubmit={() => { if (v.name.trim()) call('ai:saveProject', v).then(d => { setDoc(d); back(); }, fail); }}
    foot={<>{saved && <button type="button" className="danger" onClick={act(async () => { if (await confirm(L(`¿Borrar "${p.name}"?`, `Delete "${p.name}"?`), L('Se borran sus notas, fuentes y conversaciones. Las conexiones se quedan.', 'Its notes, sources and conversations are deleted. The connections stay.'), L('Borrar', 'Delete'), true)) { setDoc(await call('ai:deleteProject', p.id)); back(); } })}>{L('Borrar', 'Delete')}</button>}<i /><button type="button" onClick={back}>{L('Cancelar', 'Cancel')}</button><button className="primary" disabled={!v.name.trim()}>{L('Guardar', 'Save')}</button></>}>
    <Field label={L('Nombre', 'Name')}><input autoFocus value={v.name} onChange={e => up({ name: e.target.value })} /></Field>
    <Field label={L('Notas e instrucciones', 'Notes and instructions')} hint={L('Van con cada pregunta: qué es cada equipo, versiones, qué no tocar.', 'They go with every question: what each computer is, versions, what not to touch.')}><textarea rows={5} value={v.notes} onChange={e => up({ notes: e.target.value })} /></Field>
    <h3>{L('Fuentes', 'Sources')}</h3>
    <p className="lead">{L('Documentos de texto que la IA debe conocer. Las encendidas van con cada pregunta, así que deja encendidas solo las que hagan falta.', 'Text documents the AI should know. The ones turned on go with every question, so leave on only the ones you need.')} {cost > 0 && L(`Ahora suman unos ${cost.toLocaleString()} tokens.`, `Now they add about ${cost.toLocaleString()} tokens.`)}</p>
    <ul className="list">{v.sources.map(s => <li key={s.id}><Check label={s.name} hint={bytes(s.size)} value={s.on} onChange={on => up({ sources: v.sources.map(x => x.id === s.id ? { ...x, on } : x) })} /><i /><button type="button" onClick={act(async () => setSee({ name: s.name, text: s.text ?? await call('ai:source', p.id, s.id) }))}><FileText size={13} />{L('Ver', 'See')}</button><IconBtn label={L('Quitar', 'Remove')} onClick={() => up({ sources: v.sources.filter(x => x.id !== s.id) })}><Trash2 size={14} /></IconBtn></li>)}</ul>
    <div className="row"><input ref={file} type="file" multiple hidden onChange={e => void add(e.target.files)} /><button type="button" onClick={() => file.current?.click()}><Plus size={14} />{L('Agregar archivo de texto', 'Add a text file')}</button></div>
    <h3>{L('Conexiones', 'Connections')}</h3><p className="lead">{L('Una carpeta incluye todo lo que contiene. Cada conexión está en un solo proyecto. Esto no da permiso: se da en cada conexión.', 'A folder includes everything inside. Each connection is in a single project. This gives no permission: that is given in each connection.')}</p>
    <input value={q} placeholder={L('Filtrar', 'Filter')} aria-label={L('Filtrar conexiones', 'Filter connections')} onChange={e => setQ(e.target.value)} />
    <div className="pick">{rows.map(({ i, d }) => { const other = doc.projects.find(x => x.id !== p.id && x.items.includes(i.id)); return <label key={i.id} style={{ paddingLeft: q ? 0 : d * 16 }}><input type="checkbox" checked={v.items.includes(i.id)} onChange={e => up({ items: e.target.checked ? [...v.items, i.id] : v.items.filter(x => x !== i.id) })} />{i.kind === 'folder' ? <Folder size={14} className="dir" /> : <ProtoIcon p={i.protocol} size={14} />}<span>{i.name}</span>{other && <small>{L(`ahora en ${other.name}`, `now in ${other.name}`)}</small>}</label>; })}</div>
  </Dialog>;
}

/** The page of the settings about the AI. */
export function AiSettings() {
  const ai = useStore(s => s.doc!.ai), [p, setP] = useState<AiProvider>(ai.provider), [key, setKey] = useState<string>(), [url, setUrl] = useState(ai.localUrl), [list, setList] = useState<Partial<Record<AiProvider, { id: string; name: string }[]>>>({}), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const save = (c: Parameters<typeof put>[0]) => put(c).catch(fail);
  const load = async () => { setBusy(true); setErr(''); try { if (key !== undefined) { await put({ keys: { [p]: key } }); setKey(undefined); } if (p === 'local' && url !== ai.localUrl) await put({ localUrl: url }); const l = await call('ai:models', p); setList(o => ({ ...o, [p]: l })); const cur = get().doc!.ai.models[p]; if (p === 'local' && l[0] && !l.some(m => m.id === cur)) await put({ models: { local: l[0].id } }); toast(L(`Funciona: ${l.length} modelos`, `It works: ${l.length} models`)); } catch (e) { setErr(explain(e)); } finally { setBusy(false); } };
  const models = list[p] ?? [], month = new Date().toISOString().slice(0, 7);
  return <><p className="lead">{L('Copiar para tu chat no necesita nada de esto. Para preguntar dentro de la aplicación se usa una clave de API, que se paga por uso y aparte de cualquier suscripción.', 'Copying for your chat needs none of this. To ask inside the app you use an API key, which is paid by use and apart from any subscription.')}</p>
    <div className="tabsrow">{PROVIDERS.map(k => <button type="button" key={k} className={p === k ? 'on' : ''} onClick={() => { setP(k); setKey(undefined); setErr(''); }}>{aiName(k)}</button>)}</div>
    <div className="grid">
      {p === 'local' && <Field label={L('Dirección compatible con OpenAI', 'OpenAI compatible address')} wide hint={L('Ollama usa http://127.0.0.1:11434/v1 y LM Studio http://127.0.0.1:1234/v1. Sin https solo se acepta en este equipo o tu red.', 'Ollama uses http://127.0.0.1:11434/v1 and LM Studio http://127.0.0.1:1234/v1. Without https only this computer or your network is accepted.')}><input value={url} spellCheck={false} onChange={e => setUrl(e.target.value)} onBlur={() => { if (url !== ai.localUrl) void save({ localUrl: url }); }} /></Field>}
      <Field label={p === 'local' ? L('Clave (si la pide)', 'Key (if it asks for one)') : L('Clave de API', 'API key')} wide hint={p === 'claude' ? L('Se crea en platform.claude.com. Anthropic no entrena con lo que envías por la API, salvo que lo autorices.', 'Created at platform.claude.com. Anthropic does not train on what you send through the API unless you allow it.') : p === 'openai' ? L('Se crea en platform.openai.com y se paga aparte de ChatGPT Plus. OpenAI no entrena con lo que envías por la API, salvo que lo autorices, y guarda registros de abuso hasta 30 días.', 'Created at platform.openai.com and paid apart from ChatGPT Plus. OpenAI does not train on what you send through the API unless you allow it, and keeps abuse logs for up to 30 days.') : p === 'gemini' ? L('Se crea en aistudio.google.com. Usa un proyecto con facturación: en el nivel gratuito Google puede usar lo que envías y revisarlo personas.', 'Created at aistudio.google.com. Use a project with billing: on the free tier Google may use what you send and people may review it.') : undefined}><div className="row"><Secret value={key} saved={ai.has?.[p]} onChange={setKey} />{ai.has?.[p] && <button type="button" onClick={() => void save({ keys: { [p]: '' } })}>{L('Quitar', 'Remove')}</button>}</div></Field>
      <Field label={L('Modelo', 'Model')} wide hint={p === 'claude' ? L('Haiku es el más barato y basta para lo de cada día. Los modelos Opus 5.6 y Fable exigen que Anthropic guarde lo enviado 30 días. Si un modelo rechaza una pregunta, otro de Anthropic puede contestarla.', 'Haiku is the cheapest and enough for daily work. Opus 5.6 and Fable models require Anthropic to keep what is sent for 30 days. If a model declines a question, another Anthropic one may answer it.') : undefined}><input list="ai-models" key={`${p}${ai.models[p]}`} defaultValue={ai.models[p]} spellCheck={false} onBlur={e => { const m = e.target.value.trim(); if (m !== ai.models[p]) void save({ models: { [p]: m } }); }} /><datalist id="ai-models">{models.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</datalist></Field>
    </div>
    <div className="row"><button type="button" className="primary" disabled={busy || (p !== 'local' && !key && !ai.has?.[p])} onClick={() => void load()}>{busy ? L('Probando', 'Testing') : L('Guardar y probar', 'Save and test')}</button>{err && <span className="err" role="alert">{err}</span>}</div>
    <div className="grid"><Field label={L('Tope mensual en dólares', 'Monthly cap in dollars')} hint={L(`Este mes: ${usd(ai.spent.month === month ? ai.spent.usd : 0)}, calculado aquí. 0 quita el tope. Pon también un límite en tu cuenta del servicio.`, `This month: ${usd(ai.spent.month === month ? ai.spent.usd : 0)}, worked out here. 0 removes the cap. Set a limit in your account of the service too.`)}><input type="number" min={0} step={1} key={ai.cap} defaultValue={ai.cap} onBlur={e => { const n = Number(e.target.value); if (n >= 0 && n !== ai.cap) void save({ cap: n }); }} /></Field>
      <Check label={L('Permitir en la terminal local', 'Allow in the local terminal')} value={ai.terminal} onChange={terminal => void save({ terminal })} /></div>
    <LinkSettings /></>;
}
const put = async (c: Partial<Pick<AiConfig, 'provider' | 'localUrl' | 'terminal' | 'cap' | 'keys'>> & { models?: Partial<AiConfig['models']> }): Promise<void> => { setDoc(await call('ai:save', c)); };
