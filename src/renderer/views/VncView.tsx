import { useEffect, useRef, useState } from 'react';
import NoVNC from '@novnc/novnc';
import { call, L } from '../bridge.ts';
import { ask, confirm, patchTab, type Tab } from '../store.ts';
import { useKeep } from './keep.tsx';
import { symOf, type Hands } from './drive.ts';
import { DesktopBar, SessionCover } from './DesktopBar.tsx';

class RFB extends NoVNC {
  /** Pointer events in pixels of the remote screen, whatever size it has here. */
  point(x: number, y: number, mask: number): void { if (this._rfbConnectionState === 'connected') NoVNC.messages.pointerEvent(this._sock, x, y, mask); }
  /** Moves the pointer a pixel and back, also in view only mode, where noVNC sends nothing. */
  nudge(): void {
    const { x = 0, y = 0 } = this._mousePos;
    if (this._rfbConnectionState !== 'connected' || this._mouseButtonMask) return;
    for (const dx of [x ? -1 : 1, 0]) NoVNC.messages.pointerEvent(this._sock, this._display.absX(x) + dx, this._display.absY(y), 0);
  }
}

export function VncView({ tab, focused }: { tab: Tab; focused: boolean }) {
  const box = useRef<HTMLDivElement>(null), rfb = useRef<RFB>(null), copied = useRef({ n: 0, text: '' });
  const o = tab.item.options;
  const [scale, setScale] = useState(o.scale ?? 'fit');
  const sid = `${tab.id}#${tab.nonce}`;
  const apply = (r: RFB, s: typeof scale) => { r.scaleViewport = s === 'fit'; r.resizeSession = s === 'dynamic'; r.clipViewport = false; };

  useEffect(() => {
    let off = false, r: RFB | null = null, why = '', opened = false, last = '';
    const finish = (state: 'closed' | 'error', detail?: string) => { rfb.current = null; if (!off) patchTab(tab.id, { state, detail }); };
    const push = () => { if (r && opened && o.clipboard !== false && !o.viewOnly) void call('clip:read').then(t => { if (t && t !== last) { last = t; r?.clipboardPasteFrom(t); } }); };
    (async () => {
      const t = await call('desk:open', sid, tab.item.id);
      if (off) return;
      r = new RFB(box.current!, t.url, { shared: o.vncShared !== false, credentials: { username: t.username, password: t.password } });
      rfb.current = r;
      r.background = 'transparent'; r.viewOnly = !!o.viewOnly; r.qualityLevel = o.vncQuality ?? 7; r.compressionLevel = 2; r.showDotCursor = true;
      apply(r, scale);
      r.addEventListener('connect', () => { opened = true; patchTab(tab.id, { state: 'open' }); call('desk:result', tab.item.id, true, undefined, sid).catch(() => {}); push(); r?.focus(); });
      r.addEventListener('securityfailure', e => { why = L('El servidor VNC rechazó la contraseña.', 'The VNC server rejected the password.') + ' ' + ((e as CustomEvent<{ reason?: string }>).detail.reason ?? ''); });
      r.addEventListener('credentialsrequired', e => {
        const types = (e as CustomEvent<{ types: string[] }>).detail.types;
        void (async () => {
          const username = types.includes('username') ? await ask('VNC', L('Usuario', 'Username'), t.username) : '';
          const password = username === null ? null : await ask('VNC', L('Contraseña', 'Password'), '', true);
          if (username === null || password === null) { why = 'CANCELLED'; r?.disconnect(); } else r?.sendCredentials({ username, password, target: tab.item.host });
        })();
      });
      // RSA-AES servers show a key that the person has to confirm.
      r.addEventListener('serververification', e => {
        const d = (e as CustomEvent<{ publickey?: Uint8Array }>).detail;
        void crypto.subtle.digest('SHA-1', new Uint8Array(d.publickey ?? [])).then(h => confirm(L('¿Confías en este servidor VNC?', 'Do you trust this VNC server?'), [...new Uint8Array(h)].slice(0, 8).map(x => x.toString(16).padStart(2, '0')).join('-'), L('Confiar', 'Trust'))).then(y => { if (y) r?.approveServer(); else { why = 'CANCELLED'; r?.disconnect(); } });
      });
      r.addEventListener('clipboard', e => { if (o.clipboard !== false) { last = (e as CustomEvent<{ text: string }>).detail.text; copied.current = { n: copied.current.n + 1, text: last }; void call('clip:write', last); } });
      r.addEventListener('disconnect', e => {
        const clean = (e as CustomEvent<{ clean: boolean }>).detail.clean;
        // Closing it twice is an error for the library.
        r = null;
        if (off) return;
        if (opened) return finish(clean ? 'closed' : 'error', clean ? undefined : L('Se perdió la conexión con el servidor.', 'The connection to the server was lost.'));
        call('desk:result', tab.item.id, false, t.url).then(() => { const m = why || L('El servidor VNC no completó la conexión.', 'The VNC server did not complete the connection.'); void call('desk:result', tab.item.id, false, m).catch(() => {}); finish(why === 'CANCELLED' ? 'closed' : 'error', m); }, (x: Error) => finish(x.message === 'CANCELLED' ? 'closed' : 'error', x.message));
      });
    })().catch((e: Error) => finish(e.message === 'CANCELLED' ? 'closed' : 'error', e.message));
    addEventListener('focus', push);
    const el = box.current!; el.addEventListener('focusin', push);
    return () => { off = true; removeEventListener('focus', push); el.removeEventListener('focusin', push); try { r?.disconnect(); } catch { /* gone */ } rfb.current = null; el.replaceChildren(); };
  }, [sid]);
  useEffect(() => { if (rfb.current) apply(rfb.current, scale); }, [scale]);
  useEffect(() => { if (!focused || tab.state !== 'open') return; const t = setTimeout(() => rfb.current?.focus()); return () => clearTimeout(t); }, [focused, tab.state]);

  // One pixel and back: enough for the other side to see activity without touching anything.
  useKeep(tab, () => rfb.current?.nudge());
  const key = (k: number, c: string) => { rfb.current?.sendKey(k, c); rfb.current?.focus(); };
  const mask = useRef(0), hands: Hands = {
    canvas: () => box.current?.querySelector('canvas'),
    move: (x, y) => rfb.current?.point(x, y, mask.current),
    button: (n, down, x, y) => { mask.current = down ? mask.current | 1 << n : mask.current & ~(1 << n); rfb.current?.point(x, y, mask.current); },
    wheel: (v, up, x, y) => { const b = v ? up ? 8 : 16 : up ? 64 : 32; rfb.current?.point(x, y, mask.current | b); rfb.current?.point(x, y, mask.current); },
    key: (c, s, down) => rfb.current?.sendKey(s, c, down),
    char: c => rfb.current?.sendKey(symOf(c), null),
    ...(o.clipboard !== false ? { put: t => { rfb.current?.clipboardPasteFrom(t); return Promise.resolve(); }, copied: () => copied.current } : {}),
  };
  return <div className={`desk vnc ${scale}`}>
    <div className="vnc-host" ref={box} />
    <SessionCover tab={tab} />
    {tab.state === 'open' && <DesktopBar tab={tab} hands={hands} scale={scale} setScale={setScale} shot={box} keys={[{ label: 'Ctrl+Alt+Supr', run: () => { rfb.current?.sendCtrlAltDel(); rfb.current?.focus(); } }, { label: L('Tecla Windows', 'Windows key'), run: () => key(0xffeb, 'MetaLeft') }, { label: 'Esc', run: () => key(0xff1b, 'Escape') }]} />}
  </div>;
}
