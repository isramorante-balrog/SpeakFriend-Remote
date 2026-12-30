import type { DriveCall, DriveDone } from '../../shared/types.ts';
import { SCAN } from './keys.ts';

/** What each kind of desktop offers so that Claude can use it. Positions are pixels of the remote screen. */
export interface Hands {
  canvas(): HTMLCanvasElement | null | undefined;
  move(x: number, y: number): void;
  button(n: 0 | 1 | 2, down: boolean, x: number, y: number): void;
  /** One notch of the wheel. Up and right are positive. */
  wheel(vertical: boolean, up: boolean, x: number, y: number): void;
  key(code: string, sym: number, down: boolean): void;
  char(c: string): void;
  /** Puts text on the remote clipboard. Missing when the session does not share it. */
  put?(text: string): Promise<void>;
  /** Counts what the remote computer copied since the session opened, with the last text. */
  copied?(): { n: number; text: string };
}

const pause = (ms: number) => new Promise<void>(ok => { setTimeout(ok, ms); });
/** Good enough to read a desktop, and cheap: about 1,400 tokens for a wide screen. */
const EDGE = 1366, AREA = 1366 * 854, HEAVY = 260 << 10;
export function fit(w: number, h: number): { w: number; h: number } { const k = Math.min(1, EDGE / Math.max(w, h), Math.sqrt(AREA / (w * h))); return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) }; }

/** Names of keys as Claude writes them, to the position on the keyboard and the X11 symbol. */
const KEYS: Record<string, [string, number]> = {
  return: ['Enter', 0xff0d], enter: ['Enter', 0xff0d], kp_enter: ['NumpadEnter', 0xff8d], tab: ['Tab', 0xff09], escape: ['Escape', 0xff1b], esc: ['Escape', 0xff1b], backspace: ['Backspace', 0xff08], delete: ['Delete', 0xffff], del: ['Delete', 0xffff], insert: ['Insert', 0xff63],
  space: ['Space', 0x20], home: ['Home', 0xff50], end: ['End', 0xff57], page_up: ['PageUp', 0xff55], pageup: ['PageUp', 0xff55], prior: ['PageUp', 0xff55], page_down: ['PageDown', 0xff56], pagedown: ['PageDown', 0xff56], next: ['PageDown', 0xff56],
  left: ['ArrowLeft', 0xff51], up: ['ArrowUp', 0xff52], right: ['ArrowRight', 0xff53], down: ['ArrowDown', 0xff54], menu: ['ContextMenu', 0xff67], print: ['PrintScreen', 0xff61], caps_lock: ['CapsLock', 0xffe5],
  ctrl: ['ControlLeft', 0xffe3], control: ['ControlLeft', 0xffe3], control_l: ['ControlLeft', 0xffe3], control_r: ['ControlRight', 0xffe4], shift: ['ShiftLeft', 0xffe1], shift_l: ['ShiftLeft', 0xffe1], shift_r: ['ShiftRight', 0xffe2], alt: ['AltLeft', 0xffe9], alt_l: ['AltLeft', 0xffe9], alt_r: ['AltRight', 0xffea], option: ['AltLeft', 0xffe9],
  super: ['MetaLeft', 0xffeb], super_l: ['MetaLeft', 0xffeb], super_r: ['MetaRight', 0xffec], win: ['MetaLeft', 0xffeb], windows: ['MetaLeft', 0xffeb], cmd: ['MetaLeft', 0xffeb], command: ['MetaLeft', 0xffeb], meta: ['MetaLeft', 0xffeb],
  minus: ['Minus', 0x2d], plus: ['Equal', 0x3d], equal: ['Equal', 0x3d], comma: ['Comma', 0x2c], period: ['Period', 0x2e], slash: ['Slash', 0x2f], backslash: ['Backslash', 0x5c], semicolon: ['Semicolon', 0x3b], apostrophe: ['Quote', 0x27], grave: ['Backquote', 0x60], bracketleft: ['BracketLeft', 0x5b], bracketright: ['BracketRight', 0x5d],
  '-': ['Minus', 0x2d], '=': ['Equal', 0x3d], ',': ['Comma', 0x2c], '.': ['Period', 0x2e], '/': ['Slash', 0x2f], '\\': ['Backslash', 0x5c], ';': ['Semicolon', 0x3b], '\'': ['Quote', 0x27], '`': ['Backquote', 0x60], '[': ['BracketLeft', 0x5b], ']': ['BracketRight', 0x5d], ' ': ['Space', 0x20],
};
for (let i = 1; i <= 12; i++) KEYS[`f${i}`] = [`F${i}`, 0xffbd + i];
for (let i = 0; i <= 9; i++) KEYS[String(i)] = [`Digit${i}`, 0x30 + i];
for (const c of 'abcdefghijklmnopqrstuvwxyz') KEYS[c] = [`Key${c.toUpperCase()}`, c.charCodeAt(0)];
export function chord(s: string): [string, number][] {
  const parts = s === '+' ? ['plus'] : s.split(/\s*\+\s*/).filter(Boolean);
  if (!parts.length) throw new Error('No key was given.');
  return parts.map(p => { const k = KEYS[p.toLowerCase()]; if (!k || !(k[0] in SCAN)) throw new Error(`Unknown key: ${p}`); return k; });
}
export const symOf = (c: string): number => { const n = c.codePointAt(0)!; return n < 0x100 ? n : 0x1000000 + n; };

/** Claude's hands on one desktop. It remembers the size of the last picture, because every position comes from it. */
export class Driver {
  private shown?: { w: number; h: number; cw: number; ch: number };
  private at = { x: 0, y: 0 };
  private held = new Map<string, () => void>();
  private seen = 0;
  constructor(private h: Hands, private halted: () => boolean) { this.seen = h.copied?.().n ?? 0; }

  /** Lets go of everything, so that nothing stays pressed when it stops half way. */
  release(): void { for (const f of [...this.held.values()].reverse()) { try { f(); } catch { /* closing */ } } this.held.clear(); }
  private check(): void { if (this.halted()) throw new Error('Not finished: the person took control.'); }
  private point(p?: [number, number]): { x: number; y: number } {
    if (!p) return this.at;
    const c = this.h.canvas(), s = this.shown;
    if (!s || !c) throw new Error('Take a screenshot first.');
    if (c.width !== s.cw || c.height !== s.ch) throw new Error('The size of the remote screen changed. Take a new screenshot first.');
    if (!Array.isArray(p) || !p.every(Number.isFinite) || p[0] < 0 || p[1] < 0 || p[0] > s.w || p[1] > s.h) throw new Error(`That position is outside the screen of ${s.w}x${s.h}.`);
    return { x: Math.min(s.cw - 1, Math.round(p[0] * s.cw / s.w)), y: Math.min(s.ch - 1, Math.round(p[1] * s.ch / s.h)) };
  }
  private async go(p?: [number, number]): Promise<void> { this.at = this.point(p); this.h.move(this.at.x, this.at.y); await pause(40); this.check(); }
  private press(n: 0 | 1 | 2, down: boolean): void {
    const id = `b${n}`;
    if (down) this.held.set(id, () => this.h.button(n, false, this.at.x, this.at.y)); else this.held.delete(id);
    this.h.button(n, down, this.at.x, this.at.y);
  }
  private keys(l: [string, number][], down: boolean): void { for (const [c, s] of down ? l : [...l].reverse()) { if (down) this.held.set(c, () => this.h.key(c, s, false)); else this.held.delete(c); this.h.key(c, s, down); } }
  private async click(c: DriveCall, n: 0 | 1 | 2, times: number): Promise<void> {
    const mods = c.input.text ? chord(c.input.text) : [];
    await this.go(c.input.coordinate);
    this.keys(mods, true);
    for (let i = 0; i < times; i++) { this.press(n, true); await pause(45); this.press(n, false); await pause(60); }
    this.keys(mods, false);
  }

  private async pack(x: number, y: number, w: number, h: number, out: { w: number; h: number }): Promise<DriveDone> {
    const c = this.h.canvas()!, o = document.createElement('canvas'), g = o.getContext('2d', { alpha: false })!;
    o.width = out.w; o.height = out.h; g.imageSmoothingQuality = 'high'; g.drawImage(c, x, y, w, h, 0, 0, out.w, out.h);
    const blob = (t: 'image/png' | 'image/jpeg') => new Promise<Blob>((ok, no) => o.toBlob(b => b ? ok(b) : no(new Error('The screen could not be read.')), t, 0.86));
    let type: 'image/png' | 'image/jpeg' = 'image/png', b = await blob(type);
    if (b.size > HEAVY) { type = 'image/jpeg'; b = await blob(type); }
    return { image: new Uint8Array(await b.arrayBuffer()), type };
  }
  /** Waits until the picture stops changing, up to a limit, so that Claude does not see a window half open. */
  private async settle(): Promise<void> {
    const o = document.createElement('canvas'); o.width = 96; o.height = 54;
    const g = o.getContext('2d', { alpha: false, willReadFrequently: true })!, small = () => { const c = this.h.canvas(); if (c?.width) g.drawImage(c, 0, 0, 96, 54); return g.getImageData(0, 0, 96, 54).data; };
    await pause(350);
    let was = small();
    for (let i = 0, still = 0; i < 9 && still < 2; i++) {
      await pause(200);
      const now = small(); let moved = 0;
      for (let k = 0; k < now.length; k += 4) if (Math.abs(now[k]! - was[k]!) + Math.abs(now[k + 1]! - was[k + 1]!) + Math.abs(now[k + 2]! - was[k + 2]!) > 40) moved++;
      still = moved > 12 ? 0 : still + 1; was = now;
    }
  }

  async do(c: DriveCall): Promise<DriveDone> {
    const i = c.input, cv = this.h.canvas();
    if (!cv?.width) return { gone: true };
    try {
      if (c.name !== 'screenshot') this.check();
      switch (c.name) {
        case 'screenshot': { await this.settle(); const k = this.h.canvas()!, s = fit(k.width, k.height); this.shown = { ...s, cw: k.width, ch: k.height }; return await this.pack(0, 0, k.width, k.height, s); }
        case 'zoom': {
          const r = i.region; if (!r || r.length !== 4) throw new Error('The region needs four numbers.');
          const a = this.point([r[0], r[1]]), b = this.point([r[2], r[3]]), w = b.x - a.x, h = b.y - a.y;
          if (w < 2 || h < 2) throw new Error('That region is empty.');
          const s = this.shown!, k = Math.min(s.w / w, s.h / h, 4);
          return await this.pack(a.x, a.y, w, h, { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) });
        }
        case 'cursor_position': { const s = this.shown; return { text: s ? `X=${Math.round(this.at.x * s.w / s.cw)}, Y=${Math.round(this.at.y * s.h / s.ch)}` : 'X=0, Y=0' }; }
        case 'mouse_move': await this.go(i.coordinate); break;
        case 'left_click': await this.click(c, 0, 1); break;
        case 'double_click': await this.click(c, 0, 2); break;
        case 'triple_click': await this.click(c, 0, 3); break;
        case 'right_click': await this.click(c, 2, 1); break;
        case 'middle_click': await this.click(c, 1, 1); break;
        case 'left_mouse_down': this.press(0, true); break;
        case 'left_mouse_up': this.press(0, false); break;
        case 'left_click_drag': {
          const mods = i.text ? chord(i.text) : [], to = this.point(i.coordinate); await this.go(i.start_coordinate);
          const from = this.at; this.keys(mods, true); this.press(0, true); await pause(80);
          // Windows only starts to drag after some movement.
          for (let n = 1; n <= 12; n++) { this.check(); this.at = { x: Math.round(from.x + (to.x - from.x) * n / 12), y: Math.round(from.y + (to.y - from.y) * n / 12) }; this.h.move(this.at.x, this.at.y); await pause(20); }
          await pause(80); this.press(0, false); this.keys(mods, false); break;
        }
        case 'scroll': {
          const mods = i.text ? chord(i.text) : [], d = i.scroll_direction ?? 'down', n = Math.max(1, Math.min(50, Math.round(i.scroll_amount ?? 3)));
          await this.go(i.coordinate); this.keys(mods, true);
          for (let k = 0; k < n; k++) { this.check(); this.h.wheel(d === 'up' || d === 'down', d === 'up' || d === 'right', this.at.x, this.at.y); await pause(25); }
          this.keys(mods, false); break;
        }
        case 'key': {
          const l = chord(i.text ?? '');
          for (let k = Math.max(1, Math.min(100, Math.round(i.repeat ?? 1))); k > 0; k--) { this.check(); this.keys(l, true); await pause(35); this.keys(l, false); await pause(35); }
          break;
        }
        case 'hold_key': { const l = chord(i.text ?? ''), end = Date.now() + Math.min(30, i.duration ?? 1) * 1000; this.keys(l, true); while (Date.now() < end) { this.check(); await pause(50); } this.keys(l, false); break; }
        case 'type':
          for (const x of (i.text ?? '').replace(/\r\n?/g, '\n')) { this.check(); if (x === '\n' || x === '\t') { const l = chord(x === '\n' ? 'enter' : 'tab'); this.keys(l, true); this.keys(l, false); } else this.h.char(x); await pause(12); }
          break;
        case 'wait': { const end = Date.now() + Math.min(60, Math.max(0, i.duration ?? 1)) * 1000; while (Date.now() < end) { this.check(); await pause(100); } break; }
        case 'put_clipboard': if (!this.h.put) throw new Error('This session does not share the clipboard. Type the text instead.'); await this.h.put(i.text ?? ''); await pause(300); break;
        case 'read_clipboard': {
          if (!this.h.copied) throw new Error('This session does not share the clipboard. Read the screen instead.');
          for (let k = 0; k < 20 && this.h.copied().n === this.seen; k++) { this.check(); await pause(100); }
          const got = this.h.copied();
          // What was there before belongs to the person, not to the task.
          if (got.n === this.seen) throw new Error('Nothing new was copied on the remote computer.');
          this.seen = got.n; return { text: got.text };
        }
        default: throw new Error('This action does not exist here.');
      }
      return { text: 'OK' };
    } catch (e) { this.release(); return { error: e instanceof Error ? e.message : String(e) }; }
  }
}
