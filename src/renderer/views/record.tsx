import { useEffect, useRef, type RefObject } from 'react';
import { Circle } from 'lucide-react';
import { call, L } from '../bridge.ts';
import { fail, get, patchTab, toast, type Tab } from '../store.ts';
import { IconBtn } from '../ui/kit.tsx';

const FPS = 10, WIDEST = 2560;

/** Films the picture of a remote desktop. Pieces go to disk every two seconds, so memory does not grow and a crash loses little. */
async function film(tab: Tab, picture: () => HTMLCanvasElement | null | undefined): Promise<() => void> {
  const first = picture();
  if (!first?.width) throw new Error(L('Todavía no hay imagen que grabar.', 'There is no picture to record yet.'));
  const id = await call('rec:begin', tab.id, tab.item.id);
  // A canvas of its own with a fixed size: the remote desktop may change resolution halfway.
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2), k = Math.min(1, WIDEST / first.width);
  const film = document.createElement('canvas'), g = film.getContext('2d', { alpha: false })!;
  film.width = even(first.width * k); film.height = even(first.height * k);
  const paint = () => {
    const c = picture();
    if (!c?.width || !c.height) return;
    const s = Math.min(film.width / c.width, film.height / c.height), w = c.width * s, h = c.height * s;
    if (w < film.width - 1 || h < film.height - 1) g.clearRect(0, 0, film.width, film.height);
    g.drawImage(c, (film.width - w) / 2, (film.height - h) / 2, w, h);
  };
  paint();
  const timer = setInterval(paint, 1000 / FPS), stream = film.captureStream(FPS);
  const mimeType = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find(m => MediaRecorder.isTypeSupported(m));
  const rec = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 1_800_000 });
  let queue: Promise<unknown> = Promise.resolve(), over = false;
  const stop = () => { if (over) return; over = true; clearInterval(timer); if (rec.state !== 'inactive') rec.stop(); patchTab(tab.id, { rec: false }); };
  rec.ondataavailable = e => { if (e.data.size) queue = queue.then(async () => call('rec:write', id, new Uint8Array(await e.data.arrayBuffer()))).catch((x: unknown) => { if (!over) { stop(); fail(x); } }); };
  rec.onstop = () => { stream.getTracks().forEach(t => t.stop()); void queue.then(() => call('rec:end', id)).catch(() => {}); };
  rec.start(2000);
  patchTab(tab.id, { rec: true });
  return stop;
}

export function RecordButton({ tab, shot }: { tab: Tab; shot: RefObject<HTMLElement | null> }) {
  const live = useRef<(() => void) | null>(null), gone = useRef(false);
  const picture = () => shot.current instanceof HTMLCanvasElement ? shot.current : shot.current?.querySelector('canvas');
  const start = async () => { const stop = await film(tab, picture); if (gone.current) stop(); else live.current = stop; };
  useEffect(() => {
    gone.current = false;
    // The first picture needs a moment to arrive.
    const t = (tab.item.options.autoRecord ?? get().doc?.settings.recordAll) ? setTimeout(() => { start().catch(fail); }, 700) : undefined;
    return () => { gone.current = true; clearTimeout(t); live.current?.(); live.current = null; };
  }, []);
  return <IconBtn label={tab.rec ? L('Detener la grabación', 'Stop recording') : L('Grabar la sesión', 'Record the session')} on={!!tab.rec} className={tab.rec ? 'rec' : ''} onClick={() => {
    if (tab.rec) { live.current?.(); live.current = null; toast(L('Grabación guardada. Está en Actividad.', 'Recording saved. You will find it in Activity.')); } else start().catch(fail);
  }}><Circle size={14} fill={tab.rec ? 'currentColor' : 'none'} /></IconBtn>;
}
