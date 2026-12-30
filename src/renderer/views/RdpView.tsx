import { useEffect, useRef, useState } from 'react';
import init, { ClipboardData, DesktopSize, DeviceEvent, Extension, InputTransaction, SessionBuilder, setup, type Session } from '../../../engine/ironrdp/ironrdp.js';
import wasmUrl from '../../../engine/ironrdp/ironrdp_bg.wasm?url';
import { ClipboardCopy, FolderDown, HardDrive, Mic as MicOn, MicOff, Monitor, MonitorUp, Volume2, VolumeX } from 'lucide-react';
import type { DriveRequest, SharedDrive } from '../../shared/types.ts';
import { bytes, call, inBrowser, L } from '../bridge.ts';
import { fail, patchTab, reconnect, set, toast, type Tab } from '../store.ts';
import { IconBtn, menu } from '../ui/kit.tsx';
import type { Hands } from './drive.ts';
import { DesktopBar, SessionCover } from './DesktopBar.tsx';
import { dropped, type Offer } from './dropped.ts';
import { useKeep } from './keep.tsx';
import { Mic } from './mic.ts';
import { openWall, wall, type Region, type Wall } from './monitors.ts';
import { Speaker, type SoundMessage } from './sound.ts';
import { SCAN } from './keys.ts';

let ready: Promise<unknown> | null = null;
const load = () => ready ??= init({ module_or_path: wasmUrl }).then(() => setup('warn'), e => { ready = null; throw e; });

interface RemoteFile { name: string; size: number; index: number; dir: boolean; lock?: number }
const pause = (ms: number) => new Promise<void>(ok => { setTimeout(ok, ms); });
const CHUNK = 1 << 20, MAX_FILE = 2 ** 31 - 1;
const KIND: Record<number, () => string> = {
  1: () => L('El usuario o la contraseña no son correctos.', 'The username or password is not correct.'),
  2: () => L('El servidor no permitió iniciar sesión con esta cuenta.', 'The server did not let this account sign in.'),
  3: () => L('Esta cuenta no tiene permiso de Escritorio remoto en el servidor.', 'This account has no Remote Desktop permission on the server.'),
  6: () => L('No hubo acuerdo sobre la seguridad con el servidor. Prueba cambiando la opción NLA.', 'Security could not be agreed with the server. Try changing the NLA option.'),
};
const reason = (e: unknown): string => {
  if (e && typeof e === 'object' && 'kind' in e && typeof e.kind === 'function') {
    const x = e as { kind(): number; backtrace(): string };
    return KIND[x.kind()]?.() ?? x.backtrace().split('\n')[0] ?? 'RDP error';
  }
  return e instanceof Error ? e.message : String(e);
};

export function RdpView({ tab, visible, focused }: { tab: Tab; visible: boolean; focused: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null), box = useRef<HTMLDivElement>(null), ses = useRef<Session>(null);
  const [remote, setRemote] = useState<RemoteFile[]>([]), [busy, setBusy] = useState<string | null>(null), [scale, setScale] = useState(tab.item.options.scale ?? 'dynamic');
  const o = tab.item.options, sid = `${tab.id}#${tab.nonce}`;
  const waiting = useRef(new Map<number, { ok(d: Uint8Array): void; no(e: Error): void }>()), stream = useRef(1), stamp = useRef(''), offer = useRef<(f: Offer[]) => void>(() => {});
  const speaker = useRef<Speaker>(null), last = useRef({ x: 0, y: 0, at: 0, buttons: 0 });
  const [shared, setShared] = useState<SharedDrive[]>([]), [muted, setMuted] = useState(false);
  const mic = useRef<Mic>(null), [hears, setHears] = useState(false), [hush, setHush] = useState(false), [multi, setMulti] = useState<Wall | null>(null);
  const copied = useRef({ n: 0, text: '' });
  const drives = useRef(new Map<number, SharedDrive>());
  const push = useRef<(force?: boolean) => Promise<boolean>>(() => Promise.resolve(false));
  const scaleRef = useRef(scale); scaleRef.current = scale;

  const send = (...ev: DeviceEvent[]) => {
    const s = ses.current;
    if (!s || o.viewOnly) { ev.forEach(e => e.free()); return; }
    const tx = new InputTransaction();
    ev.forEach(e => tx.addEvent(e));
    try { s.applyInputs(tx); } catch { /* the session is closing */ }
  };
  const chord = (...codes: string[]) => { send(...codes.map(c => DeviceEvent.keyPressed(SCAN[c]!)), ...[...codes].reverse().map(c => DeviceEvent.keyReleased(SCAN[c]!))); canvas.current?.focus(); };
  const room = () => { const b = box.current!; const even = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.floor(n / 2) * 2)); return { w: even(o.width || b.clientWidth, 480, 8192), h: even(o.height || b.clientHeight, 360, 8192) }; };

  useEffect(() => {
    let off = false, timer: ReturnType<typeof setTimeout> | undefined;
    const c = canvas.current!, files = new Map<number, Offer>(), held = new Map<string, () => DeviceEvent>();
    let ended = false, screens: ReturnType<typeof openWall> | null = null;
    const unwall = () => { if (!screens) return; screens.close(); screens = null; set({ zen: false }); setMulti(null); };
    const known = drives.current;
    const end = (state: 'closed' | 'error', detail?: string) => {
      if (off || ended) return;
      ended = true; ses.current = null; setRemote([]); setShared([]); unwall(); mic.current?.stop(); mic.current = null; speaker.current?.close(); speaker.current = null; call('drive:close', sid).catch(() => {});
      waiting.current.forEach(w => w.no(new Error('CANCELLED'))); waiting.current.clear();
      patchTab(tab.id, { state, detail });
    };
    const run = async () => {
      await load();
      const t = await call('desk:open', sid, tab.item.id);
      if (off) return;
      const plan = (tab.wall ?? o.allMonitors) && !inBrowser ? wall(await call('screen:list')) : null;
      if (off) return;
      const { w, h } = plan ? { w: plan.width, h: plan.height } : room();
      c.width = w; c.height = h;
      const b = new SessionBuilder();
      b.destination(`${t.host.includes(':') ? `[${t.host}]` : t.host}:${t.port}`); b.proxyAddress(t.url); b.authToken('ticket');
      b.desktopSize(new DesktopSize(w, h)); b.renderCanvas(c);
      const ext = (k: string, v: unknown) => b.extension(new Extension(k, v));
      // Without NLA a server can show its own sign in screen, so an empty name is fine there.
      if (o.rdpNla !== false || t.username) ext('credentials_callback', () => ({ username: t.username, password: t.password, ...(t.domain ? { domain: t.domain } : {}) }));
      ext('enable_credssp', o.rdpNla !== false);
      ext('client_name', 'SpeakFriend');
      if (plan) ext('monitor_layout', plan.layout);
      if (o.rdpMic) {
        const m = new Mic(pcm => { try { ses.current?.invokeExtension(new Extension('microphone_data', pcm)); } catch { /* closing */ } }, on => { if (!off) setHears(on); });
        mic.current = m;
        ext('microphone', (q: { type: 'start'; sampleRate: number; channels: number } | { type: 'stop' }) => {
          if (q.type === 'stop') { m.stop(); return; }
          call('desk:mic').then(y => { if (!y) throw new Error('NotAllowedError'); if (!off) return m.start(q.sampleRate, q.channels); return undefined; })
            .catch((e: Error) => toast(/NotFound/.test(`${e.name}${e.message}`) ? L('Este equipo no tiene micrófono.', 'This computer has no microphone.') : L('No hay permiso para usar el micrófono. Actívalo en los ajustes de privacidad de este equipo.', 'There is no permission to use the microphone. Allow it in the privacy settings of this computer.'), 'error'));
        });
      }
      if (o.rdpPrinter) {
        const kind = o.rdpPrinter, print = (job: number, d: Uint8Array | null) => call('desk:print', sid, job, d, kind);
        let line: Promise<unknown> = Promise.resolve();
        const then = (f: () => Promise<unknown>) => { line = line.then(f).catch(fail); };
        ext('printer_name', 'SpeakFriend Remote'); ext('printer_driver_name', kind === 'pdf' ? 'Microsoft Print to PDF' : 'MS Publisher Imagesetter');
        ext('print_job_stream_callbacks', {
          onJobStart: () => {}, onJobData: (job: number, d: Uint8Array) => { const copy = new Uint8Array(d); then(() => print(job, copy)); }, onJobError: (job: number) => then(() => print(job, null).catch(() => {})),
          onJobComplete: (job: number) => then(async () => { if (await print(job, null)) toast(L('Documento recibido del equipo remoto', 'Document received from the remote computer')); }), onPrinterAnnounced: () => {},
        });
      }
      ext('gfx_h264', !o.rdpLegacyGraphics);
      if (o.rdpSound !== false) { const sp = new Speaker(); speaker.current = sp; ext('audio_playback', (m: unknown) => { if (!off) sp.push(m as SoundMessage); }); }
      const folders = await call('drive:open', sid, o.drives ?? []);
      if (off) return;
      if (folders.missing.length) toast(L(`No se pudo compartir: ${folders.missing.join(', ')}`, `Could not share: ${folders.missing.join(', ')}`), 'error');
      ext('drives', folders.drives.map(d => ({ deviceId: d.id, name: d.name })));
      ext('drive_request_callback', (q: DriveRequest) => {
        if (q.op === 'announced') { if (!q.accepted) { toast(L('El equipo remoto no acepta carpetas compartidas. Puede estar desactivado por su administrador.', 'The remote computer does not accept shared folders. Its administrator may have turned them off.'), 'error'); setShared(l => l.filter(d => d.id !== q.deviceId)); } else if (!off) setShared(l => { const d = known.get(q.deviceId); return d && !l.some(x => x.id === d.id) ? [...l, d] : l; }); return; }
        call('drive:op', sid, q).catch(() => ({ id: q.id, status: 0xc0000185 })).then(a => { if (q.id) ses.current?.invokeExtension(new Extension('drive_reply', a)); }).catch(() => { /* closing */ });
      });
      known.clear(); for (const d of folders.drives) known.set(d.id, d);
      ext('display_control', true);
      if (o.rdpLegacyGraphics) ext('legacy_graphics', true);
      b.canvasResizedCallback(() => { const d = ses.current?.desktopSize(); if (d) { c.width = d.width; c.height = d.height; } });
      b.setCursorStyleCallbackContext(c);
      b.setCursorStyleCallback((style: string, data?: string, x?: number, y?: number) => { const v = style === 'hidden' ? 'none' : style === 'url' && data ? `url(${data}) ${x ?? 0} ${y ?? 0}, default` : 'default'; c.style.cursor = v; screens?.each(s => { s.style.cursor = v; }); });
      const clip = o.clipboard !== false;
      /** Tells the remote computer what can be pasted: files, or text with its formatted and image versions. */
      const announce = (list: Offer[]) => {
        files.clear(); list.forEach((f, i) => files.set(i, f));
        ses.current?.invokeExtension(new Extension('initiate_file_copy', list.map(f => f.file)));
      };
      let giving: Promise<boolean> = Promise.resolve(false);
      const give = (force = false): Promise<boolean> => giving = giving.catch(() => false).then(async () => {
        const s = ses.current;
        if (!s || !clip) return false;
        const v = await call('clip:get', force ? '' : stamp.current);
        if (!v || ses.current !== s) return false;
        stamp.current = v.stamp;
        if (v.files) { announce((await call('clip:files', sid)).map(file => ({ file }))); return true; }
        files.clear();
        const d = new ClipboardData();
        if (v.text) d.addText('text/plain', v.text);
        if (v.html) d.addText('text/html', v.html);
        if (v.image) d.addBinary('image/png', v.image);
        await s.onClipboardPaste(d);
        return true;
      });
      push.current = give;
      b.remoteClipboardChangedCallback((d: ClipboardData) => {
        if (!clip) return;
        const v: { text?: string; html?: string; image?: Uint8Array } = {};
        for (const i of d.items()) { const m = i.mimeType(), x: unknown = i.value(); if (m === 'text/plain') v.text = String(x); else if (m === 'text/html') v.html = String(x); else if (m === 'image/png') v.image = new Uint8Array(x as Uint8Array); }
        if (!v.text && !v.html && !v.image) return;
        if (v.text) copied.current = { n: copied.current.n + 1, text: v.text };
        files.clear(); setRemote([]);
        call('clip:put', v).then(x => { stamp.current = x; }, () => {});
      });
      b.forceClipboardUpdateCallback(() => { setTimeout(() => { give(true).catch(() => {}); }); });
      ext('files_available_callback', (l: { name: string; path?: string; size?: number; isDirectory?: boolean }[], lock?: number) => {
        if (!clip || off) return;
        files.clear();
        setRemote(l.map((f, index) => ({ name: f.path ? `${f.path}\\${f.name}` : f.name, size: Number(f.size ?? 0), index, dir: !!f.isDirectory, lock })));
      });
      ext('file_contents_response_callback', (r: { streamId: number; isError: boolean; data: Uint8Array }) => { const p = waiting.current.get(r.streamId); waiting.current.delete(r.streamId); if (r.isError) p?.no(new Error(L('El equipo remoto no pudo leer el archivo.', 'The remote computer could not read the file.'))); else p?.ok(new Uint8Array(r.data)); });
      ext('file_contents_request_callback', (r: { streamId: number; index: number; flags: number; position: number; size: number }) => {
        const f = files.get(r.index);
        const reply = (data: Uint8Array, is_error = false) => { try { ses.current?.invokeExtension(new Extension('submit_file_contents', { stream_id: r.streamId, is_error, data })); } catch { /* closing */ } };
        if (!f) return reply(new Uint8Array(), true);
        if (r.flags & 1) { const n = new Uint8Array(8); new DataView(n.buffer).setBigUint64(0, BigInt(f.file.size), true); return reply(n); }
        const p = Number(r.position);
        const part = f.blob ? f.blob.slice(p, p + r.size).arrayBuffer().then(a => new Uint8Array(a)) : call('clip:chunk', sid, r.index, p, r.size);
        part.then(a => reply(a), () => reply(new Uint8Array(), true));
      });
      offer.current = list => {
        if (!ses.current || !clip || !list.length) return;
        const n = list.filter(f => !f.file.path).length;
        try { announce(list); toast(L(`${n} elemento(s) listos: pulsa Ctrl+V dentro del equipo remoto`, `${n} item(s) ready: press Ctrl+V on the remote computer`)); } catch (e) { fail(new Error(reason(e))); }
      };
      let s: Session;
      try { s = await b.connect(); }
      catch (e) {
        // The bridge knows the real cause; the engine only sees that the socket closed.
        await call('desk:result', tab.item.id, false, t.url).catch((real: Error) => { throw real; });
        const why = reason(e);
        await call('desk:result', tab.item.id, false, why).catch(() => {});
        throw new Error(why, { cause: e });
      }
      if (off) { try { s.shutdown(); } catch { /* gone */ } return; }
      ses.current = s;
      const d = s.desktopSize(); c.width = d.width; c.height = d.height;
      if (plan) {
        if (d.width === plan.width && d.height === plan.height) { set({ zen: true }); setMulti(plan); screens = openWall(plan, c, tab.item.name, wire); }
        else toast(L('El equipo remoto no aceptó varios monitores.', 'The remote computer did not accept several monitors.'), 'error');
      }
      patchTab(tab.id, { state: 'open' });
      call('desk:result', tab.item.id, true, undefined, sid).catch(() => {});
      s.run().then(i => end('closed', i.reason()), e => end('error', reason(e)));
    };
    run().catch(e => end(e instanceof Error && e.message === 'CANCELLED' ? 'closed' : 'error', reason(e)));

    const at = (e: MouseEvent, el = c, part?: Region) => { const r = el.getBoundingClientRect(); const lim = (n: number, m: number) => Math.max(0, Math.min(m - 1, Math.round(n))); const x = (part?.x ?? 0) + lim((e.clientX - r.left) * el.width / r.width, el.width), y = (part?.y ?? 0) + lim((e.clientY - r.top) * el.height / r.height, el.height); last.current = { x, y, at: Date.now(), buttons: e.buttons }; return DeviceEvent.mouseMove(x, y); };
    const release = () => { held.forEach(f => type(f)); held.clear(); try { ses.current?.releaseAllInputs(); } catch { /* closing */ } };
    // Ctrl+V waits until the remote computer knows what is on the clipboard here, and keys typed meanwhile keep their order.
    let gate: Promise<void> | null = null;
    const type = (f: () => DeviceEvent) => { if (gate) void gate.then(() => send(f())); else send(f()); };
    const key = (e: KeyboardEvent) => {
      // Ctrl+Tab and Ctrl+Shift+K/W/B stay in the app so a session can never trap the user.
      if (e.ctrlKey && (e.code === 'Tab' || (e.shiftKey && ['KeyK', 'KeyW', 'KeyB', 'KeyT'].includes(e.code)))) return;
      e.preventDefault(); e.stopPropagation();
      const down = e.type === 'keydown';
      if (!down) { const up = held.get(e.code); held.delete(e.code); if (up) type(up); return; }
      const altGr = e.getModifierState('AltGraph');
      if (o.keyboard === 'unicode' && [...e.key].length === 1 && (altGr || !(e.ctrlKey || e.altKey || e.metaKey))) { const k = e.key; type(() => DeviceEvent.unicodePressed(k)); held.set(e.code, () => DeviceEvent.unicodeReleased(k)); return; }
      if (e.key === 'Dead' && o.keyboard === 'unicode') return;
      const sc = SCAN[e.code];
      if (e.code === 'KeyV' && e.ctrlKey && !e.altKey && !e.repeat && !gate && !o.viewOnly) {
        // Windows needs a moment to take in a new list before the paste arrives.
        const g = Promise.race([push.current().then(x => x ? pause(120) : undefined, () => {}), pause(3000)]).then(() => { if (gate === g) gate = null; });
        gate = g;
      }
      if (sc) { type(() => DeviceEvent.keyPressed(sc)); held.set(e.code, () => DeviceEvent.keyReleased(sc)); }
    };
    let queued: DeviceEvent | null = null, acc = 0;
    const flush = () => { queued?.free(); queued = null; };
    const focus = () => { push.current().catch(() => {}); try { ses.current?.synchronizeLockKeys(false, true, false, false); } catch { /* closing */ } };
    /** Mouse and keyboard on the picture, or on the part of it that another monitor shows. */
    function wire(el: HTMLCanvasElement, part?: Region): () => void {
      const move = (e: MouseEvent) => { const first = !queued; queued?.free(); queued = at(e, el, part); if (first) requestAnimationFrame(() => { if (queued) { const q = queued; queued = null; send(q); } }); };
      const down = (e: PointerEvent) => { e.preventDefault(); el.focus(); el.setPointerCapture(e.pointerId); flush(); send(at(e, el, part), DeviceEvent.mouseButtonPressed(e.button)); };
      const up = (e: PointerEvent) => { e.preventDefault(); flush(); send(at(e, el, part), DeviceEvent.mouseButtonReleased(e.button)); };
      const wheel = (e: WheelEvent) => { e.preventDefault(); const v = Math.abs(e.deltaY) >= Math.abs(e.deltaX); acc += (v ? -e.deltaY : e.deltaX) * (e.deltaMode ? 40 : 1); const n = Math.trunc(acc / 40); if (n) { acc -= n * 40; send(DeviceEvent.wheelRotations(v, Math.max(-6, Math.min(6, n)) * 40, 0)); } };
      const menuOff = (e: Event) => e.preventDefault();
      const all = [['keydown', key], ['keyup', key], ['pointermove', move], ['pointerdown', down], ['pointerup', up], ['wheel', wheel], ['blur', release], ['focus', focus], ['contextmenu', menuOff]] as [string, EventListener][];
      for (const [n, f] of all) el.addEventListener(n, f, n === 'wheel' ? { passive: false } : undefined);
      return () => { for (const [n, f] of all) el.removeEventListener(n, f); };
    }
    const unwire = wire(c);
    const winFocus = () => { if (document.activeElement === c) focus(); };
    addEventListener('focus', winFocus); addEventListener('blur', release);
    let size = '';
    const ro = new ResizeObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const s = ses.current;
        if (!s || screens || scaleRef.current !== 'dynamic' || o.width || !box.current?.offsetParent) return;
        const { w, h } = room(), k = `${w}x${h}`;
        if (k === size) return;
        size = k;
        try { s.resize(w, h, 100); } catch { /* the server has no dynamic resolution; the image is scaled instead */ }
      }, 350);
    });
    ro.observe(box.current!);
    return () => {
      off = true; clearTimeout(timer); ro.disconnect(); removeEventListener('focus', winFocus); removeEventListener('blur', release);
      unwire(); unwall(); mic.current?.stop(); mic.current = null;
      try { ses.current?.shutdown(); } catch { /* gone */ } ses.current = null;
      speaker.current?.close(); speaker.current = null; call('drive:close', sid).catch(() => {});
    };
  }, [sid]);

  useEffect(() => { if (!focused || tab.state !== 'open') return; const t = setTimeout(() => canvas.current?.focus()); return () => clearTimeout(t); }, [focused, tab.state, visible]);

  const request = (f: RemoteFile, flags: number, position: number, size: number) => new Promise<Uint8Array>((ok, no) => {
    const id = stream.current++;
    const t = setTimeout(() => { waiting.current.delete(id); no(new Error(L('El equipo remoto dejó de enviar el archivo.', 'The remote computer stopped sending the file.'))); }, 30000);
    waiting.current.set(id, { ok: d => { clearTimeout(t); ok(d); }, no: e => { clearTimeout(t); no(e); } });
    try { ses.current!.invokeExtension(new Extension('request_file_contents', { stream_id: id, file_index: f.index, flags, position, size, clip_data_id: f.lock })); } catch (e) { clearTimeout(t); waiting.current.delete(id); no(new Error(reason(e))); }
  });
  /** Brings every file copied on the remote computer, folders included, piece by piece so that size does not matter to memory. */
  const fetchAll = async (where: 'folder' | 'clipboard') => {
    if (busy) return;
    const list = remote, total = list.reduce((a, f) => a + f.size, 0);
    let id: string | null = null, done = 0;
    try {
      id = await call('save:begin', where);
      if (!id) return;
      setBusy('0%');
      for (const f of list) {
        if (f.dir) { await call('save:write', id, f.name, null); continue; }
        const h = await request(f, 1, 0, 8), size = Number(new DataView(h.buffer, h.byteOffset).getBigUint64(0, true));
        if (size > MAX_FILE) throw new Error(L('Los archivos de más de 2 GB se copian mejor por SFTP o una carpeta compartida.', 'Files over 2 GB are better copied over SFTP or a shared folder.'));
        if (!size) await call('save:write', id, f.name, new Uint8Array());
        for (let p = 0; p < size;) {
          const d = await request(f, 2, p, Math.min(CHUNK, size - p));
          if (!d.length) throw new Error(L('La copia se cortó antes de terminar.', 'The copy ended early.'));
          await call('save:write', id, f.name, d);
          p += d.length; done += d.length; setBusy(`${Math.min(99, Math.round(100 * done / Math.max(total, size, 1)))}%`);
        }
      }
      const at = await call('save:end', id, true); id = null;
      if (where === 'clipboard') { stamp.current = (await call('clip:get', ''))?.stamp ?? ''; setRemote([]); toast(L('Listo: pégalos en cualquier carpeta de este equipo', 'Ready: paste them in any folder on this computer')); }
      else { setRemote([]); toast(L(`Guardado en ${at}`, `Saved to ${at}`)); }
    } catch (e) { if (id) call('save:end', id, false).catch(() => {}); fail(e); } finally { setBusy(null); }
  };

  const share = async (readOnly: boolean) => {
    const folder = await call('app:pickFolder');
    if (!folder || !ses.current) return;
    const { drives: l, missing } = await call('drive:open', sid, [{ path: folder, readOnly }]);
    if (missing.length) throw new Error(L('No se puede leer esa carpeta.', 'That folder cannot be read.'));
    for (const d of l) { drives.current.set(d.id, d); ses.current.invokeExtension(new Extension('add_drive', { deviceId: d.id, name: d.name })); }
    canvas.current?.focus();
  };
  const unshare = (d: SharedDrive) => { try { ses.current?.invokeExtension(new Extension('remove_drive', { deviceId: d.id })); } catch { /* closing */ } setShared(l => l.filter(x => x.id !== d.id)); call('drive:stop', sid, d.id).catch(fail); };

  // One pixel and back resets the idle clock of Windows without touching what is on the screen, also in view only mode.
  useKeep(tab, () => {
    const s = ses.current, { x, y, at, buttons } = last.current;
    if (!s || buttons || Date.now() - at < 5000) return;
    for (const dx of [x ? -1 : 1, 0]) { const tx = new InputTransaction(); tx.addEvent(DeviceEvent.mouseMove(x + dx, y)); try { s.applyInputs(tx); } catch { /* closing */ } }
  });

  const hands: Hands = {
    canvas: () => canvas.current,
    move: (x, y) => { last.current = { ...last.current, x, y, at: Date.now() }; send(DeviceEvent.mouseMove(x, y)); },
    button: (n, down, x, y) => send(DeviceEvent.mouseMove(x, y), down ? DeviceEvent.mouseButtonPressed(n) : DeviceEvent.mouseButtonReleased(n)),
    wheel: (v, up) => send(DeviceEvent.wheelRotations(v, up ? 120 : -120, 0)),
    key: (c, _s, down) => send(down ? DeviceEvent.keyPressed(SCAN[c]!) : DeviceEvent.keyReleased(SCAN[c]!)),
    char: c => send(DeviceEvent.unicodePressed(c), DeviceEvent.unicodeReleased(c)),
    // Goes straight to the remote computer: the clipboard of this one keeps what the person had.
    ...(o.clipboard !== false ? { put: async (t: string) => { const d = new ClipboardData(); d.addText('text/plain', t); await ses.current?.onClipboardPaste(d); }, copied: () => copied.current } : {}),
  };
  const toggleWall = (on: boolean) => { patchTab(tab.id, { wall: on }); reconnect(tab.id); };
  const mine = multi?.regions.find(r => r.here);
  return <div className={`desk ${multi ? 'multi' : scale}`} ref={box} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); dropped(e.dataTransfer).then(l => offer.current(l), fail); }}>
    <canvas ref={canvas} tabIndex={0} style={multi && mine ? { left: -mine.x / multi.density, top: -mine.y / multi.density, width: multi.width / multi.density, height: multi.height / multi.density } : undefined} aria-label={tab.item.name} />
    <SessionCover tab={tab} native />
    {tab.state === 'open' && <DesktopBar tab={tab} hands={hands} wall={multi ? () => toggleWall(false) : undefined} scale={scale} setScale={setScale} shot={canvas} keys={[
      { label: 'Ctrl+Alt+Supr', run: () => chord('ControlLeft', 'AltLeft', 'Delete') }, { label: L('Tecla Windows', 'Windows key'), run: () => chord('MetaLeft') },
      { label: 'Alt+Tab', run: () => chord('AltLeft', 'Tab') }, { label: L('Administrador de tareas', 'Task Manager'), run: () => chord('ControlLeft', 'ShiftLeft', 'Escape') }, { label: 'Win+R', run: () => chord('MetaLeft', 'KeyR') }]}>
      <IconBtn label={shared.length ? L('Carpetas compartidas', 'Shared folders') : L('Compartir una carpeta', 'Share a folder')} on={shared.length > 0} onClick={e => menu(e, [{ label: L('Compartir una carpeta…', 'Share a folder…'), run: () => { share(false).catch(fail); } }, { label: L('Compartir solo para leer…', 'Share as read only…'), run: () => { share(true).catch(fail); } }, ...(shared.length ? [{ label: '', sep: true }] : []), ...shared.map(d => ({ label: L(`Dejar de compartir "${d.name}"`, `Stop sharing "${d.name}"`), run: () => unshare(d) }))])}><HardDrive size={15} /></IconBtn>
      {o.rdpSound !== false && <IconBtn label={muted ? L('Activar el sonido', 'Turn sound on') : L('Silenciar', 'Mute')} on={muted} onClick={() => { if (speaker.current) speaker.current.muted = !muted; setMuted(!muted); }}>{muted ? <VolumeX size={15} /> : <Volume2 size={15} />}</IconBtn>}
      {hears && <IconBtn label={hush ? L('Activar el micrófono', 'Turn the microphone on') : L('El equipo remoto te escucha. Silenciar el micrófono', 'The remote computer hears you. Mute the microphone')} className={hush ? '' : 'rec'} on={!hush} onClick={() => { if (mic.current) mic.current.muted = !hush; setHush(!hush); }}>{hush ? <MicOff size={15} /> : <MicOn size={15} />}</IconBtn>}
      {!inBrowser && <IconBtn label={multi ? L('Volver a un solo monitor', 'Back to one monitor') : L('Usar todos los monitores (vuelve a conectar)', 'Use every monitor (connects again)')} on={!!multi} onClick={() => { if (multi) toggleWall(false); else call('screen:list').then(l => { if (l.length < 2) toast(L('Este equipo solo tiene un monitor.', 'This computer has only one monitor.')); else toggleWall(true); }, fail); }}>{multi ? <Monitor size={15} /> : <MonitorUp size={15} />}</IconBtn>}
    </DesktopBar>}
    {remote.length > 0 && <div className="rfiles"><b>{L('Archivos copiados en el equipo remoto', 'Files copied on the remote computer')}</b>
      <ul>{remote.slice(0, 100).map(f => <li key={f.index}>{f.name}<small>{f.dir ? L('carpeta', 'folder') : f.size ? bytes(f.size) : ''}</small></li>)}</ul>
      <button type="button" className="primary" disabled={!!busy} onClick={() => void fetchAll('clipboard')}><ClipboardCopy size={14} />{L('Copiar a este equipo', 'Copy to this computer')}</button>
      <button type="button" disabled={!!busy} onClick={() => void fetchAll('folder')}><FolderDown size={14} />{inBrowser ? L('Guardar en Descargas', 'Save to Downloads') : L('Guardar en una carpeta…', 'Save to a folder…')}</button>
      <footer>{busy}<button type="button" onClick={() => setRemote([])}>{L('Ocultar', 'Hide')}</button></footer></div>}
  </div>;
}
