import { contextBridge, ipcRenderer, webUtils } from 'electron';

const EVENTS = ['term:data', 'term:state', 'term:stats', 'fs:state', 'transfer', 'tunnel', 'prompt', 'prompt:end', 'doc', 'locked', 'handoff', 'web', 'update', 'bulk', 'rec', 'ai', 'pilot', 'pilot:do'];
const CALL = /^(vault|doc|secret|term|desk|fs|drive|save|tunnel|net|io|prompt|app|clip|web|update|screen|serial|bulk|rec|log|team|ai|pilot):[A-Za-z]+$/;

contextBridge.exposeInMainWorld('bridge', {
  platform: process.platform,
  call: async (ch: string, ...a: unknown[]) => {
    if (!CALL.test(ch)) throw new Error('Unknown call');
    return ipcRenderer.invoke(ch, ...a);
  },
  quick: (text: string) => ipcRenderer.invoke('quick', text),
  on: (ch: string, f: (...a: unknown[]) => void) => {
    if (!EVENTS.includes(ch)) throw new Error('Unknown event');
    const h = (_e: unknown, ...a: unknown[]) => f(...a);
    ipcRenderer.on(ch, h);
    return () => { ipcRenderer.off(ch, h); };
  },
  pathOf: async (f: File) => webUtils.getPathForFile(f),
});
