import type { Screen } from '../../shared/types.ts';
import { call } from '../bridge.ts';

export interface Region { id: string; here: boolean; x: number; y: number; w: number; h: number }
export interface Wall { width: number; height: number; regions: Region[]; /** Remote pixels for each point of the screen. */ density: number; layout: Int32Array }

/** How the screens of this computer look to the remote one. The screen with the app is the main one and sits at 0,0. */
export function wall(list: Screen[]): Wall | null {
  const here = list.find(s => s.here);
  if (!here || list.length < 2) return null;
  // With different scales the edges would not meet in real pixels, so points are used for all of them.
  const density = list.every(s => s.scale === here.scale) ? here.scale : 1, px = (n: number) => Math.round(n * density);
  const even = (n: number) => Math.floor(px(n) / 2) * 2;
  const at = list.map(s => ({ id: s.id, here: s.here, x: px(s.x - here.x), y: px(s.y - here.y), w: even(s.width), h: even(s.height) }));
  const left = Math.min(...at.map(r => r.x)), top = Math.min(...at.map(r => r.y));
  return {
    density, width: Math.max(...at.map(r => r.x + r.w)) - left, height: Math.max(...at.map(r => r.y + r.h)) - top,
    regions: at.map(r => ({ ...r, x: r.x - left, y: r.y - top })),
    layout: new Int32Array(at.flatMap(r => [r.x, r.y, r.x + r.w - 1, r.y + r.h - 1, r.here ? 1 : 0])),
  };
}

/** Covers the other screens with windows that show their part of the desktop. */
export function openWall(w: Wall, from: HTMLCanvasElement, name: string, wire: (el: HTMLCanvasElement, r: Region) => () => void): { close(): void; each(f: (c: HTMLCanvasElement) => void): void } {
  const open = w.regions.filter(r => !r.here).map(r => {
    const win = window.open('about:blank', `monitor:${r.id}`);
    if (!win) return null;
    const c = win.document.createElement('canvas'), g = c.getContext('2d', { alpha: false })!;
    c.width = r.w; c.height = r.h; c.tabIndex = 0;
    win.document.title = name;
    Object.assign(win.document.body.style, { margin: '0', background: '#000', overflow: 'hidden' });
    Object.assign(c.style, { display: 'block', width: '100vw', height: '100vh', outline: 'none' });
    win.document.body.append(c);
    const off = wire(c, r);
    let on = true;
    const draw = () => { if (!on || win.closed) return; g.drawImage(from, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h); win.requestAnimationFrame(draw); };
    draw();
    return { c, close: () => { on = false; off(); win.close(); } };
  }).filter(x => x !== null);
  void call('screen:full', true).catch(() => {});
  return { close: () => { open.forEach(x => x.close()); void call('screen:full', false).catch(() => {}); }, each: f => open.forEach(x => f(x.c)) };
}
