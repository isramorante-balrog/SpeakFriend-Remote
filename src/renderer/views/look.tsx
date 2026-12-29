import { Sparkles } from 'lucide-react';
import type { Terminal } from '@xterm/xterm';
import type { HostStats } from '../../shared/types.ts';
import { L } from '../bridge.ts';
import { act, askAi, type AiImage, type Tab } from '../store.ts';
import { IconBtn } from '../ui/kit.tsx';

/** Services shrink bigger pictures anyway, and charge for them. */
const EDGE = 1568, HEAVY = 3 << 20, LINES = 80;

export async function fromCanvas(c: HTMLCanvasElement | ImageBitmap | HTMLImageElement): Promise<AiImage> {
  const k = Math.min(1, EDGE / Math.max(c.width, c.height)), o = document.createElement('canvas'), g = o.getContext('2d', { alpha: false })!;
  o.width = Math.max(1, Math.round(c.width * k)); o.height = Math.max(1, Math.round(c.height * k));
  // A page without a background comes out transparent, and would turn black.
  g.fillStyle = '#fff'; g.fillRect(0, 0, o.width, o.height);
  g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, o.width, o.height);
  const pack = (type: AiImage['type'], q?: number) => new Promise<Blob>((ok, no) => o.toBlob(b => b ? ok(b) : no(new Error(L('No se pudo leer la imagen.', 'The picture could not be read.'))), type, q));
  let type: AiImage['type'] = 'image/png', b = await pack(type);
  if (b.size > HEAVY) { type = 'image/jpeg'; b = await pack(type, 0.88); }
  return { data: new Uint8Array(await b.arrayBuffer()), type, url: o.toDataURL(type, 0.88) };
}
/** Not with fetch, which the security policy of the window blocks for these addresses. */
export async function fromUrl(u: string): Promise<AiImage> { const m = new Image(); m.src = u; await m.decode(); return fromCanvas(m); }

/** Smaller, for apps that take little at a time. */
export async function slim(i: AiImage, max: number): Promise<AiImage> {
  if (i.data.length <= max) return i;
  const m = await createImageBitmap(new Blob([i.data as BlobPart], { type: i.type })), o = document.createElement('canvas'), g = o.getContext('2d', { alpha: false })!;
  try {
    for (let k = 1; ; k *= 0.8) {
      o.width = Math.round(m.width * k); o.height = Math.round(m.height * k); g.imageSmoothingQuality = 'high'; g.drawImage(m, 0, 0, o.width, o.height);
      const b = await new Promise<Blob | null>(ok => o.toBlob(ok, 'image/jpeg', 0.85));
      if (b && (b.size <= max || k < 0.3)) return { data: new Uint8Array(await b.arrayBuffer()), type: 'image/jpeg', url: o.toDataURL('image/jpeg', 0.85) };
    }
  } finally { m.close(); }
}
/** Takes out what a terminal would obey or a person could not see. */
export const tidy = (s: string): string => s.replace(/\r\n?/g, '\n').replace(/[\0-\x08\x0b-\x1f\x7f-\x9f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g, '').replace(/\t/g, ' ').trim();

/** What is selected, or the last lines. Lines that the screen had cut are joined again, so a key in two pieces is still recognised. */
export function readTerm(t: Terminal, s: HostStats | null): string {
  const head = s ? `CPU ${s.cpu}% · RAM ${s.mem}% · ${L('Disco', 'Disk')} ${s.disk}% · ${L('Carga', 'Load')} ${s.load.toFixed(2)}\n` : '';
  if (t.hasSelection() && t.getSelection().trim()) return head + t.getSelection().trimEnd();
  const b = t.buffer.active, out: string[] = [];
  for (let y = b.length - 1; y >= 0 && out.length < LINES; y--) {
    let line = b.getLine(y), text = line?.translateToString(true) ?? '';
    while (line?.isWrapped && y > 0) { line = b.getLine(--y); text = (line?.translateToString(false) ?? '') + text; }
    if (text.trim() || out.length) out.push(text.trimEnd());
  }
  const text = out.reverse().join('\n').trim();
  return text ? head + text : '';
}

export const AiButton = ({ tab, size = 15 }: { tab: Tab; size?: number }) => <IconBtn label={L('Preguntar a la IA', 'Ask the AI')} disabled={tab.state !== 'open'} onClick={act(() => askAi(tab))}><Sparkles size={size} /></IconBtn>;
