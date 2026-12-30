import { useEffect, useRef, type ReactNode, type RefObject } from 'react';
import { Camera, Expand, Keyboard, LoaderCircle, Maximize, RotateCw, Scan, Shrink } from 'lucide-react';
import type { ConnOptions } from '../../shared/types.ts';
import { call, explain, L } from '../bridge.ts';
import { act, closeTab, eyes, fail, open, reconnect, set, toast, useStore, type Tab } from '../store.ts';
import type { Hands } from './drive.ts';
import { DriveVeil } from './DrivePanel.tsx';
import { AiButton, fromCanvas } from './look.tsx';
import { KeepButton } from './keep.tsx';
import { RecordButton } from './record.tsx';
import { IconBtn, menu, type MenuItem } from '../ui/kit.tsx';

type Scale = NonNullable<ConnOptions['scale']>;
export function DesktopBar({ tab, scale, setScale, shot, keys, children, wall, hands }: { hands: Hands; tab: Tab; scale: Scale; setScale: (s: Scale) => void; shot: RefObject<HTMLElement | null>; keys: MenuItem[]; children?: ReactNode; /** Covers every monitor: leaving full screen means going back to one. */ wall?: () => void }) {
  const zen = useStore(s => s.zen);
  const canvas = () => shot.current instanceof HTMLCanvasElement ? shot.current : shot.current?.querySelector('canvas');
  const now = useRef(hands); now.current = hands;
  // Several monitors have windows of their own, where the person could not stop it.
  useEffect(() => { eyes.set(tab.id, { hands: () => wall || tab.item.options.viewOnly ? undefined : now.current, look: async () => { const c = canvas(); return c?.width ? { image: await fromCanvas(c) } : {}; } }); return () => { eyes.delete(tab.id); }; }, [tab.id, !!wall, tab.item.options.viewOnly]);
  const snap = () => {
    const c = canvas();
    c?.toBlob(b => { if (b) b.arrayBuffer().then(a => call('app:saveFile', `${tab.item.name.replace(/[^\w.-]+/g, '_')}.png`, new Uint8Array(a))).then(f => { if (f) toast(L(`Guardado en ${f}`, `Saved to ${f}`)); }).catch(fail); });
  };
  return <><DriveVeil tab={tab} /><div className="deskbar" role="toolbar">
    <IconBtn label={L('Enviar teclas', 'Send keys')} onClick={e => menu(e, keys)}><Keyboard size={15} /></IconBtn>
    <IconBtn label={L('Ajustar a la ventana', 'Fit to window')} on={scale === 'fit'} onClick={() => setScale('fit')}><Shrink size={15} /></IconBtn>
    <IconBtn label={L('Resolución dinámica', 'Dynamic resolution')} on={scale === 'dynamic'} onClick={() => setScale('dynamic')}><Scan size={15} /></IconBtn>
    <IconBtn label={L('Tamaño real', 'Actual size')} on={scale === 'actual'} onClick={() => setScale('actual')}><Expand size={15} /></IconBtn>
    {children}
    <KeepButton tab={tab} />
    <RecordButton tab={tab} shot={shot} />
    <IconBtn label={L('Captura de pantalla', 'Screenshot')} onClick={snap}><Camera size={15} /></IconBtn>
    {!wall && <AiButton tab={tab} />}
    <IconBtn label={L('Pantalla completa', 'Full screen')} on={zen || !!wall} onClick={() => { if (wall) wall(); else if (zen) void document.exitFullscreen(); else document.documentElement.requestFullscreen().then(() => { set({ zen: true }); void (navigator as { keyboard?: { lock?(): Promise<void> } }).keyboard?.lock?.().catch(() => {}); }, fail); }}><Maximize size={15} /></IconBtn>
  </div></>;
}

export function SessionCover({ tab, native }: { tab: Tab; native?: boolean }) {
  if (tab.state === 'open') return null;
  const wait = tab.state === 'connecting';
  return <div className="cover">
    {wait ? <><LoaderCircle className="spin" size={26} /><h3>{L('Conectando con', 'Connecting to')} {tab.item.name}</h3><p>{tab.item.host}:{tab.item.port}</p></> : <>
      <h3>{tab.state === 'error' ? L('No se pudo mantener la conexión', 'The connection failed') : L('Sesión terminada', 'Session ended')}</h3>
      {tab.detail && <p className="why">{explain(new Error(tab.detail))}</p>}
      <div className="row">
        <button type="button" className="primary" onClick={() => reconnect(tab.id)}><RotateCw size={14} />{L('Reconectar', 'Reconnect')}</button>
        {tab.item.updatedAt > 0 && <button type="button" onClick={() => open({ type: 'edit', item: tab.item, isNew: false })}>{L('Editar conexión', 'Edit connection')}</button>}
        {native && <button type="button" onClick={act(() => call('desk:native', tab.item.id))}>{L('Abrir con el cliente nativo', 'Open in the native client')}</button>}
        <button type="button" onClick={() => void closeTab(tab.id, true)}>{L('Cerrar', 'Close')}</button>
      </div></>}
  </div>;
}
