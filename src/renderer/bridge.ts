import type { Events, Item, Lang, Rpc } from '../shared/types.ts';

interface Bridge {
  platform: string;
  /** True in a normal browser, missing in the app window. */
  browser?: boolean;
  call(ch: string, ...a: unknown[]): Promise<{ ok: true; value: unknown } | { ok: false; error: string }>;
  quick(text: string): Promise<Item | null>;
  on(ch: string, f: (...a: never[]) => void): () => void;
  pathOf(f: File): Promise<string>;
}
declare global { interface Window { bridge: Bridge } }

export const platform = window.bridge.platform;
export const isMac = platform === 'darwin';
export const inBrowser = !!window.bridge.browser;
export const pathOf = (f: File): Promise<string> => window.bridge.pathOf(f);
export const quick = (t: string): Promise<Item | null> => window.bridge.quick(t);

export async function call<K extends keyof Rpc>(ch: K, ...a: Parameters<Rpc[K]>): Promise<ReturnType<Rpc[K]>> {
  const r = await window.bridge.call(ch, ...a);
  if (!r.ok) throw new Error(r.error);
  return r.value as ReturnType<Rpc[K]>;
}
export const on = <K extends keyof Events>(ch: K, f: (...a: Events[K]) => void): (() => void) => window.bridge.on(ch, f as (...a: never[]) => void);

let lang: Lang = navigator.language.startsWith('es') ? 'es' : 'en';
export const setLang = (l: Lang): void => { lang = l; document.documentElement.lang = l; };
export const L = (es: string, en: string): string => lang === 'es' ? es : en;

const ES: [RegExp, string][] = [
  [/^WRONG_PASSWORD$/, 'La contraseña no es correcta.'],
  [/^CANCELLED$/, 'Conexión cancelada.'],
  [/^AUTH_FAILED: (.*)$/, 'El servidor rechazó el usuario o la contraseña ($1).'],
  [/ECONNREFUSED/, 'El servidor rechazó la conexión. Revisa que el servicio esté encendido y el puerto sea correcto.'],
  [/ENOTFOUND|EAI_AGAIN/, 'No se encontró ese servidor. Revisa el nombre o la dirección.'],
  [/EHOSTUNREACH|ENETUNREACH/, 'No hay ruta hasta el servidor. Revisa tu red o VPN.'],
  [/ECONNRESET|server closed the connection/i, 'El servidor cerró la conexión.'],
  [/^Timed out connecting to (.*)$/, 'Se agotó el tiempo al conectar con $1.'],
  [/^Port (\d+) is already in use$/, 'El puerto $1 ya está ocupado en este equipo.'],
  [/needs at least 8 characters/, 'La contraseña necesita al menos 8 caracteres.'],
  [/Permission denied|EACCES/i, 'Permiso denegado.'],
  [/No such file|ENOENT/i, 'El archivo o la carpeta no existe.'],
  [/jump hosts form a loop/, 'Los saltos SSH forman un círculo.'],
  [/jump host no longer exists/, 'El salto SSH configurado ya no existe.'],
  [/cannot cross an SSH jump host/, 'FTP abre puertos de datos adicionales y no puede cruzar un salto SSH. Usa SFTP para este servidor.'],
  [/old RDP security without TLS/, 'Este servidor solo ofrece la seguridad RDP antigua sin TLS, que no es segura. Usa el cliente nativo si necesitas conectarte.'],
  [/requires network level authentication/, 'El servidor exige autenticación a nivel de red (NLA). Actívala en las opciones de la conexión.'],
  [/did not answer with RDP/, 'El servidor no respondió con RDP. Revisa el puerto.'],
  [/did not answer in time/, 'El servidor RDP no respondió a tiempo.'],
  [/Direct links to the Windows App/, 'Los enlaces directos a Windows App solo funcionan en Windows.'],
  [/save the direct link of the desktop/, 'Para abrirlo en Windows App, guarda el enlace directo del escritorio y tu cuenta.'],
  [/not a text file/, 'No es un archivo de texto (UTF-8), así que no se puede editar aquí.'],
  [/too large to edit/, 'El archivo es demasiado grande para editarlo aquí (límite de 5 MB). Descárgalo.'],
  [/already exists/, 'Ya existe un elemento con ese nombre.'],
  [/no valid MAC/, 'Esta conexión no tiene una dirección MAC válida.'],
  [/format of this file was not recognised/, 'No se reconoció el formato de este archivo.'],
  [/fully encrypted/, 'El archivo está cifrado por completo. En mRemoteNG desactiva el cifrado completo del archivo y vuelve a guardarlo.'],
  [/Install FreeRDP/, 'Instala FreeRDP (xfreerdp) para usar el cliente nativo.'],
  [/Install "Windows App"/, 'Instala "Windows App" desde la App Store para usar el cliente nativo.'],
  [/native client cannot use the SSH/, 'El cliente nativo no puede usar el salto SSH. Crea un túnel y conéctate a él.'],
  [/Set a master password first/, 'Primero define una contraseña maestra: una bóveda ligada a este equipo no se puede abrir en otro.'],
  [/^There is no (.*)$/, 'No existe $1.'],
  [/passwords could not be decrypted/, 'Algunas contraseñas no se pudieron descifrar.'],
  [/^(\d+) (connections|sessions) .*skipped/, 'Se omitieron $1 conexiones de tipos no compatibles.'],
  [/^Key files are not copied/, 'Los archivos de llave no se copian. Funcionan con el agente SSH, o cárgalos como credencial guardada.'],
  [/^MobaXterm does not export/, 'MobaXterm no exporta contraseñas; se pedirán al conectar.'],
  [/^(\d+) passwords are tied/, '$1 contraseñas están ligadas al usuario de Windows que las guardó y no se pueden importar.'],
  [/Do this in the app window/, 'Haz esto desde la ventana de la aplicación.'],
  [/ERR_INTERNET_DISCONNECTED|ERR_NAME_NOT_RESOLVED|ERR_CONNECTION/, 'No hay conexión con GitHub para buscar la versión nueva.'],
  [/^GitHub answered (\d+)/, 'GitHub respondió con el error $1. Inténtalo más tarde.'],
  [/does not match its fingerprint/, 'El archivo descargado no coincide con su huella, así que no se instaló.'],
  [/list of fingerprints/, 'No se pudo leer la lista de huellas de la versión nueva.'],
  [/^The download failed \((\d+)\)/, 'La descarga falló (error $1).'],
  [/pkexec|Not authorized|Request dismissed/, 'La instalación necesita la contraseña de administrador.'],
  [/^The app is not running$/, 'SpeakFriend Remote no está abierto.'],
  [/^(?:The )?RD Gateway denied access to this account/, 'El RD Gateway no permite el acceso a esta cuenta.'],
  [/RD Gateway had an internal error/, 'El RD Gateway tuvo un error interno.'],
  [/RD Gateway does not allow this account to reach/, 'El RD Gateway no permite que esta cuenta llegue a ese equipo.'],
  [/RD Gateway does not allow this account to connect/, 'El RD Gateway no permite que esta cuenta se conecte.'],
  [/RD Gateway could not reach that computer/, 'El RD Gateway no pudo llegar a ese equipo.'],
  [/RD Gateway has too many connections/, 'El RD Gateway tiene demasiadas conexiones.'],
  [/because of its health policy/, 'El RD Gateway negó el acceso por su política de salud del equipo.'],
  [/closed the session because its time ran out/, 'El RD Gateway cerró la sesión porque se agotó su tiempo.'],
  [/asks for a sign in method that is not supported/, 'El RD Gateway pide una forma de acceso que no se admite.'],
  [/RD Gateway is too old/, 'El RD Gateway es muy antiguo: se necesita Windows Server 2012 R2 o posterior.'],
  [/^The RD Gateway answered with (?:HTTP )?error (.*)$/, 'El RD Gateway respondió con el error $1.'],
  [/There is no RD Gateway at that address/, 'No hay un RD Gateway en esa dirección.'],
  [/RD Gateway address is not valid/, 'La dirección del RD Gateway no es válida.'],
  [/RD Gateway closed the connection/, 'El RD Gateway cerró la conexión.'],
  [/RD Gateway sent something/, 'El RD Gateway envió algo que no se entendió.'],
  [/^TOOL_MISSING: (.*)$/, 'Falta instalar $1 en este equipo.'],
  [/^SECRET_FAILED: (.*)$/, 'El administrador de contraseñas respondió: $1'],
  [/^SCRIPT_FAILED: (.*)$/, 'El comando antes de conectar falló: $1'],
  [/^SERIAL_MISSING: (.*)$/, 'No existe el puerto $1. Revisa que el adaptador esté conectado.'],
  [/^SERIAL_BUSY: (.*)$/, 'El puerto $1 está ocupado por otro programa, o no tienes permiso para usarlo.'],
  [/device was unplugged/, 'Se desconectó el adaptador.'],
  [/^TEAM_FORGED$/, 'El archivo de la lista no lleva una firma válida, así que se ignoró. Alguien sin permiso pudo cambiarlo.'],
  [/^TEAM_OUT$/, 'El dueño te quitó de esta lista.'],
  [/^TEAM_CODE$/, 'Ese código no abre esta lista.'],
  [/^TEAM_OWNER$/, 'Solo el dueño de la lista puede hacer eso.'],
  [/^TEAM_READONLY$/, 'En esta lista solo puedes usar las conexiones, no cambiarlas.'],
  [/^TEAM_SECRET$/, 'Con tu permiso en esta lista no se muestran las contraseñas.'],
  [/^TEAM_JUMP$/, 'El salto SSH tiene que estar en la misma lista compartida.'],
  [/^TEAM_LEAVE$/, 'Para quitar una lista compartida, sal de ella desde Listas compartidas.'],
  [/^Not a shared list$/, 'Ese archivo no es una lista compartida.'],
  [/shared list no longer exists/, 'La lista compartida ya no existe.'],
  [/owner of the list cannot be changed/, 'El dueño de la lista no se puede cambiar.'],
  [/That entry has no password/, 'Esa entrada no tiene contraseña.'],
  [/entry to read|name of the entry is not valid/, 'Escribe una entrada válida.'],
  [/Choose the KeePass database/, 'Elige la base de datos de KeePass.'],
  [/Bitwarden entry is not a login/, 'Esa entrada de Bitwarden no es un inicio de sesión.'],
  [/^PRINT_FORMAT$/, 'El equipo remoto mandó el documento en otro formato. Prueba la otra opción de impresora.'],
  [/document is too large to print/, 'El documento es demasiado grande para imprimirlo.'],
  [/command did not finish in time/, 'El comando no terminó a tiempo.'],
  [/recording has ended/, 'La grabación terminó.'],
  [/shared folder does not exist/, 'Esa carpeta compartida no existe.'],
  [/^DRIVE_OFF$/, 'Esta conexión no permite que la IA la controle.'], [/^DRIVE_VIEW$/, 'Esta conexión es solo para ver.'], [/^DRIVE_LOST$/, 'La sesión se cerró o dejó de responder.'], [/^DRIVE_MODEL$/, 'Ese modelo no puede controlar un escritorio.'], [/^DRIVE_LIMITS$/, 'Revisa los topes de la tarea.'], [/^DRIVE_CUT$/, 'La respuesta de Claude se cortó. Empieza la tarea otra vez.'],
  [/^AI_OFF$/, 'Esta conexión no permite compartir con la IA.'], [/^AI_BANNED$/, 'La IA está prohibida en esta conexión.'],
  [/^AI_NOKEY$/, 'Falta la clave de API. Ponla en Ajustes, Inteligencia artificial.'], [/^AI_NOMODEL$/, 'Falta elegir el modelo en Ajustes, Inteligencia artificial.'],
  [/^AI_URL$/, 'Esa dirección no sirve. Usa https, o http solo para este equipo o tu red.'], [/^AI_KEY: (.*)$/, 'El servicio no aceptó la clave de API. $1'],
  [/^AI_LIMIT: (.*)$/, 'El servicio puso un límite: espera un momento o revisa tu saldo. $1'], [/^AI_MODEL: (.*)$/, 'El servicio no encontró ese modelo. $1'], [/^AI_BUSY: (.*)$/, 'El servicio está ocupado o falló. Inténtalo en un momento. $1'],
  [/^AI_FAILED: (.*)$/, 'El servicio rechazó la petición: $1'], [/^AI_NET: (.*)$/, 'No se pudo llegar a $1. Revisa tu conexión o que el programa esté abierto.'], [/^AI_CUT$/, 'La respuesta se cortó antes de terminar. Inténtalo otra vez.'],
  [/^AI_LONG$/, 'Es demasiado para una pregunta. Quita parte del texto.'], [/^AI_SOURCE$/, 'Las notas o fuentes son demasiado grandes, o falta el nombre. Máximo 200,000 letras por fuente y 1,000,000 en total.'],
  [/^AI_SCOPE$/, 'Esa conversación es de otra conexión o proyecto.'], [/^AI_GONE$/, 'Esa conversación o proyecto ya no existe.'], [/^AI_WAIT$/, 'Espera a que termine la respuesta anterior.'], [/^AI_CAP$/, 'Llegaste al tope mensual. Puedes cambiarlo en Ajustes, Inteligencia artificial.'],
  [/^AI_REFUSED$/, 'El servicio no quiso contestar esta pregunta.'], [/^AI_EMPTY_ANSWER$/, 'El servicio no devolvió texto. Inténtalo otra vez.'], [/^AI_EMPTY$/, 'Escribe una pregunta.'], [/^AI_SUMMARY$/, 'No se pudo resumir la parte antigua. Empieza una conversación nueva.'],
  [/Invalid character in the name/, 'El nombre tiene un carácter que no se permite.'],
];
const EN: [RegExp, string][] = [
  [/^DRIVE_OFF$/, 'This connection does not let the AI control it.'], [/^DRIVE_VIEW$/, 'This connection is view only.'], [/^DRIVE_LOST$/, 'The session closed or stopped answering.'], [/^DRIVE_MODEL$/, 'That model cannot control a desktop.'], [/^DRIVE_LIMITS$/, 'Check the limits of the task.'], [/^DRIVE_CUT$/, 'The answer of Claude was cut. Start the task again.'],
  [/^AI_OFF$/, 'This connection does not allow sharing with the AI.'], [/^AI_BANNED$/, 'The AI is forbidden in this connection.'], [/^AI_NOKEY$/, 'The API key is missing. Add it in Settings, Artificial intelligence.'], [/^AI_NOMODEL$/, 'Choose the model in Settings, Artificial intelligence.'],
  [/^AI_URL$/, 'That address cannot be used. Use https, or http only for this computer or your network.'], [/^AI_KEY: (.*)$/, 'The service did not accept the API key. $1'], [/^AI_LIMIT: (.*)$/, 'The service set a limit: wait a moment or check your balance. $1'],
  [/^AI_MODEL: (.*)$/, 'The service did not find that model. $1'], [/^AI_BUSY: (.*)$/, 'The service is busy or failed. Try again in a moment. $1'], [/^AI_FAILED: (.*)$/, 'The service rejected the request: $1'],
  [/^AI_NET: (.*)$/, '$1 could not be reached. Check your connection, or that the program is open.'], [/^AI_CUT$/, 'The answer was cut before the end. Try again.'], [/^AI_LONG$/, 'That is too much for one question. Remove part of the text.'],
  [/^AI_SOURCE$/, 'The notes or sources are too large, or the name is missing. At most 200,000 letters each and 1,000,000 in total.'], [/^AI_SCOPE$/, 'That conversation belongs to another connection or project.'], [/^AI_GONE$/, 'That conversation or project no longer exists.'],
  [/^AI_WAIT$/, 'Wait for the previous answer to finish.'], [/^AI_CAP$/, 'You reached the monthly cap. You can change it in Settings, Artificial intelligence.'], [/^AI_REFUSED$/, 'The service declined to answer this question.'],
  [/^AI_EMPTY_ANSWER$/, 'The service returned no text. Try again.'], [/^AI_EMPTY$/, 'Write a question.'], [/^AI_SUMMARY$/, 'The old part could not be summarised. Start a new conversation.'],
  [/^AUTH_FAILED: (.*)$/, 'The server rejected the username or password ($1).'], [/^TOOL_MISSING: (.*)$/, '$1 is not installed on this computer.'], [/^SECRET_FAILED: (.*)$/, 'The password manager answered: $1'],
  [/^SCRIPT_FAILED: (.*)$/, 'The command before connecting failed: $1'], [/^SERIAL_MISSING: (.*)$/, 'The port $1 does not exist. Check that the adapter is plugged in.'], [/^SERIAL_BUSY: (.*)$/, 'The port $1 is in use by another program, or you have no permission to use it.'],
  [/^TEAM_FORGED$/, 'The file of the list has no valid signature, so it was ignored. Someone without permission may have changed it.'], [/^TEAM_OUT$/, 'The owner removed you from this list.'], [/^TEAM_CODE$/, 'That code does not open this list.'],
  [/^TEAM_OWNER$/, 'Only the owner of the list can do that.'], [/^TEAM_READONLY$/, 'In this list you can use the connections but not change them.'], [/^TEAM_SECRET$/, 'Your permission in this list does not show passwords.'],
  [/^TEAM_JUMP$/, 'The SSH jump host has to be in the same shared list.'], [/^TEAM_LEAVE$/, 'To remove a shared list, leave it from Shared lists.'], [/^PRINT_FORMAT$/, 'The remote computer sent the document in another format. Try the other printer option.'],
];
export function explain(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e);
  if (lang === 'en') return m === 'WRONG_PASSWORD' ? 'The password is not correct.' : m === 'CANCELLED' ? 'Connection cancelled.' : EN.reduce((s, [r, t]) => s.replace(r, t), m);
  for (const [r, t] of ES) { const x = r.exec(m); if (x) return t.replace(/\$(\d)/g, (_s, n: string) => x[Number(n)] ?? ''); }
  return m;
}

export const bytes = (n: number): string => { if (n < 1024) return `${n} B`; const u = ['KB', 'MB', 'GB', 'TB']; let i = -1; do { n /= 1024; i++; } while (n >= 1024 && i < 3); return `${n.toFixed(n < 10 ? 1 : 0)} ${u[i]}`; };
export const when = (t: number): string => t ? new Date(t).toLocaleString(lang, { dateStyle: 'short', timeStyle: 'short' }) : '';
