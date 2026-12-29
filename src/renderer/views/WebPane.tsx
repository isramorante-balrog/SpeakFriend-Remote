import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, ExternalLink, RotateCw } from 'lucide-react';
import { AVD_HOME, avdIds, avdPartition, type Item } from '../../shared/types.ts';
import { call, inBrowser, L } from '../bridge.ts';
import { eyes, fail, patchTab, type Tab } from '../store.ts';
import { AiButton, fromBlob } from './look.tsx';
import { KeepButton, useKeep } from './keep.tsx';
import { IconBtn } from '../ui/kit.tsx';

/** A direct link can carry the account, which skips the question about who is signing in. */
const azure = (item: Item): string => { const u = item.options.url || AVD_HOME; return item.username && avdIds(u) && !u.includes('#') ? `${u}#loginHint=${encodeURIComponent(item.username)}` : u; };
const address = ({ item }: Tab) => item.protocol === 'avd' ? azure(item) : item.options.url || `${item.port === 443 || item.port === 8443 ? 'https' : 'http'}://${item.host}${[80, 443].includes(item.port) ? '' : `:${item.port}`}`;
export const WebPane = ({ tab }: { tab: Tab }) => inBrowser ? <Outside tab={tab} /> : <Inside tab={tab} />;

/** Most consoles refuse to be shown inside another page, so in a browser they get a tab of their own. */
function Outside({ tab }: { tab: Tab }) {
  const url = address(tab), safe = /^https?:\/\//i.test(url), go = () => { if (safe) window.open(url, '_blank', 'noopener'); };
  useEffect(() => { go(); patchTab(tab.id, { state: 'open' }); }, [tab.id, tab.nonce]);
  return <div className="cover"><h3>{L('Se abre en su propia pestaña', 'Opens in its own tab')}</h3><p>{url}</p><div className="row"><button type="button" className="primary" onClick={go}><ExternalLink size={14} />{L('Abrir otra vez', 'Open again')}</button></div></div>;
}

interface WebviewEl extends HTMLElement { src: string; goBack(): void; goForward(): void; reload(): void; loadURL(u: string): Promise<void>; getURL(): string; capturePage(): Promise<{ toDataURL(): string }>; sendInputEvent(e: { type: 'mouseMove'; x: number; y: number }): Promise<void> }
function Inside({ tab }: { tab: Tab }) {
  const host = useRef<HTMLDivElement>(null), view = useRef<WebviewEl>(null), side = useRef(0);
  const first = address(tab), avd = tab.item.protocol === 'avd';
  const [url, setUrl] = useState(first), [err, setErr] = useState('');
  useEffect(() => {
    const w = document.createElement('webview') as WebviewEl;
    w.setAttribute('partition', avd ? avdPartition(tab.item.username) : 'persist:web'); if (avd) w.setAttribute('allowpopups', ''); w.setAttribute('src', first);
    w.addEventListener('dom-ready', () => patchTab(tab.id, { state: 'open' }));
    w.addEventListener('did-navigate', e => { setUrl((e as unknown as { url: string }).url); setErr(''); });
    w.addEventListener('did-navigate-in-page', e => { const n = e as unknown as { url: string; isMainFrame: boolean }; if (n.isMainFrame) setUrl(n.url); });
    w.addEventListener('did-fail-load', e => { const f = e as unknown as { errorCode: number; errorDescription: string; isMainFrame: boolean }; if (f.isMainFrame && f.errorCode !== -3) { setErr(/CERT/.test(f.errorDescription) ? L(`El certificado de este sitio no es válido (${f.errorDescription}). Ábrelo en tu navegador si confías en él.`, `This site's certificate is not valid (${f.errorDescription}). Open it in your browser if you trust it.`) : f.errorDescription); patchTab(tab.id, { state: 'error' }); } });
    host.current!.append(w); view.current = w;
    return () => { w.remove(); };
  }, [tab.id, tab.nonce]);
  useEffect(() => { eyes.set(tab.id, { look: async () => { const v = view.current; return v ? { image: await fromBlob(await (await fetch((await v.capturePage()).toDataURL())).blob()) } : {}; } }); return () => { eyes.delete(tab.id); }; }, [tab.id]);
  useKeep(tab, () => {
    const v = view.current;
    if (!v) return;
    side.current = side.current ? 0 : 1;
    v.sendInputEvent({ type: 'mouseMove', x: Math.round(v.clientWidth / 2) + side.current, y: Math.round(v.clientHeight / 2) }).catch(() => {});
  });
  return <div className="web"><form onSubmit={e => { e.preventDefault(); const u = /^https?:\/\//i.test(url) ? url : `https://${url}`; view.current?.loadURL(u).catch(() => {}); }}>
    <IconBtn label={L('Atrás', 'Back')} onClick={() => view.current?.goBack()}><ArrowLeft size={15} /></IconBtn><IconBtn label={L('Adelante', 'Forward')} onClick={() => view.current?.goForward()}><ArrowRight size={15} /></IconBtn><IconBtn label={L('Recargar', 'Reload')} onClick={() => view.current?.reload()}><RotateCw size={14} /></IconBtn>
    <input value={url} onChange={e => setUrl(e.target.value)} spellCheck={false} aria-label="URL" /><AiButton tab={tab} size={14} /><KeepButton tab={tab} size={14} /><IconBtn label={L('Abrir en el navegador', 'Open in the browser')} onClick={() => { call('app:external', url).catch(fail); }}><ExternalLink size={14} /></IconBtn></form>
    {err && <p className="paneerr" role="alert">{err}</p>}<div className="web-host" ref={host} /></div>;
}
