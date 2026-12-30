import { useState } from 'react';
import { ShieldAlert, ShieldQuestion } from 'lucide-react';
import type { PromptReq, PromptRes } from '../../shared/types.ts';
import { call, L } from '../bridge.ts';
import { closeModal, get, set, type Modal } from '../store.ts';
import { Check, Dialog, Field } from '../ui/kit.tsx';
import { DriveDialog, LinkDialog } from './Link.tsx';

export function PromptDialog({ id, req }: { id: string; req: PromptReq }) {
  const [user, setUser] = useState(req.type === 'credentials' ? req.username : ''), [pw, setPw] = useState(''), [ans, setAns] = useState<string[]>(req.type === 'interactive' ? req.prompts.map(() => '') : []), [keep, setKeep] = useState(true);
  const done = (r: PromptRes) => { set({ prompts: get().prompts.filter(p => p.id !== id) }); void call('prompt:answer', id, r); };
  const cancel = <button type="button" onClick={() => done(null)}>{L('Cancelar', 'Cancel')}</button>;
  if (req.type === 'aiRead' || req.type === 'aiWrite') return <LinkDialog key={id} req={req} done={done} />;
  if (req.type === 'aiDrive') return <DriveDialog key={id} req={req} done={done} />;
  if (req.type === 'trust') {
    const changed = !!req.previous;
    return <Dialog title={changed ? L('La identidad del servidor cambió', 'The server identity changed') : L('¿Confías en este servidor?', 'Do you trust this server?')} onClose={() => done(null)} onSubmit={() => done({ trust: keep ? 'always' : 'once' })} foot={<><i />{cancel}<button className={changed ? 'danger' : 'primary'}>{changed ? L('Confiar en la nueva', 'Trust the new one') : L('Confiar y conectar', 'Trust and connect')}</button></>}>
      <div className={`trust ${changed ? 'alarm' : ''}`}>{changed ? <ShieldAlert size={30} /> : <ShieldQuestion size={30} />}<p>{changed ? L('No es la misma identidad que la última vez. Puede ser una reinstalación, o alguien interceptando la conexión. Si no lo esperabas, cancela.', 'It is not the same identity as last time. It may have been reinstalled, or someone may be intercepting the connection. If you did not expect this, cancel.') : L('Es la primera vez que te conectas. Compara la huella con la del servidor si puedes.', 'This is your first connection. Compare the fingerprint with the one on the server if you can.')}</p></div>
      <dl><dt>{L('Servidor', 'Server')}</dt><dd>{req.host}</dd>{req.detail && <><dt>{req.kind === 'tls' ? L('Certificado', 'Certificate') : L('Tipo', 'Type')}</dt><dd>{req.detail}</dd></>}<dt>{L('Huella', 'Fingerprint')}</dt><dd className="mono">{req.fingerprint}</dd>{changed && <><dt>{L('Anterior', 'Previous')}</dt><dd className="mono">{req.previous}</dd></>}</dl>
      <Check label={L('Recordar esta identidad', 'Remember this identity')} value={keep} onChange={setKeep} /></Dialog>;
  }
  if (req.type === 'notice') return <Dialog title={L('Aviso del servidor', 'Notice from the server')} onClose={() => done(null)} onSubmit={() => done({ ok: true })} foot={<><i />{cancel}<button className="primary">{L('Entendido, conectar', 'Understood, connect')}</button></>}><p className="lead">{req.host}</p><p className="notes">{req.text}</p></Dialog>;
  if (req.type === 'run') {
    const why = { before: L('quiere ejecutar este comando antes de conectar', 'wants to run this command before connecting'), after: L('quiere ejecutar este comando al terminar la sesión', 'wants to run this command when the session ends'), secret: L('usa este comando para leer la contraseña', 'uses this command to read the password'), local: L('abre este programa en tu equipo', 'opens this program on your computer') }[req.why];
    return <Dialog title={L('¿Ejecutar este comando en tu equipo?', 'Run this command on your computer?')} onClose={() => done(null)} onSubmit={() => done({ ok: true })} foot={<><i /><button type="button" autoFocus onClick={() => done(null)}>{L('No ejecutar', 'Do not run')}</button><button className="danger">{L('Ejecutar y recordar', 'Run and remember')}</button></>}>
      <div className="trust"><ShieldAlert size={30} /><p><b>{req.name}</b> {why}. {req.shared ? L('Viene de una lista compartida: otra persona pudo escribirlo.', 'It comes from a shared list: someone else may have written it.') : L('No lo escribiste en este equipo: llegó con una importación, un respaldo o una bóveda sincronizada.', 'You did not write it on this computer: it came with an import, a backup or a synced vault.')} {L('Acéptalo solo si entiendes lo que hace.', 'Accept it only if you understand what it does.')}</p></div>
      <pre className="notes mono">{req.command}</pre></Dialog>;
  }
  if (req.type === 'use') return <Dialog title={L('¿Usar tu contraseña en este servidor?', 'Use your password on this server?')} onClose={() => done(null)} onSubmit={() => done({ ok: true })} foot={<><i /><button type="button" autoFocus onClick={() => done(null)}>{L('No usar', 'Do not use')}</button><button className="danger">{L('Usar y recordar', 'Use and remember')}</button></>}>
    <div className="trust"><ShieldAlert size={30} /><p><b>{req.name}</b> {req.shared ? L('viene de una lista compartida y va a entrar en:', 'comes from a shared list and will sign in at:') : L('usa una credencial que no escribiste en este equipo y que lee de tu gestor de contraseñas. Va a entrar en:', 'uses a credential you did not write on this computer, which reads from your password manager. It will sign in at:')}</p></div>
    <pre className="notes mono">{req.host}</pre>
    <p>{req.credential ? L('Credencial:', 'Credential:') : L('Con la contraseña que acabas de escribir.', 'With the password you just typed.')} {req.credential && <b>{req.credential}</b>}{req.entry && ` (${req.entry})`}</p>
    <p className="lead">{req.shared ? L('Acepta solo si reconoces ese servidor: quien puede editar la lista pudo cambiar la dirección para quedarse con tu contraseña.', 'Accept only if you recognise that server: whoever can edit the list could have changed the address to get your password.') : L('Acepta solo si reconoces el servidor y la entrada.', 'Accept only if you recognise the server and the entry.')}</p></Dialog>;
  if (req.type === 'credentials') return <Dialog title={L('Iniciar sesión', 'Sign in')} onClose={() => done(null)} onSubmit={() => done({ username: user, password: pw })} foot={<><i />{cancel}<button className="primary">{L('Conectar', 'Connect')}</button></>}><p className="lead">{req.host}</p>
    {req.needUser && <Field label={L('Usuario', 'Username')}><input autoFocus={!user} value={user} spellCheck={false} autoComplete="off" onChange={e => setUser(e.target.value)} /></Field>}<Field label={L('Contraseña', 'Password')}><input type="password" autoFocus={!!user || !req.needUser} value={pw} autoComplete="off" onChange={e => setPw(e.target.value)} /></Field></Dialog>;
  return <Dialog title={L('El servidor pregunta', 'The server asks')} onClose={() => done(null)} onSubmit={() => done({ answers: ans })} foot={<><i />{cancel}<button className="primary">{L('Enviar', 'Send')}</button></>}><p className="lead">{req.host} {req.title}</p>
    {req.prompts.map((p, i) => <Field key={i} label={p.prompt}><input type={p.echo ? 'text' : 'password'} autoFocus={i === 0} autoComplete="off" value={ans[i]} onChange={e => setAns(ans.map((x, k) => k === i ? e.target.value : x))} /></Field>)}</Dialog>;
}

export function ConfirmDialog({ m }: { m: Extract<Modal, { type: 'confirm' }> }) {
  return <Dialog title={m.title} size="narrow" onSubmit={() => { m.done(true); closeModal(); }} foot={<><i /><button type="button" onClick={closeModal}>{L('Cancelar', 'Cancel')}</button><button className={m.danger ? 'danger' : 'primary'}>{m.ok}</button></>}><p>{m.body}</p></Dialog>;
}
export function InputDialog({ m }: { m: Extract<Modal, { type: 'input' }> }) {
  const [v, setV] = useState(m.value);
  return <Dialog title={m.title} size="narrow" onSubmit={() => { m.done(v); closeModal(); }} foot={<><i /><button type="button" onClick={closeModal}>{L('Cancelar', 'Cancel')}</button><button className="primary" disabled={!v && !m.password}>{L('Aceptar', 'OK')}</button></>}><Field label={m.label}><input autoFocus type={m.password ? 'password' : 'text'} value={v} spellCheck={false} onFocus={e => e.target.select()} onChange={e => setV(e.target.value)} /></Field></Dialog>;
}
