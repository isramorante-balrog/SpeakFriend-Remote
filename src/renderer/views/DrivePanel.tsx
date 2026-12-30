import { useEffect, useRef, useState } from 'react';
import { Check as Yes, Hand, LoaderCircle, MousePointerClick, Pause, Play, Square, X } from 'lucide-react';
import { uid, type AiPlace, type DriveAsk, type DriveCall, type DriveLine, type DriveStart, type DriveView } from '../../shared/types.ts';
import { call, explain, L } from '../bridge.ts';
import { act, eyes, fail, forgetPilot, get, open, pausePilot, set, setDoc, show, touched, useStore, type Tab } from '../store.ts';
import { IconBtn } from '../ui/kit.tsx';
import { fit } from './drive.ts';
import { Rich, usd } from './AiPanel.tsx';

export const drivable = (t: Tab | undefined): boolean => t?.as === 'rdp' || t?.as === 'vnc';
export const appName = (who: string): string => who === 'claude-ai' ? 'Claude Desktop' : /^codex/i.test(who) ? 'ChatGPT / Codex' : who || L('Otra aplicación', 'Another app');
const MODELS: [string, string, () => string][] = [['claude-haiku-5-5', 'Haiku 5.5', () => L('el más barato', 'the cheapest')], ['claude-sonnet-5-6', 'Sonnet 5.6', () => L('equilibrado', 'balanced')], ['claude-opus-5-6', 'Opus 5.6', () => L('el más capaz', 'the most capable')]];

const cut = (s: string, n = 90): string => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n)}…` : t; };
/** One action, in words. */
export function describe(c: DriveCall): string {
  const i = c.input, at = i.coordinate ? ` (${i.coordinate.join(', ')})` : '', mod = i.text ? `${i.text} + ` : '';
  const click: Record<string, string> = { left_click: L('clic', 'click'), right_click: L('clic derecho', 'right click'), middle_click: L('clic central', 'middle click'), double_click: L('doble clic', 'double click'), triple_click: L('triple clic', 'triple click') };
  if (click[c.name]) return `${mod}${click[c.name]}${at}`;
  switch (c.name) {
    case 'type': return `${L('Escribir', 'Type')}: ${cut(i.text ?? '', 400)}`;
    case 'key': return `${L('Tecla', 'Key')} ${i.text ?? ''}${(i.repeat ?? 1) > 1 ? ` ×${i.repeat}` : ''}`;
    case 'hold_key': return `${L('Mantener', 'Hold')} ${i.text ?? ''} ${i.duration ?? 1} s`;
    case 'scroll': return `${L('Desplazar', 'Scroll')} ${({ up: L('arriba', 'up'), down: L('abajo', 'down'), left: L('izquierda', 'left'), right: L('derecha', 'right') })[i.scroll_direction ?? 'down']}`;
    case 'left_click_drag': return `${L('Arrastrar', 'Drag')} (${(i.start_coordinate ?? []).join(', ')}) → (${(i.coordinate ?? []).join(', ')})`;
    case 'mouse_move': return `${L('Mover el puntero', 'Move the pointer')}${at}`;
    case 'left_mouse_down': return L('Pulsar el botón', 'Press the button');
    case 'left_mouse_up': return L('Soltar el botón', 'Release the button');
    case 'wait': return `${L('Esperar', 'Wait')} ${i.duration ?? 1} s`;
    case 'zoom': return L('Mirar de cerca', 'Look closer');
    case 'screenshot': return L('Mirar la pantalla', 'Look at the screen');
    case 'cursor_position': return L('Ver dónde está el puntero', 'See where the pointer is');
    case 'put_clipboard': return L('Poner un texto en el portapapeles remoto', 'Put a text on the remote clipboard');
    case 'read_clipboard': return L('Leer lo copiado en el equipo remoto', 'Read what was copied on the remote computer');
    default: return c.name;
  }
}

/** Where the clicks that wait for a yes would land: numbers alone say little to a person. */
function Marks({ tab, calls }: { tab: string; calls: DriveCall[] }) {
  const el = useRef<HTMLDivElement>(null), [at, setAt] = useState<{ n: number; x: number; y: number }[]>([]);
  useEffect(() => {
    const c = eyes.get(tab)?.hands?.()?.canvas(), d = el.current?.closest('.desk');
    if (!c || !d) return;
    const put = () => { const r = c.getBoundingClientRect(), o = d.getBoundingClientRect(), s = fit(c.width, c.height); setAt(calls.flatMap((x, i) => [x.input.start_coordinate, x.input.coordinate].flatMap(p => p ? [{ n: i + 1, x: r.left - o.left + d.scrollLeft + p[0] * r.width / s.w, y: r.top - o.top + d.scrollTop + p[1] * r.height / s.h }] : []))); };
    put();
    const ro = new ResizeObserver(put); ro.observe(c); ro.observe(d);
    return () => ro.disconnect();
  }, [tab, calls]);
  return <div ref={el} aria-hidden>{at.map((m, i) => <span key={i} className="mark" style={{ left: m.x, top: m.y }}><b>{m.n}</b></span>)}</div>;
}

/** The frame around the desktop while Claude uses it. Touching the desktop pauses it at once. */
export function DriveVeil({ tab }: { tab: Tab }) {
  const p = useStore(s => s.pilots[tab.id]), bar = useRef<HTMLDivElement>(null), v = p?.view, live = v?.status === 'working' || v?.status === 'waiting';
  useEffect(() => {
    const desk = bar.current?.closest('.desk');
    if (!live || !desk) return;
    const stop = (e: Event) => {
      const now = get().pilots[tab.id]?.view;
      if (!now || (e.target as Element).closest('.driving,.deskbar')) return;
      if (now.status === 'waiting') { if (e.type === 'pointerdown' || e.type === 'keydown') pausePilot(tab.id, true); return; }
      if (now.status !== 'working' || now.paused) return;
      // The app keeps its own shortcuts.
      if (e instanceof KeyboardEvent && e.ctrlKey && (e.code === 'Tab' || e.shiftKey)) return;
      e.preventDefault(); e.stopImmediatePropagation();
      if (e.type === 'pointerdown' || e.type === 'keydown' || e.type === 'wheel') { touched.add(tab.id); pausePilot(tab.id, true); }
    };
    const all = ['pointerdown', 'pointerup', 'pointermove', 'mousedown', 'mouseup', 'mousemove', 'click', 'contextmenu', 'wheel', 'keydown', 'keyup', 'touchstart'];
    for (const n of all) desk.addEventListener(n, stop, { capture: true, passive: false });
    return () => { for (const n of all) desk.removeEventListener(n, stop, { capture: true }); };
  }, [live, tab.id]);
  if (!p || !v || !live) return null;
  const who = v.who ? appName(v.who) : 'Claude', see = () => { show(tab.id); set({ ai: true, drive: true }); };
  return <><div className={`frame ${v.paused ? 'paused' : v.status}`} aria-hidden />{v.ask?.calls && <Marks tab={tab.id} calls={v.ask.calls} />}<div className="driving" ref={bar} role="status">
    {v.paused ? <Hand size={15} /> : v.status === 'waiting' ? <Hand size={15} /> : <LoaderCircle size={15} className="spin" />}
    <span>{v.paused ? L('En pausa: el equipo es tuyo', 'Paused: the computer is yours') : v.status === 'waiting' ? L(`${who} espera tu respuesta`, `${who} waits for your answer`) : L(`${who} está usando este equipo`, `${who} is using this computer`)}</span>
    {v.status === 'waiting' && !v.paused ? <button type="button" className="small primary" onClick={see}>{L('Ver', 'See')}</button> : <button type="button" className="small" onClick={() => pausePilot(tab.id, !v.paused)}>{v.paused ? <><Play size={12} />{L('Continuar', 'Continue')}</> : <><Pause size={12} />{L('Pausar', 'Pause')}</>}</button>}
    <button type="button" className="small danger" onClick={() => { call('pilot:stop', p.run).catch(fail); }}><Square size={11} />{L('Detener', 'Stop')}</button>
  </div></>;
}

export function DrivePanel({ tab }: { tab: Tab }) {
  const doc = useStore(s => s.doc!), p = useStore(s => s.pilots[tab.id]), saved = doc.items.find(i => i.id === tab.item.id), [place, setPlace] = useState<AiPlace | null>(null);
  useEffect(() => { let off = false; call('ai:place', tab.item.id).then(x => { if (!off) setPlace(x); }, fail); return () => { off = true; }; }, [tab.item.id, doc]);
  if (!drivable(tab)) return <div className="tip"><MousePointerClick size={20} /><p>{L('Claude puede controlar escritorios RDP y VNC. Abre uno para darle una tarea.', 'Claude can control RDP and VNC desktops. Open one to give it a task.')}</p></div>;
  if (!place) return null;
  if (place.drive === 'banned') return <div className="tip"><h3>{L('La IA está prohibida aquí', 'The AI is forbidden here')}</h3><p>{L('Lo decidió esta conexión o una carpeta de arriba. Se cambia al editarla, en Detalles.', 'This connection or a folder above says so. It can be changed by editing it, under Details.')}</p></div>;
  if (place.drive === 'unsaved' || !saved) return <div className="tip"><h3>{L('Guarda la conexión primero', 'Save the connection first')}</h3><p>{L('El permiso se guarda en cada conexión. Usa "Guardar conexión" en el menú de la pestaña.', 'The permission is kept in each connection. Use "Save connection" in the menu of the tab.')}</p></div>;
  if (place.drive === 'off') return <div className="tip"><h3>{L(`¿Dejar que Claude controle "${tab.item.name}"?`, `Let Claude control "${tab.item.name}"?`)}</h3>
    <p>{L('Le das una tarea y Claude ve la pantalla, mueve el ratón y escribe en ese equipo hasta terminarla. Solo empieza cuando tú se lo pides.', 'You give it a task and Claude sees the screen, moves the mouse and types on that computer until it is done. It only starts when you ask.')}</p>
    <p>{L('Las capturas de la pantalla completa se envían a Anthropic y en una imagen no se pueden tapar claves. Cierra lo que no deba ver.', 'Pictures of the whole screen are sent to Anthropic, and secrets cannot be hidden in a picture. Close what it should not see.')}</p>
    <p>{L('Claude puede equivocarse, y un texto en la pantalla puede intentar engañarlo. Usa una cuenta con los permisos justos y, si el equipo es de un cliente, confirma que lo permite.', 'Claude can make mistakes, and a text on the screen can try to trick it. Use an account with just the permissions it needs and, if the computer belongs to a client, make sure they allow it.')}</p>
    <button type="button" className="primary" onClick={act(async () => setDoc(await call('doc:saveItems', [{ ...saved, options: { ...saved.options, aiDrive: true } }])))}>{L('Permitir en esta conexión', 'Allow in this connection')}</button></div>;
  if (tab.item.options.viewOnly) return <div className="tip"><p>{L('Esta conexión es solo para ver. Quita esa opción para que Claude pueda usarla.', 'This connection is view only. Turn that option off so Claude can use it.')}</p></div>;
  return <>{p ? <Work tab={tab} run={p.run} v={p.view} /> : <div className="talk"><div className="tip"><MousePointerClick size={20} /><p>{L('Ejemplo: abre PowerShell, lista los usuarios de AD que no entran desde hace 90 días y tráeme la lista.', 'Example: open PowerShell, list the AD users who have not signed in for 90 days and bring me the list.')}</p></div></div>}
    {(!p || !['working', 'waiting'].includes(p.view.status)) && <Task tab={tab} run={p?.view.more && !p.view.who ? p.run : undefined} />}</>;
}

function Task({ tab, run }: { tab: Tab; run?: string }) {
  const ai = useStore(s => s.doc!.ai), [task, setTask] = useState(''), [q, setQ] = useState(ai.drive), [cost, setCost] = useState<number>(), [more, setMore] = useState(false), up = (x: Partial<typeof q>) => setQ({ ...q, ...x });
  useEffect(() => { let off = false; call('pilot:cost', q.model, 20).then(c => { if (!off) setCost(c ?? undefined); }, () => {}); return () => { off = true; }; }, [q.model]);
  if (!ai.has?.claude) return <div className="tip"><h3>{L('Falta tu clave de API de Claude', 'Your Claude API key is missing')}</h3><p>{L('Con la clave se paga por uso. Los planes Max y Team de Claude incluyen créditos de API cada mes, que se reclaman en la facturación de claude.ai.', 'With the key you pay for what you use. The Max and Team plans of Claude include API credits every month, claimed in the billing page of claude.ai.')}</p><button type="button" className="primary" onClick={() => open({ type: 'settings', page: 'ai' })}>{L('Poner la clave', 'Add the key')}</button><p>{L('Sin clave, puedes pedirlo desde Claude Desktop con la extensión, en los mismos ajustes.', 'Without a key, you can ask from Claude Desktop with the extension, in the same settings.')}</p></div>;
  const go = () => {
    if (!task.trim() || !eyes.get(tab.id)?.hands?.()) { if (task.trim()) fail(new Error(L('Vuelve a un solo monitor y espera a que la sesión esté conectada.', 'Go back to one monitor and wait until the session is connected.'))); return; }
    const id = run ?? uid(), start: DriveStart = { ...q, itemId: tab.item.id, tab: tab.id, task };
    if (!run) forgetPilot(tab.id);
    call('pilot:start', id, start).catch(fail);
    setTask('');
  };
  const num = (k: 'steps' | 'minutes' | 'usd', label: string, max: number, step = 1) => <label className="lim"><span>{label}</span><input type="number" min={k === 'usd' ? 0 : 1} max={max} step={step} value={q[k]} onChange={e => up({ [k]: Math.max(k === 'usd' ? 0 : 1, Math.min(max, Number(e.target.value) || 0)) })} /></label>;
  return <form className="ask" onSubmit={e => { e.preventDefault(); go(); }}>
    <textarea rows={4} value={task} aria-label={L('Tarea', 'Task')} placeholder={run ? L('Siguiente tarea. Recuerda lo anterior.', 'Next task. It remembers what came before.') : L('¿Qué tiene que hacer en este equipo?', 'What should it do on this computer?')} onChange={e => setTask(e.target.value)} />
    <div className="row"><select aria-label={L('Modelo', 'Model')} value={q.model} disabled={!!run} onChange={e => up({ model: e.target.value })}>{MODELS.map(([id, n, w]) => <option key={id} value={id}>{n}: {w()}</option>)}{!MODELS.some(m => m[0] === q.model) && <option value={q.model}>{q.model}</option>}</select>
      <select aria-label={L('Permiso', 'Permission')} value={q.mode} onChange={e => up({ mode: e.target.value as typeof q.mode })}><option value="ask">{L('Apruebo cada paso', 'I approve each step')}</option><option value="alone">{L('Sigue solo', 'It goes on alone')}</option></select></div>
    <p className="hint">{q.mode === 'ask' ? L('Verás cada grupo de acciones antes de que ocurra.', 'You will see each group of actions before it happens.') : L('Se le ordena preguntar antes de borrar, instalar, enviar o reiniciar, y la app detiene los comandos y teclas peligrosos que reconoce. No es una garantía: vigílalo.', 'It is told to ask before it deletes, installs, sends or restarts, and the app stops the dangerous commands and keys it recognises. It is not a guarantee: watch it.')}</p>
    {more && <div className="row lims">{num('steps', L('Pasos', 'Steps'), 100)}{num('minutes', L('Minutos', 'Minutes'), 120)}{num('usd', 'US$', 50, 0.1)}</div>}
    <div className="row"><p className="hint">{L('Tope', 'Limit')}: {q.steps} {L('pasos', 'steps')}, {q.minutes} min{q.usd > 0 ? `, US$${q.usd}` : ''}. {L('20 pasos cuestan unos', '20 steps cost about')} {usd(cost)}. <button type="button" className="link" onClick={() => setMore(!more)}>{L('Cambiar tope', 'Change limits')}</button></p></div>
    <div className="row">{run && <button type="button" onClick={() => forgetPilot(tab.id)}>{L('Empezar de cero', 'Start over')}</button>}<i /><button className="primary" disabled={!task.trim() || tab.state !== 'open'}>{L('Empezar', 'Start')}</button></div>
  </form>;
}

function Work({ tab, run, v }: { tab: Tab; run: string; v: DriveView }) {
  const end = useRef<HTMLDivElement>(null), [note, setNote] = useState(''), live = v.status === 'working' || v.status === 'waiting';
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [v.log.length, v.status, v.ask]);
  return <>
    <div className="talk">{v.log.map((l, i) => <Line key={i} l={l} />)}
      {v.status === 'working' && <p className="wait">{v.paused ? <><Hand size={14} />{L('En pausa', 'Paused')}</> : <><LoaderCircle size={14} className="spin" />{L('Trabajando', 'Working')}</>}</p>}
      {v.status === 'stopped' && <p className="hint">{L('Detenido. Lo que ya se hizo en el equipo no se deshace.', 'Stopped. What was already done on the computer is not undone.')}</p>}
      {v.status === 'done' && v.who && <p className="hint ok">{L('Terminó.', 'Finished.')}</p>}
      {v.error && <p className="err" role="alert">{explain(new Error(v.error))}</p>}
      <div ref={end} /></div>
    {v.ask && <Card key={`${v.step}${v.ask.kind}${v.log.length}`} a={v.ask} v={v} say={(ok, t) => { call('pilot:say', run, ok, t).catch(fail); }} />}
    {live && !v.ask && !v.who && <form className="ask" onSubmit={e => { e.preventDefault(); if (note.trim()) { call('pilot:say', run, true, note).catch(fail); setNote(''); } }}><div className="row"><input value={note} aria-label={L('Decirle algo', 'Tell it something')} placeholder={L('Decirle algo mientras trabaja', 'Tell it something while it works')} onChange={e => setNote(e.target.value)} /><button disabled={!note.trim()}>{L('Enviar', 'Send')}</button></div></form>}
    <div className="meter"><span>{L('Paso', 'Step')} {v.step}{live && ` ${L('de', 'of')} ${v.steps}`}</span>{!v.who && <span>{v.priced ? usd(v.usd) : L('costo desconocido', 'unknown cost')}{live && v.limit > 0 && v.priced && ` ${L('de', 'of')} US$${v.limit.toFixed(2)}`}</span>}<i />{live ? <><button type="button" className="small" disabled={v.status === 'waiting' && !v.paused} onClick={() => pausePilot(tab.id, !v.paused)}>{v.paused ? L('Continuar', 'Continue') : L('Pausar', 'Pause')}</button><button type="button" className="small danger" onClick={() => { call('pilot:stop', run).catch(fail); }}>{L('Detener', 'Stop')}</button></> : <IconBtn label={L('Quitar', 'Remove')} onClick={() => forgetPilot(tab.id)}><X size={13} /></IconBtn>}</div>
  </>;
}

function Line({ l }: { l: DriveLine }) {
  if (l.kind === 'you') return <div className="msg user"><p>{l.text}</p></div>;
  if (l.kind === 'claude') return <div className="msg"><Rich text={l.text} /></div>;
  if (l.kind === 'think') return <p className="thought">{l.text}</p>;
  if (l.kind === 'yes' || l.kind === 'no') return <p className="did">{l.kind === 'yes' ? <Yes size={12} /> : <X size={12} />}<span>{l.kind === 'yes' ? L('Aceptaste', 'You accepted') : L('Dijiste que no', 'You said no')}{l.text && `: ${l.text}`}</span></p>;
  const long = l.text && (l.text.length > 90 || l.text.includes('\n')), c = { name: l.call!.name, input: { ...l.call!.input, ...(l.call!.name === 'type' ? { text: cut(l.text) } : {}) } };
  return long ? <details className="did"><summary>{describe(c)}</summary><pre>{l.text}</pre></details> : <p className="did"><MousePointerClick size={12} /><span>{describe(c)}</span></p>;
}

/** What Claude needs from the person. "No" keeps the focus, so that Enter never approves by accident. */
function Card({ a, v, say }: { a: DriveAsk; v: DriveView; say: (ok: boolean, text?: string) => void }) {
  const [t, setT] = useState(''), free = a.kind === 'question', who = v.who ? appName(v.who) : 'Claude';
  const title = { step: L('¿Hacer esto?', 'Do this?'), script: L('¿Pasar este texto al equipo?', 'Hand this text to the computer?'), risky: L('Esto puede tener consecuencias', 'This may have consequences'), permission: L(`${who} pide permiso`, `${who} asks for permission`), takeover: L('Te toca a ti', 'Your turn'), question: L(`${who} pregunta`, `${who} asks`), limit: L('Se llegó al tope', 'The limit was reached'), retry: L('El servicio no contestó', 'The service did not answer') }[a.kind];
  const body = a.kind === 'limit' ? a.text === 'steps' ? L(`Ya van ${v.step} pasos.`, `${v.step} steps so far.`) : a.text === 'usd' ? L(`Ya van ${usd(v.usd)}.`, `${usd(v.usd)} so far.`) : L('Se acabó el tiempo.', 'Time is up.') : a.kind === 'retry' ? explain(new Error(a.text)) : a.kind === 'script' ? '' : a.text;
  const yes = a.kind === 'limit' ? L('Seguir otro tanto', 'Go on for as much again') : a.kind === 'retry' ? L('Reintentar', 'Try again') : a.kind === 'takeover' ? L('Listo, continúa', 'Done, go on') : free ? L('Contestar', 'Answer') : L('Aprobar', 'Approve');
  const no = a.kind === 'limit' || a.kind === 'retry' ? L('Terminar', 'Finish') : a.kind === 'takeover' ? L('No lo haré', 'I will not') : free ? L('Que decida', 'Let it decide') : L('No', 'No');
  return <form className={`ask card-ask ${a.kind}`} role="alertdialog" aria-label={title} onSubmit={e => { e.preventDefault(); if (free ? t.trim() : true) say(true, t || undefined); }}>
    <b>{title}</b>{body && <p>{body}</p>}
    {a.kind === 'takeover' && <p className="hint">{L('Hazlo en el equipo remoto y luego vuelve aquí. Al continuar, Claude verá la pantalla: no dejes una clave a la vista.', 'Do it on the remote computer and come back. When you go on, Claude will see the screen: do not leave a password in view.')}</p>}
    {a.kind === 'script' && <><p className="hint">{L('Léelo entero: después se pegará en el programa que esté abierto.', 'Read all of it: it will then be pasted in the program that is open.')}</p><pre className="notes mono">{a.text}</pre></>}
    {a.calls && <ol className="steps">{a.calls.map((c, i) => <li key={i}>{describe(c)}</li>)}</ol>}
    {(free || a.kind === 'step' || a.kind === 'permission' || a.kind === 'script' || a.kind === 'risky') && <input value={t} autoFocus={free} aria-label={L('Respuesta', 'Answer')} placeholder={free ? '' : L('Si dices que no, puedes explicar por qué', 'If you say no, you can explain why')} onChange={e => setT(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !free) { e.preventDefault(); if (t.trim()) say(false, t); } }} />}
    <div className="row"><i /><button type="button" autoFocus={!free} onClick={() => say(false, t || undefined)}>{no}</button><button className="primary">{yes}</button></div>
  </form>;
}
