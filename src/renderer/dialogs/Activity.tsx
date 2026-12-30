import { useEffect, useMemo, useRef, useState } from 'react';
import { Film, FolderOpen, Pause, Play, SquareTerminal, Trash2 } from 'lucide-react';
import { Terminal } from '@xterm/xterm';
import type { HistoryEntry, Recording } from '../../shared/types.ts';
import { bytes, call, explain, L, when } from '../bridge.ts';
import { act, closeModal, confirm, fail, setDoc, toast, useStore } from '../store.ts';
import { Check, Dialog, IconBtn } from '../ui/kit.tsx';
import { THEMES } from '../views/themes.ts';

const long = (ms: number): string => { const s = Math.round(ms / 1000), two = (n: number) => String(n).padStart(2, '0'); return s < 3600 ? `${Math.floor(s / 60)}:${two(s % 60)}` : `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`; };
const what = (h: HistoryEntry): string => ({
  connect: L('Conexión', 'Connection'), transfer: L('Archivo', 'File'), command: L('Comando en grupo', 'Bulk command'), script: L('Comando de este equipo', 'Command on this computer'),
  export: L('Exportación', 'Export'), reveal: L('Contraseña vista', 'Password shown'), record: L('Grabación', 'Recording'), print: L('Impresión', 'Print'), team: L('Lista compartida', 'Shared list'), ai: L('Enviado a la IA', 'Sent to the AI'), control: L('Control por IA', 'AI control'),
})[h.action ?? 'connect'];

export function ActivityDialog({ page: first = 'log' }: { page?: 'log' | 'rec' }) {
  const [page, setPage] = useState(first), [play, setPlay] = useState<Recording | null>(null);
  if (play) return play.kind === 'term' ? <TermPlayer r={play} back={() => setPlay(null)} /> : <VideoPlayer r={play} back={() => setPlay(null)} />;
  return <Dialog title={L('Actividad', 'Activity')} size="full">
    <div className="tabsrow"><button type="button" className={page === 'log' ? 'on' : ''} onClick={() => setPage('log')}>{L('Registro', 'Log')}</button><button type="button" className={page === 'rec' ? 'on' : ''} onClick={() => setPage('rec')}>{L('Grabaciones', 'Recordings')}</button></div>
    {page === 'log' ? <Log /> : <Recordings play={setPlay} />}
  </Dialog>;
}

const SHOWN = 500;
function Log() {
  const [list, setList] = useState<HistoryEntry[]>([]), [q, setQ] = useState(''), [bad, setBad] = useState(false);
  useEffect(() => { call('log:list').then(setList, fail); }, []);
  const rows = useMemo(() => { const w = q.toLowerCase().split(/\s+/).filter(Boolean); return list.filter(h => (!bad || !h.ok) && w.every(x => `${h.name} ${h.host} ${h.protocol} ${what(h)} ${h.detail ?? ''}`.toLowerCase().includes(x))); }, [list, q, bad]);
  return <>
    <div className="row"><input value={q} placeholder={L('Filtrar por nombre, servidor o acción', 'Filter by name, server or action')} aria-label={L('Filtrar', 'Filter')} onChange={e => setQ(e.target.value)} /><Check label={L('Solo fallos', 'Failures only')} value={bad} onChange={setBad} />
      <button type="button" onClick={act(async () => { const f = await call('log:export'); if (f) toast(L(`Guardado en ${f}`, `Saved to ${f}`)); })}>{L('Exportar CSV', 'Export CSV')}</button>
      <button type="button" onClick={act(async () => { if (await confirm(L('¿Borrar el registro?', 'Clear the log?'), L('Se borran todas las entradas. Las grabaciones se quedan.', 'Every entry is deleted. Recordings stay.'), L('Borrar', 'Clear'), true)) { setDoc(await call('doc:clearHistory')); setList([]); } })}>{L('Borrar', 'Clear')}</button></div>
    <div className="scroll"><table className="log"><thead><tr><th>{L('Fecha', 'Date')}</th><th>{L('Acción', 'Action')}</th><th>{L('Nombre', 'Name')}</th><th>{L('Servidor', 'Server')}</th><th>{L('Resultado', 'Result')}</th><th>{L('Duración', 'Duration')}</th><th>{L('Detalle', 'Detail')}</th></tr></thead>
      <tbody>{rows.slice(0, SHOWN).map(h => <tr key={`${h.at}${h.itemId}`}><td>{when(h.at)}</td><td>{what(h)}{!h.action && ` ${h.protocol.toUpperCase()}`}</td><td title={h.name}>{h.name}</td><td>{h.host}</td><td className={h.ok ? 'ok' : 'bad'}>{h.ok ? L('Bien', 'OK') : L('Falló', 'Failed')}</td><td>{h.ms === undefined ? '' : long(h.ms)}</td><td title={h.detail}>{h.detail && (h.ok ? h.detail : explain(new Error(h.detail)))}</td></tr>)}</tbody></table>
      {!rows.length && <p className="none">{L('No hay entradas.', 'There are no entries.')}</p>}</div>
    <small>{rows.length > SHOWN ? L(`Se muestran ${SHOWN} de ${rows.length}. `, `Showing ${SHOWN} of ${rows.length}. `) : ''}{L('Se guardan las últimas 5000 entradas, solo en tu bóveda.', 'The last 5000 entries are kept, only in your vault.')}</small></>;
}

function Recordings({ play }: { play: (r: Recording) => void }) {
  const [list, setList] = useState<Recording[] | null>(null), days = useStore(s => s.doc?.settings.recordDays ?? 0);
  useEffect(() => { call('rec:list').then(setList, fail); }, []);
  return <>
    <div className="row"><p className="lead">{L('Los archivos no van cifrados: quien abra la carpeta puede verlos.', 'The files are not encrypted: anyone who opens the folder can see them.')} {days > 0 && L(`Se borran a los ${days} días.`, `They are deleted after ${days} days.`)}</p><button type="button" onClick={act(() => call('rec:folder'))}><FolderOpen size={14} />{L('Abrir la carpeta', 'Open the folder')}</button></div>
    <div className="scroll"><ul className="list">{list?.map(r => <li key={r.file}>{r.kind === 'term' ? <SquareTerminal size={16} /> : <Film size={16} />}<div><b>{r.name}</b><small>{when(r.at)} · {bytes(r.size)}</small></div><IconBtn label={L('Reproducir', 'Play')} onClick={() => play(r)}><Play size={14} /></IconBtn><IconBtn label={L('Eliminar', 'Delete')} onClick={act(async () => { if (await confirm(L('¿Eliminar la grabación?', 'Delete the recording?'), r.file, L('Eliminar', 'Delete'), true)) setList(await call('rec:delete', r.file)); })}><Trash2 size={14} /></IconBtn></li>)}</ul>
      {list?.length === 0 && <p className="none">{L('Todavía no hay grabaciones. Usa el botón con un círculo de cada sesión.', 'There are no recordings yet. Use the button with a circle in each session.')}</p>}</div></>;
}

async function pieces(file: string, each: (d: Uint8Array) => void, off: () => boolean): Promise<void> {
  for (let at = 0; !off();) { const d = await call('rec:read', file, at); if (!d.length) return; each(d); at += d.length; }
}

const BREAK = 2;
/** Plays a terminal recording. Its lines are [seconds, kind, text]. */
function TermPlayer({ r, back }: { r: Recording; back: () => void }) {
  const host = useRef<HTMLDivElement>(null), term = useRef<Terminal>(null);
  const run = useRef({ at: 0, next: 0, lines: [] as { t: number; k: string; v: string }[], cols: 80, rows: 24 });
  const [total, setTotal] = useState(0), [now, setNow] = useState(0), [on, setOn] = useState(false), [speed, setSpeed] = useState(1), [skip, setSkip] = useState(true), [raw, setRaw] = useState<{ t: number; k: string; v: string }[]>([]);
  useEffect(() => {
    let off = false, text = '';
    const dec = new TextDecoder();
    pieces(r.file, d => { text += dec.decode(d, { stream: true }); }, () => off).then(() => {
      if (off) return;
      const [head = '', ...rest] = text.split('\n'), h = JSON.parse(head) as { width: number; height: number };
      run.current.cols = h.width || 80; run.current.rows = h.height || 24;
      // The last line may be cut if the app closed while recording.
      setRaw(rest.flatMap(l => { try { const [t, k, v] = JSON.parse(l) as [number, string, string]; return [{ t, k, v }]; } catch { return []; } }));
      setOn(true);
    }).catch(fail);
    const s = new Terminal({ fontFamily: '"JetBrains Mono", Menlo, Consolas, monospace', fontSize: 13, theme: THEMES.ember, disableStdin: true, scrollback: 5000 });
    s.open(host.current!); term.current = s;
    return () => { off = true; s.dispose(); };
  }, [r.file]);
  const seek = (t: number) => {
    const x = run.current, s = term.current!;
    if (t < x.at || !x.next) { s.reset(); s.resize(x.cols, x.rows); x.next = 0; }
    for (; x.next < x.lines.length && x.lines[x.next]!.t <= t; x.next++) { const l = x.lines[x.next]!; if (l.k === 'o') s.write(l.v); else if (l.k === 'r') { const [c, w] = l.v.split('x').map(Number); if (c && w) s.resize(c, w); } }
    x.at = t; setNow(t);
  };
  // Long waits can be shortened, which moves everything after them.
  useEffect(() => {
    let was = 0, cut = 0;
    const l = raw.map(e => { if (skip && e.t - was > BREAK) cut += e.t - was - BREAK; was = e.t; return { ...e, t: e.t - cut }; });
    const x = run.current, here = x.next;
    x.lines = l; setTotal(l.at(-1)?.t ?? 0);
    if (raw.length) { x.next = 0; seek(here ? l[Math.max(0, here - 1)]?.t ?? 0 : 0); }
  }, [raw, skip]);
  useEffect(() => {
    if (!on) return;
    let last = performance.now();
    const t = setInterval(() => { const n = performance.now(), at = run.current.at + (n - last) / 1000 * speed; last = n; if (at >= total) { seek(total); setOn(false); } else seek(at); }, 40);
    return () => clearInterval(t);
  }, [on, speed, total]);
  return <Dialog title={r.name} size="full" onClose={back} foot={<><IconBtn label={on ? L('Pausar', 'Pause') : L('Reproducir', 'Play')} onClick={() => { if (!on && now >= total) seek(0); setOn(!on); }}>{on ? <Pause size={16} /> : <Play size={16} />}</IconBtn>
    <input type="range" min={0} max={total || 1} step={0.05} value={now} aria-label={L('Posición', 'Position')} onChange={e => seek(Number(e.target.value))} /><small className="mono">{long(now * 1000)} / {long(total * 1000)}</small>
    <select value={speed} aria-label={L('Velocidad', 'Speed')} onChange={e => setSpeed(Number(e.target.value))}>{[0.5, 1, 2, 4, 8].map(n => <option key={n} value={n}>{n}×</option>)}</select><Check label={L('Acortar pausas', 'Shorten pauses')} value={skip} onChange={setSkip} /><button type="button" onClick={back}>{L('Volver', 'Back')}</button></>}>
    <div className="player" ref={host} /></Dialog>;
}

function VideoPlayer({ r, back }: { r: Recording; back: () => void }) {
  const [src, setSrc] = useState(''), v = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    let off = false, url = '';
    const parts: BlobPart[] = [];
    pieces(r.file, d => parts.push(new Uint8Array(d)), () => off).then(() => { if (!off) { url = URL.createObjectURL(new Blob(parts, { type: 'video/webm' })); setSrc(url); } }).catch(fail);
    return () => { off = true; if (url) URL.revokeObjectURL(url); };
  }, [r.file]);
  // The file does not say how long it is, because it was written while recording. Going to its end finds out.
  const measure = () => { const x = v.current!; if (Number.isFinite(x.duration)) { void x.play().catch(() => {}); return; } x.addEventListener('durationchange', () => { x.currentTime = 0; void x.play().catch(() => {}); }, { once: true }); x.currentTime = 1e9; };
  return <Dialog title={r.name} size="full" onClose={back} foot={<><i />{[1, 2, 4].map(n => <button type="button" key={n} onClick={() => { if (v.current) v.current.playbackRate = n; }}>{n}×</button>)}<button type="button" onClick={back}>{L('Volver', 'Back')}</button><button type="button" onClick={closeModal}>{L('Cerrar', 'Close')}</button></>}>
    <div className="player video">{src ? <video ref={v} src={src} controls onLoadedMetadata={measure} /> : <p className="none">{L('Abriendo', 'Opening')}</p>}</div></Dialog>;
}
