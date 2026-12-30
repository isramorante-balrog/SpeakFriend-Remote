import { useEffect, useRef, useState } from 'react';
import { Sparkles } from 'lucide-react';
import type { AiTab, PromptReq, PromptRes } from '../../shared/types.ts';
import { call, explain, L } from '../bridge.ts';
import { act, ATTACH_MAX, eyes, fail, show, set, toast, useStore, type AiImage } from '../store.ts';
import { Check, Dialog, Field } from '../ui/kit.tsx';
import { Cover } from '../views/AiPanel.tsx';
import { appName } from '../views/DrivePanel.tsx';
import { slim, tidy } from '../views/look.tsx';

/** Claude Desktop refuses answers above 1 MB, counting the base64. */
const PICTURE = 680 << 10;

/** Tells the app which sessions are open, so another app can ask for one. */
export function OpenTabs(): null {
  const list = useStore(s => JSON.stringify(s.tabs.map((t): AiTab => ({ id: t.id, item: t.item.id, as: t.as, state: t.state }))));
  useEffect(() => { call('ai:tabs', JSON.parse(list) as AiTab[]).catch(() => {}); }, [list]);
  return null;
}

/** Claude Desktop, or another app of this computer, wants to see a session or type in it. Nothing goes without a yes here. */
export function LinkDialog({ req, done }: { req: Extract<PromptReq, { type: 'aiRead' | 'aiWrite' }>; done: (r: PromptRes) => void }) {
  const [text, setText] = useState<string>(), [image, setImage] = useState<AiImage>(), [masked, setMasked] = useState(0), [err, setErr] = useState(''), [cover, setCover] = useState(false), [typing, setTyping] = useState(false), once = useRef(false), refuse = useRef<HTMLButtonElement>(null);
  const who = appName(req.who), read = req.type === 'aiRead';
  useEffect(() => {
    if (!read || once.current) return;
    once.current = true;
    void (async () => {
      show(req.tab);
      requestAnimationFrame(() => requestAnimationFrame(() => refuse.current?.focus()));
      // A session that was hidden needs a moment to be drawn.
      await new Promise(r => setTimeout(r, 250));
      // Showing the session gives it the keyboard, and what is typed must not end in it.
      refuse.current?.focus();
      const x = await eyes.get(req.tab)?.look?.();
      if (x?.image) setImage(await slim(x.image, PICTURE));
      else if (x?.text) { const m = await call('ai:mask', x.text.text.slice(-ATTACH_MAX)); setText(m.text); setMasked(m.count); }
      else done({ empty: true });
    })().catch(e => setErr(explain(e)));
  }, [read, req, done]);
  const deny = <button type="button" ref={refuse} autoFocus onClick={() => done(null)}>{read ? L('No compartir', 'Do not share') : L('No escribir', 'Do not type')}</button>;
  const from = <div className="trust"><Sparkles size={26} /><p><b>{who}</b> {read ? L('quiere ver la sesión', 'wants to see the session') : L('propone este comando en', 'suggests this command in')} <b>{req.name}</b>. {read ? L('Sale solo lo que ves aquí, hacia el servicio de IA de esa aplicación.', 'Only what you see here leaves, to the AI service of that app.') : L('Se escribirá en la terminal sin pulsar Enter: tú decides si se ejecuta.', 'It will be typed in the terminal without pressing Enter: you decide whether it runs.')}</p></div>;
  if (!read) {
    const clean = tidy(req.text);
    const go = act(async () => { setTyping(true); show(req.tab); done(await eyes.get(req.tab)?.insert?.(clean) ? { ok: true } : null); });
    // Several lines may ask once more, in a dialog that would stay behind this one.
    if (typing) return null;
    return <Dialog title={L('¿Escribir este comando?', 'Type this command?')} onClose={() => done(null)} onSubmit={go} foot={<><i />{deny}<button className="primary" disabled={!clean}>{L('Escribir en la terminal', 'Type in the terminal')}</button></>}>{from}<pre className="notes mono">{clean}</pre></Dialog>;
  }
  return <><Dialog title={L('¿Compartir esta sesión con la IA?', 'Share this session with the AI?')} onClose={() => done(null)} onSubmit={() => done(image ? { ok: true, image: image.data, imageType: image.type } : { ok: true, text })} foot={<><i />{deny}<button className="primary" disabled={!image && !text?.trim()}>{L('Compartir', 'Share')}</button></>}>
    {from}{err && <p className="err" role="alert">{err}</p>}
    {text !== undefined && <Field label={L('Puedes borrar lo que no quieras enviar', 'You can delete what you do not want to send')} hint={masked ? L(`Posibles claves ocultas: ${masked}. Revisa que no quede ninguna.`, `Possible keys hidden: ${masked}. Check that none is left.`) : L('Ningún filtro reconoce todas las claves: revísalo antes.', 'No filter recognises every key: check it first.')}><textarea rows={12} className="mono" spellCheck={false} value={text} onChange={e => setText(e.target.value)} /></Field>}
    {image && <><button type="button" className="share" onClick={() => setCover(true)}><img src={image.url} alt={L('Lo que se va a enviar', 'What will be sent')} /></button><p className="hint">{L('Pulsa la imagen para tapar claves o datos.', 'Press the picture to cover keys or data.')}</p></>}
  </Dialog>{cover && image && <Cover image={image} close={() => setCover(false)} save={i => { slim(i, PICTURE).then(setImage, fail); setCover(false); }} />}</>;
}

/** Another app wants to use a desktop for one task. */
export function DriveDialog({ req, done }: { req: Extract<PromptReq, { type: 'aiDrive' }>; done: (r: PromptRes) => void }) {
  const [mode, setMode] = useState(req.mode), who = appName(req.who);
  return <Dialog title={L('¿Dejar que controle este equipo?', 'Let it control this computer?')} onClose={() => done(null)} onSubmit={() => { show(req.tab); set({ ai: true, drive: true }); done({ ok: true, text: mode }); }} foot={<><i /><button type="button" autoFocus onClick={() => done(null)}>{L('No permitir', 'Do not allow')}</button><button className="danger">{L('Permitir esta tarea', 'Allow this task')}</button></>}>
    <div className="trust"><Sparkles size={26} /><p><b>{who}</b> {L('quiere usar el ratón y el teclado de', 'wants to use the mouse and keyboard of')} <b>{req.name}</b> {L('para esta tarea:', 'for this task:')}</p></div>
    <pre className="notes">{req.text}</pre>
    <Field label={L('Permiso', 'Permission')}><select value={mode} onChange={e => setMode(e.target.value as typeof mode)}><option value="ask">{L('Apruebo cada paso', 'I approve each step')}</option><option value="alone">{L('Sigue solo', 'It goes on alone')}</option></select></Field>
    <p className="hint">{L('Las capturas de la pantalla completa salen hacia el servicio de esa aplicación, con las claves que estén a la vista. Puedes pausar tocando el escritorio, o detenerlo cuando quieras.', 'Pictures of the whole screen go to the service of that app, with any secrets in view. You can pause it by touching the desktop, or stop it at any time.')}</p></Dialog>;
}

export function LinkSettings() {
  const [on, setOn] = useState(false), [program, setProgram] = useState('');
  useEffect(() => { call('ai:link').then(l => { setProgram(l.program); setOn(l.on); }, fail); }, []);
  const quoted = `"${program}"`, lines: [string, string][] = [[L('ChatGPT y otras: comando', 'ChatGPT and others: command'), `node ${quoted}`], ['Codex CLI', `codex mcp add speakfriend -- node ${quoted}`], ['GitHub Copilot CLI', `copilot mcp add speakfriend -- node ${quoted}`], ['Gemini CLI', `gemini mcp add -s user speakfriend node ${quoted}`], ['Claude Code', `claude mcp add --scope user speakfriend -- node ${quoted}`]];
  return <fieldset className="link"><h3>{L('Claude Desktop y otras aplicaciones', 'Claude Desktop and other apps')}</h3>
    <p className="hint">{L('Con tu suscripción de Claude o ChatGPT, sin clave de API. La IA puede pedir ver una sesión permitida, proponer un comando o controlar un escritorio que lo permita, y tú apruebas en esta ventana.', 'With your Claude or ChatGPT subscription, without an API key. The AI can ask to see an allowed session, suggest a command or control a desktop that allows it, and you approve in this window.')}</p>
    <Check label={L('Dejar que otras aplicaciones de este equipo lo pidan', 'Let other apps on this computer ask')} value={on} onChange={v => { call('ai:link', v).then(l => setOn(l.on), fail); }} />
    {on && <><div className="row"><button type="button" onClick={act(async () => { if (await call('ai:bundle')) toast(L('Extensión guardada', 'Extension saved')); })}>{L('Guardar extensión para Claude Desktop', 'Save extension for Claude Desktop')}</button></div>
      <p className="hint">{L('En Claude Desktop abre Ajustes, Extensiones, y arrastra ahí el archivo.', 'In Claude Desktop open Settings, Extensions, and drag the file there.')}</p>
      <p className="hint">{L('Las demás necesitan Node.js 20 o posterior. En la aplicación de ChatGPT abre Settings, MCP servers, Add server, elige STDIO y pega el primer comando. En VS Code con GitHub Copilot usa "MCP: Add Server". La aplicación Copilot de Microsoft no admite programas de este equipo: usa Copiar en el panel.', 'The others need Node.js 20 or later. In the ChatGPT app open Settings, MCP servers, Add server, choose STDIO and paste the first command. In VS Code with GitHub Copilot use "MCP: Add Server". The Copilot app from Microsoft does not take programs of this computer: use Copy in the panel.')}</p>
      {lines.map(([n, c]) => <Field key={n} label={n} wide><div className="row"><input readOnly className="mono" value={c} onFocus={e => e.target.select()} /><button type="button" onClick={act(async () => { await call('clip:write', c); toast(L('Copiado', 'Copied')); })}>{L('Copiar', 'Copy')}</button></div></Field>)}</>}
  </fieldset>;
}
