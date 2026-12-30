import { useEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { ClipboardCopy, Copy, Eye, FileText, Image as Picture, LoaderCircle, MessageSquarePlus, ScanEye, Settings, SquareTerminal, X } from 'lucide-react';
import { uid, type AiAsk, type AiChat, type AiChatInfo, type AiMessage, type AiPlace, type AiPreview, type AiProvider } from '../../shared/types.ts';
import { call, explain, L, when } from '../bridge.ts';
import { act, attachAi, draft, eyes, fail, get, NO_DRAFT, open, set, setDoc, toast, useStore, type AiDraft, type AiImage } from '../store.ts';
import { Dialog, IconBtn } from '../ui/kit.tsx';
import { DrivePanel, drivable } from './DrivePanel.tsx';
import { fromCanvas } from './look.tsx';

export const PROVIDERS: AiProvider[] = ['claude', 'openai', 'gemini', 'local'];
/** Chats the person may already use. They open empty: what was copied is pasted by hand. */
const CHATS: [string, string][] = [['Claude', 'https://claude.ai/new'], ['ChatGPT', 'https://chatgpt.com/'], ['Gemini', 'https://gemini.google.com/app'], ['Copilot', 'https://copilot.microsoft.com/']];
export const aiName = (p: AiProvider): string => p === 'local' ? L('Modelo local', 'Local model') : p === 'claude' ? 'Claude' : p === 'openai' ? 'ChatGPT' : 'Gemini';
export const usd = (n: number | undefined): string => n === undefined ? L('costo desconocido', 'unknown cost') : n === 0 ? L('sin costo', 'no cost') : n < 0.0001 ? '< US$0.0001' : `US$${n.toFixed(n < 0.1 ? 4 : 2)}`;
const amount = (n: number): string => n < 1000 ? String(n) : `${(n / 1000).toFixed(n < 10000 ? 1 : 0)}k`;
/** From here on each question of the conversation is worth a warning. */
const HEAVY = 8000;

export function AiPanel() {
  const on = useStore(s => s.ai), drive = useStore(s => s.drive), tab = useStore(s => s.tabs.find(t => t.id === s.slots[s.focus]));
  const [w, setW] = useState(() => Number(localStorage.getItem('ai-width')) || 380);
  if (!on) return null;
  const drag = (e: PointerEvent<HTMLDivElement>) => {
    const el = e.currentTarget, x0 = e.clientX, w0 = w; let last = w;
    el.setPointerCapture(e.pointerId);
    el.onpointermove = m => { last = Math.max(290, Math.min(innerWidth * 0.6, w0 + x0 - m.clientX)); setW(last); };
    el.onpointerup = () => { el.onpointermove = el.onpointerup = null; localStorage.setItem('ai-width', String(Math.round(last))); };
  };
  return <aside className="ai" style={{ width: w }} aria-label={L('Panel de IA', 'AI panel')}><div className="grip" onPointerDown={drag} />
    <header>{drivable(tab) ? <div className="seg" role="tablist"><button type="button" role="tab" aria-selected={!drive} onClick={() => set({ drive: false })}>{L('Preguntar', 'Ask')}</button><button type="button" role="tab" aria-selected={drive} onClick={() => set({ drive: true })}>{L('Controlar', 'Control')}</button></div> : <b>{L('Preguntar a la IA', 'Ask the AI')}</b>}<i /><IconBtn label={L('Conversaciones y proyectos', 'Conversations and projects')} onClick={() => open({ type: 'ai', page: 'chats' })}><FileText size={14} /></IconBtn><IconBtn label={L('Ajustes de la IA', 'AI settings')} onClick={() => open({ type: 'settings', page: 'ai' })}><Settings size={14} /></IconBtn><IconBtn label={L('Cerrar el panel', 'Close the panel')} onClick={() => set({ ai: false })}><X size={14} /></IconBtn></header>
    {tab && drive && drivable(tab) ? <DrivePanel key={tab.id} tab={tab} /> : tab ? <Talk key={tab.item.id} item={tab.item.id} tab={tab.id} name={tab.item.name} /> : <p className="none">{L('Abre una sesión para preguntar sobre ella.', 'Open a session to ask about it.')}</p>}
  </aside>;
}

function Talk({ item, tab, name }: { item: string; tab: string; name: string }) {
  const doc = useStore(s => s.doc!), d = useStore(s => s.drafts[item]) ?? NO_DRAFT, saved = doc.items.find(i => i.id === item);
  const [place, setPlace] = useState<AiPlace | null>(null), [chat, setChat] = useState<AiChat | null>(null), [way, setWay] = useState<AiProvider | 'copy'>(() => { const p = doc.ai.provider; return p === 'local' ? doc.ai.models.local ? p : 'copy' : doc.ai.has?.[p] ? p : 'copy'; });
  const [pre, setPre] = useState<AiPreview | null>(null), [why, setWhy] = useState(''), [all, setAll] = useState(false), [cover, setCover] = useState(false), end = useRef<HTMLDivElement>(null);
  const up = (p: Partial<AiDraft>) => draft(item, p);
  const ready = (p: AiProvider) => p === 'local' ? !!doc.ai.models.local : !!doc.ai.has?.[p];

  useEffect(() => { let off = false; call('ai:place', item).then(p => { if (!off) setPlace(p); }, fail); return () => { off = true; }; }, [item, doc]);
  const chosen = d.chat === undefined && place && !place.chats.length ? null : d.chat;
  const known = chosen ? place?.chats.find(c => c.id === chosen) : undefined;
  useEffect(() => {
    if (!chosen) { setChat(null); return; }
    let off = false;
    call('ai:chat', chosen).then(c => { if (!off) setChat(c); }, () => { if (!off) { setChat(null); draft(item, { chat: undefined }); } });
    return () => { off = true; };
  }, [chosen, known?.updatedAt]);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [chat, d.live, d.asked]);

  const query = (whole: boolean): AiAsk => ({ itemId: item, chatId: chosen ?? undefined, question: d.question, attach: d.attach, ...(d.image ? { image: whole ? d.image.data : new Uint8Array(1), imageType: d.image.type } : {}), provider: way === 'copy' ? doc.ai.provider : way });
  useEffect(() => {
    if (way === 'copy' || place?.allowed !== 'yes' || chosen === undefined) { setPre(null); setWhy(''); return; }
    let off = false;
    const t = setTimeout(() => { call('ai:preview', query(false)).then(p => { if (!off) { setPre(p); setWhy(''); } }, (e: unknown) => { if (!off) { setPre(null); setWhy(explain(e)); } }); }, 250);
    return () => { off = true; clearTimeout(t); };
  }, [way, place, chosen, d.question, d.attach, d.image, doc.ai, chat]);

  if (!place) return null;
  if (place.allowed !== 'yes') return <Closed place={place} name={name} allow={act(async () => {
    if (item === 'local') setDoc(await call('ai:save', { terminal: true })); else if (saved) setDoc(await call('doc:saveItems', [{ ...saved, options: { ...saved.options, ai: true } }]));
  })} />;

  const look = act(async () => { const x = await eyes.get(tab)?.look?.(); if (!x?.text && !x?.image) toast(L('No hay nada que leer en esta sesión.', 'There is nothing to read in this session.'), 'error'); else await attachAi(item, x); });
  const send = async () => {
    if (!d.question.trim() || d.run || way === 'copy' || chosen === undefined) return;
    const run = uid(), q = query(true), was = d;
    up({ run, asked: d.question, live: '', error: undefined, question: '', attach: [], image: undefined, masked: 0 });
    try {
      const c = await call('ai:ask', run, q);
      setChat(c); up({ run: undefined, asked: undefined, live: '', chat: c.id });
    } catch (e) {
      if (!get().doc) return;
      const now = get().drafts[item] ?? NO_DRAFT, stopped = e instanceof Error && e.message === 'CANCELLED';
      // The question comes back to be tried again, unless another one was started meanwhile.
      up({ run: undefined, asked: undefined, live: '', error: stopped ? undefined : explain(e), ...(now.question ? {} : { question: was.question, attach: was.attach, image: was.image, masked: was.masked }) });
    }
  };
  const copy = act(async () => {
    const r = await call('ai:copy', { ...query(true), image: undefined });
    toast(r.count ? L(`Copiado, con ${r.count} claves tapadas. Pégalo en tu chat.`, `Copied, with ${r.count} secrets hidden. Paste it in your chat.`) : L('Copiado. Pégalo en tu chat.', 'Copied. Paste it in your chat.'));
  });
  const copyImage = act(async () => {
    const m = await createImageBitmap(new Blob([d.image!.data as Uint8Array<ArrayBuffer>])), c = document.createElement('canvas'); c.width = m.width; c.height = m.height; c.getContext('2d')!.drawImage(m, 0, 0);
    const png = await new Promise<Blob | null>(ok => c.toBlob(ok, 'image/png'));
    await call('ai:copy', { ...query(true), image: new Uint8Array(await png!.arrayBuffer()), imageType: 'image/png' }); toast(L('Captura copiada', 'Screenshot copied'));
  });
  const project = doc.projects.find(p => p.id === place.project), insert = eyes.get(tab)?.insert, total = pre ? pre.tokens.rules + pre.tokens.chat + pre.tokens.now : 0, cap = doc.ai.cap, month = new Date().toISOString().slice(0, 7), spent = doc.ai.spent.month === month ? doc.ai.spent.usd : 0;

  return <>
    <div className="who">{project ? <button type="button" className="link" onClick={() => open({ type: 'ai', page: 'projects', project: project.id })}>{L('Proyecto', 'Project')}: {project.name}{project.sources.some(s => s.on) ? ` · ${project.sources.filter(s => s.on).length} ${L('fuentes', 'sources')}` : ''}</button> : item !== 'local' && <button type="button" className="link" onClick={() => open({ type: 'ai', page: 'projects' })}>{L('Sin proyecto', 'No project')}</button>}
      {way !== 'copy' && place.chats.length > 0 && chosen !== undefined && <select aria-label={L('Conversación', 'Conversation')} disabled={!!d.run} value={chosen ?? ''} onChange={e => up({ chat: e.target.value || null, error: undefined })}><option value="">{L('Conversación nueva', 'New conversation')}</option>{place.chats.map(c => <option key={c.id} value={c.id}>{c.title}</option>)}</select>}</div>
    <div className="talk">
      {way !== 'copy' && chosen === undefined && <Choose chats={place.chats} pick={c => up({ chat: c })} />}
      {way === 'copy' && !d.attach.length && !d.image && <div className="tip"><ClipboardCopy size={20} /><p>{L('Agrega lo que ves en la sesión, escribe tu pregunta y cópialo. Después lo pegas en el chat que ya usas, como Claude, ChatGPT, Gemini o Copilot, sin costo extra.', 'Add what you see in the session, write your question and copy it. Then paste it in the chat you already use, such as Claude, ChatGPT, Gemini or Copilot, at no extra cost.')}</p></div>}
      {way !== 'copy' && chat && <>{chat.summary && <details className="msg sum"><summary>{L('Resumen de lo anterior', 'Summary of the earlier part')}</summary><p>{chat.summary}</p></details>}{chat.messages.map((m, i) => <Message key={i} m={m} insert={insert} />)}</>}
      {d.asked && <div className="msg user"><p>{d.asked}</p></div>}
      {d.run && <div className="msg" aria-live="polite">{d.live ? <Rich text={d.live} /> : <p className="wait"><LoaderCircle size={14} className="spin" />{L('Pensando', 'Thinking')}</p>}</div>}
      {d.error && <p className="err" role="alert">{d.error}</p>}
      <div ref={end} />
    </div>
    {(way === 'copy' || chosen !== undefined) && <form className="ask" onSubmit={e => { e.preventDefault(); void send(); }}>
      {way !== 'copy' && chosen && pre && pre.tokens.chat > HEAVY && <p className="hint">{L(`Esta conversación ya es larga: cada pregunta vuelve a enviar unos ${amount(pre.tokens.chat)} tokens.`, `This conversation is long: each question sends about ${amount(pre.tokens.chat)} tokens again.`)} <button type="button" className="link" onClick={() => up({ chat: null })}>{L('Empezar otra', 'Start another')}</button></p>}
      {d.attach.map((a, i) => <details key={a.label} className="att" open={d.attach.length === 1}><summary>{a.kind === 'file' ? <FileText size={13} /> : <SquareTerminal size={13} />}<span title={a.label}>{a.label}</span><small>{a.text.split('\n').length === 1 ? L('1 línea', '1 line') : `${a.text.split('\n').length} ${L('líneas', 'lines')}`}</small><IconBtn label={L('Quitar', 'Remove')} onClick={e => { e.preventDefault(); up({ attach: d.attach.filter((_x, k) => k !== i), masked: 0 }); }}><X size={12} /></IconBtn></summary>
        <textarea className="code" rows={7} spellCheck={false} aria-label={L('Texto que se comparte', 'Text that is shared')} value={a.text} onChange={e => up({ attach: d.attach.map((x, k) => k === i ? { ...x, text: e.target.value } : x) })} /></details>)}
      {d.image && <div className="shot"><button type="button" title={L('Ver y tapar partes', 'See it and cover parts')} onClick={() => setCover(true)}><img src={d.image.url} alt={L('Captura que se comparte', 'Screenshot that is shared')} /></button><small>{L('En una imagen no se pueden reconocer claves. Ábrela y tapa lo que no deba salir.', 'Secrets cannot be recognised in a picture. Open it and cover what must not leave.')}</small><IconBtn label={L('Quitar', 'Remove')} onClick={() => up({ image: undefined })}><X size={12} /></IconBtn></div>}
      {d.masked > 0 && <p className="hint ok">{L(`${d.masked} claves tapadas. Revisa el texto: ningún filtro las reconoce todas.`, `${d.masked} secrets hidden. Check the text: no filter recognises them all.`)}</p>}
      <textarea rows={3} value={d.question} placeholder={L(`Pregunta sobre ${name}`, `Ask about ${name}`)} aria-label={L('Pregunta', 'Question')} onChange={e => up({ question: e.target.value })} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && way !== 'copy') { e.preventDefault(); void send(); } }} />
      <div className="row"><IconBtn label={L('Agregar lo que se ve en la sesión', 'Add what the session shows')} onClick={look}><ScanEye size={15} /></IconBtn>
        <select aria-label={L('A dónde va', 'Where it goes')} value={way} disabled={!!d.run} onChange={e => { const v = e.target.value as typeof way; if (v !== 'copy') { if (!ready(v)) { open({ type: 'settings', page: 'ai' }); return; } call('ai:save', { provider: v }).then(setDoc, fail); } setWay(v); }}><option value="copy">{L('Copiar para mi chat', 'Copy for my chat')}</option>{PROVIDERS.map(p => <option key={p} value={p}>{aiName(p)}{ready(p) ? '' : L(' (configurar)', ' (set up)')}</option>)}</select><i />
        {way === 'copy' ? <>{d.image && <button type="button" onClick={copyImage}><Picture size={14} />{L('Copiar captura', 'Copy screenshot')}</button>}<button type="button" className="primary" disabled={!d.attach.length && !d.question.trim()} onClick={copy}><ClipboardCopy size={14} />{L('Copiar', 'Copy')}</button></>
          : d.run ? <button type="button" onClick={() => { call('ai:stop', d.run!).catch(fail); }}>{L('Detener', 'Stop')}</button> : <button className="primary" disabled={!d.question.trim() || !pre}>{L('Enviar', 'Send')}</button>}</div>
      {why && <p className="err">{why}</p>}
      {way === 'copy' && <p className="hint chats">{L('Abrir', 'Open')}: {CHATS.map(([n, u]) => <button type="button" key={n} className="link" onClick={() => { call('app:external', u).catch(fail); }}>{n}</button>)}</p>}
      {pre && <p className="hint">{L('Va a', 'Goes to')} <b>{pre.to}</b> · {pre.model} · {L('unos', 'about')} {amount(total)} tokens · {usd(pre.usd)} <button type="button" className="link" onClick={() => setAll(true)}><Eye size={12} /> {L('Ver todo lo que sale', 'See everything that leaves')}</button>
        {pre.before && <span className="warnline">{L(`Lo anterior se habló con ${aiName(pre.before)} y ahora también irá aquí.`, `The earlier part was with ${aiName(pre.before)} and will now go here too.`)}</span>}
        {pre.summary && <span className="warnline">{L('Primero se resumirá la parte antigua, para que cueste menos.', 'The old part will be summarised first, so it costs less.')}</span>}
        {total > 100000 && <span className="warnline">{L('Son muchos tokens. Apaga las fuentes que no necesites: algunos modelos cobran más a partir de 100,000.', 'That is a lot of tokens. Turn off the sources you do not need: some models charge more above 100,000.')}</span>}
        {way !== 'local' && cap > 0 && <span className={spent > cap * 0.8 ? 'warnline' : 'spent'}>{L('Este mes', 'This month')}: US${spent.toFixed(2)} {L('de', 'of')} US${cap.toFixed(2)}</span>}</p>}
    </form>}
    {all && pre && <Dialog title={L('Todo lo que sale', 'Everything that leaves')} size="full" onClose={() => setAll(false)}><p className="lead">{L(`Hacia ${pre.to}. Reglas, notas y fuentes: ${amount(pre.tokens.rules)} tokens. Conversación: ${amount(pre.tokens.chat)}. Esta pregunta: ${amount(pre.tokens.now)}.`, `To ${pre.to}. Rules, notes and sources: ${amount(pre.tokens.rules)} tokens. Conversation: ${amount(pre.tokens.chat)}. This question: ${amount(pre.tokens.now)}.`)}{pre.images > 0 && ` ${L('Además va la captura.', 'The screenshot goes too.')}`}</p><pre className="notes whole">{pre.text}</pre></Dialog>}
    {cover && d.image && <Cover image={d.image} close={() => setCover(false)} save={image => { up({ image }); setCover(false); }} />}
  </>;
}

function Choose({ chats, pick }: { chats: AiChatInfo[]; pick: (id: string | null) => void }) {
  const last = chats[0]!;
  return <div className="choose"><button type="button" className="card" onClick={() => pick(last.id)}><FileText size={18} /><span><b>{L('Continuar', 'Continue')}: {last.title}</b><small>{when(last.updatedAt)} · {L(`envía otra vez unos ${amount(last.tokens)} tokens`, `sends about ${amount(last.tokens)} tokens again`)}</small></span></button>
    <button type="button" className="card" onClick={() => pick(null)}><MessageSquarePlus size={18} /><span><b>{L('Conversación nueva', 'New conversation')}</b><small>{L('Sin lo hablado antes. Conserva notas y fuentes del proyecto.', 'Without what was said before. Keeps the notes and sources of the project.')}</small></span></button>
    {chats.length > 1 && <select aria-label={L('Otra conversación', 'Another conversation')} value="" onChange={e => pick(e.target.value)}><option value="">{L('Elegir otra anterior', 'Choose an earlier one')}</option>{chats.slice(1).map(c => <option key={c.id} value={c.id}>{c.title} · {when(c.updatedAt)}</option>)}</select>}</div>;
}

function Closed({ place, name, allow }: { place: AiPlace; name: string; allow: () => void }) {
  if (place.allowed === 'banned') return <div className="tip"><h3>{L('La IA está prohibida aquí', 'The AI is forbidden here')}</h3><p>{L(`Lo decidió "${place.by}". Se cambia al editar esa carpeta o conexión, en Detalles.`, `"${place.by}" says so. It can be changed by editing that folder or connection, under Details.`)}</p></div>;
  if (place.allowed === 'unsaved') return <div className="tip"><h3>{L('Guarda la conexión primero', 'Save the connection first')}</h3><p>{L('El permiso para usar la IA se guarda en cada conexión. Usa "Guardar conexión" en el menú de la pestaña.', 'The permission to use the AI is kept in each connection. Use "Save connection" in the menu of the tab.')}</p></div>;
  return <div className="tip"><h3>{L(`¿Permitir la IA en "${name}"?`, `Allow the AI in "${name}"?`)}</h3><p>{L('Podrás compartir lo que elijas de esta sesión. Nada sale hasta que tú lo copies o lo envíes, y antes ves el texto exacto.', 'You will be able to share what you choose from this session. Nothing leaves until you copy or send it, and you see the exact text first.')}</p><p>{L('Si el equipo es de un cliente, confirma que lo permite.', 'If the computer belongs to a client, make sure they allow it.')}</p><button type="button" className="primary" onClick={allow}>{L('Permitir en esta conexión', 'Allow in this connection')}</button></div>;
}

export function Message({ m, insert }: { m: AiMessage; insert?: (t: string) => Promise<unknown> }) {
  if (m.role === 'user') return <div className="msg user"><p>{m.text}</p>{m.attach?.map((a, i) => <details key={i}><summary>{a.label}</summary><pre>{a.text}</pre></details>)}{m.picture && <small><Picture size={12} /> {L('Con captura (no se guarda)', 'With a screenshot (not saved)')}</small>}</div>;
  return <div className="msg"><Rich text={m.text} insert={insert} />{m.end && <small className="bad">{m.end === 'stopped' ? L('Detenida por ti', 'Stopped by you') : m.end === 'length' ? L('Se cortó por larga', 'Cut because of its length') : L('El servicio no quiso seguir', 'The service declined to go on')}</small>}<small>{m.model}{m.usd !== undefined && ` · ${usd(m.usd)}`}</small></div>;
}

/** Shows an answer without links or pictures: an answer could be steered by what a remote computer printed. */
export function Rich({ text, insert }: { text: string; insert?: (t: string) => Promise<unknown> }) {
  const parts = useMemo(() => {
    const out: { code: boolean; text: string }[] = []; let cur: string[] = [], fence = '';
    const flush = (code: boolean) => { const t = cur.join('\n'); if (t.trim()) out.push({ code, text: code ? t.replace(/\s+$/, '') : t }); cur = []; };
    for (const l of text.split('\n')) {
      const m = /^\s*(`{3,}|~{3,})/.exec(l);
      if (!fence && m) { flush(false); fence = m[1]!; } else if (fence && m && l.trim() === m[1] && m[1]!.length >= fence.length) { flush(true); fence = ''; } else cur.push(l);
    }
    flush(!!fence);
    return out;
  }, [text]);
  return <div className="rich">{parts.map((p, i) => p.code ? <div key={i} className="cmd"><pre>{p.text}</pre><div>{insert && <button type="button" className="small" title={L('Lo escribe en la terminal sin ejecutarlo', 'Types it in the terminal without running it')} onClick={act(() => insert(p.text))}>{L('Escribir en la terminal', 'Type in the terminal')}</button>}<IconBtn label={L('Copiar', 'Copy')} onClick={() => { call('clip:write', p.text).then(() => toast(L('Copiado', 'Copied')), fail); }}><Copy size={13} /></IconBtn></div></div>
    : <Prose key={i} text={p.text} />)}</div>;
}
const inline = (s: string): ReactNode[] => s.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/).map((x, i) => i % 2 ? x[0] === '`' ? <code key={i}>{x.slice(1, -1)}</code> : <b key={i}>{x.slice(2, -2)}</b> : x);
const Prose = ({ text }: { text: string }) => <>{text.split('\n').map((l, i) => { const h = /^#{1,6}\s+(.*)/.exec(l), li = /^(\s*)(?:[-*]|(\d+)[.)])\s+(.*)/.exec(l); return h ? <h4 key={i}>{inline(h[1]!)}</h4> : li ? <p key={i} className="li" style={{ marginLeft: Math.min(4, li[1]!.length / 2) * 12 }}><span>{li[2] ? `${li[2]}.` : '•'}</span><span>{inline(li[3]!)}</span></p> : l.trim() ? <p key={i}>{inline(l)}</p> : null; })}</>;

/** Paints over what must not leave. What is covered is gone from the picture, not hidden under it. */
export function Cover({ image, close, save }: { image: AiImage; close: () => void; save: (i: AiImage) => void }) {
  const c = useRef<HTMLCanvasElement>(null), [n, setN] = useState(0), from = useRef<{ x: number; y: number; back: ImageData } | null>(null);
  const reset = () => { const m = new Image(); m.onload = () => { const k = c.current; if (k) { k.width = m.width; k.height = m.height; k.getContext('2d')!.drawImage(m, 0, 0); setN(0); } }; m.src = image.url; };
  useEffect(reset, [image]);
  const at = (e: PointerEvent) => { const k = c.current!, r = k.getBoundingClientRect(); return { x: (e.clientX - r.left) * k.width / r.width, y: (e.clientY - r.top) * k.height / r.height }; };
  return <Dialog title={L('Tapar partes de la captura', 'Cover parts of the screenshot')} size="full" onClose={close} foot={<><button type="button" disabled={!n} onClick={reset}>{L('Empezar de nuevo', 'Start over')}</button><i /><button type="button" onClick={close}>{L('Cancelar', 'Cancel')}</button><button type="button" className="primary" onClick={act(async () => save(await fromCanvas(c.current!)))}>{L('Usar esta', 'Use this one')}</button></>}>
    <p className="lead">{L('Arrastra sobre claves, nombres o datos de clientes para taparlos.', 'Drag over keys, names or client data to cover them.')}</p>
    <div className="cloak"><canvas ref={c} onPointerDown={e => { const k = c.current!; e.currentTarget.setPointerCapture(e.pointerId); from.current = { ...at(e), back: k.getContext('2d')!.getImageData(0, 0, k.width, k.height) }; }}
      onPointerMove={e => { const f = from.current; if (!f) return; const g = c.current!.getContext('2d')!, p = at(e); g.putImageData(f.back, 0, 0); g.fillStyle = '#000'; g.fillRect(Math.min(f.x, p.x), Math.min(f.y, p.y), Math.abs(p.x - f.x), Math.abs(p.y - f.y)); }} onPointerUp={() => { if (from.current) { from.current = null; setN(n + 1); } }} /></div>
  </Dialog>;
}
