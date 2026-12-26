import { useEffect, useRef } from 'react';
import { Coffee } from 'lucide-react';
import { call, inBrowser, L } from '../bridge.ts';
import { kindOf, patchTab, toast, useStore, type Tab } from '../store.ts';
import { IconBtn } from '../ui/kit.tsx';

export const KEEP_SECONDS = 60;
/** A terminal of this computer never expires, and a page that opens on its own tab is out of reach. */
export const canKeep = (t: Tab): boolean => t.as !== 'local' && !(kindOf(t) === 'web' && inBrowser);

/** Calls `beat` again and again while the tab is connected and has keep-alive on. */
export function useKeep(tab: Tab, beat: () => void): void {
  const f = useRef(beat); f.current = beat;
  const on = !!tab.keep && tab.state === 'open' && canKeep(tab), every = Math.max(5, tab.item.options.keepEvery ?? KEEP_SECONDS);
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => f.current(), every * 1000);
    return () => clearInterval(t);
  }, [on, every]);
}

/** While any tab is kept alive, this computer stays awake too. */
export function KeepAwake(): null {
  const on = useStore(s => s.tabs.some(t => !!t.keep && t.state === 'open' && canKeep(t)));
  const was = useRef(false);
  useEffect(() => { if (on !== was.current) { was.current = on; call('app:awake', on).catch(() => {}); } }, [on]);
  return null;
}

export const toggleKeep = (t: Tab): void => {
  patchTab(t.id, { keep: !t.keep });
  toast(t.keep ? L('Mantener activa: apagado', 'Keep alive: off') : L('La sesión se mantendrá activa aunque no la uses', 'The session will stay active even if you do not use it'));
};
export const keepLabel = (t: Tab): string => t.keep ? L('Dejar de mantener activa', 'Stop keeping alive') : L('Mantener activa', 'Keep alive');
export const KeepButton = ({ tab, size = 15 }: { tab: Tab; size?: number }) => canKeep(tab) ? <IconBtn label={keepLabel(tab)} on={!!tab.keep} onClick={() => toggleKeep(tab)}><Coffee size={size} /></IconBtn> : null;
