export type Protocol = 'rdp' | 'vnc' | 'ssh' | 'telnet' | 'sftp' | 'ftp' | 'ftps' | 'local' | 'web' | 'avd' | 'serial' | 's3' | 'smb';
export type Lang = 'es' | 'en';

export interface ProtoInfo { label: string; port: number; kind: 'desktop' | 'terminal' | 'files' | 'web'; color: string }
export const PROTOCOLS: Record<Protocol, ProtoInfo> = {
  rdp: { label: 'RDP', port: 3389, kind: 'desktop', color: '#4f9cf9' },
  vnc: { label: 'VNC', port: 5900, kind: 'desktop', color: '#b18cff' },
  ssh: { label: 'SSH', port: 22, kind: 'terminal', color: '#3ecf8e' },
  telnet: { label: 'Telnet', port: 23, kind: 'terminal', color: '#c9b458' },
  local: { label: 'Local', port: 0, kind: 'terminal', color: '#9aa4b2' },
  serial: { label: 'Serial', port: 0, kind: 'terminal', color: '#d98cc8' },
  sftp: { label: 'SFTP', port: 22, kind: 'files', color: '#2bb8c4' },
  ftp: { label: 'FTP', port: 21, kind: 'files', color: '#e58f4e' },
  ftps: { label: 'FTPS', port: 21, kind: 'files', color: '#e5708a' },
  s3: { label: 'S3', port: 443, kind: 'files', color: '#e0a13c' },
  smb: { label: 'Windows', port: 445, kind: 'files', color: '#5aa9e6' },
  web: { label: 'Web', port: 443, kind: 'web', color: '#7f9cf5' },
  avd: { label: 'Azure', port: 443, kind: 'web', color: '#2aa7f0' },
};

export type CredMode = 'inherit' | 'own' | 'saved' | 'ask';

export interface ConnOptions {
  // RDP
  rdpNla?: boolean;
  rdpLegacyTls?: boolean;
  rdpLegacyGraphics?: boolean;
  keyboard?: 'scancode' | 'unicode';
  scale?: 'dynamic' | 'fit' | 'actual';
  width?: number;
  height?: number;
  // desktop
  clipboard?: boolean;
  viewOnly?: boolean;
  vncShared?: boolean;
  vncQuality?: number;
  /** Folders of this computer that the remote desktop sees as drives. */
  drives?: { path: string; readOnly?: boolean }[];
  rdpSound?: boolean;
  /** Off unless asked for: the remote computer could listen. */
  rdpMic?: boolean;
  /** What the remote computer prints arrives here as a PDF, or as PostScript for servers without the PDF driver. */
  rdpPrinter?: 'pdf' | 'ps';
  /** RD Gateway, "host" or "host:port". */
  gatewayHost?: string;
  gatewayAuth?: 'same' | 'saved' | 'ask';
  gatewayCredentialId?: string;
  /** Use every monitor of this computer. */
  allMonitors?: boolean;
  /** Send a harmless signal now and then so the session does not lock or close. */
  keepAwake?: boolean;
  keepEvery?: number;
  /** Terminals: a space that deletes itself, or Enter for shells that close by themselves. */
  keepSend?: 'space' | 'enter';
  // SSH
  startupCommand?: string;
  agentForward?: boolean;
  useAgent?: boolean;
  legacyAlgorithms?: boolean;
  keepAlive?: number;
  autoReconnect?: boolean;
  autoLog?: boolean;
  // telnet
  autoLogin?: boolean;
  // files
  remotePath?: string;
  localPath?: string;
  ftpsImplicit?: boolean;
  // S3
  region?: string;
  /** The bucket goes in the name of the server, as Amazon does, and not in the path. */
  bucketHost?: boolean;
  plainHttp?: boolean;
  // serial
  baud?: number;
  dataBits?: 5 | 6 | 7 | 8;
  stopBits?: 1 | 1.5 | 2;
  parity?: 'none' | 'even' | 'odd' | 'mark' | 'space';
  flow?: 'none' | 'hardware' | 'software';
  // local
  shell?: string;
  // every session
  /** Commands of this computer that run around the session. */
  before?: string;
  after?: string;
  /** Connect even if the command before fails. */
  beforeOptional?: boolean;
  autoRecord?: boolean;
  /** This person allows sending what they choose from this connection to an AI. Off unless asked for, and never shared. */
  ai?: boolean;
  /** This person lets Claude use the mouse and keyboard of this desktop, in tasks they start. Off unless asked for, and never shared. */
  aiDrive?: boolean;
  /** Forbids it here and in everything inside. It wins over any permission and travels with shared lists. */
  aiOff?: boolean;
  // web
  url?: string;
}

export interface Item {
  id: string;
  kind: 'folder' | 'connection';
  parentId: string | null;
  name: string;
  order: number;
  updatedAt: number;
  protocol: Protocol;
  host: string;
  port: number;
  credMode: CredMode;
  credentialId?: string;
  username: string;
  domain: string;
  /** Write only when it travels from the UI; the UI receives hasPassword instead. */
  password?: string;
  hasPassword?: boolean;
  jumpId?: string;
  mac?: string;
  tags: string[];
  notes: string;
  favorite: boolean;
  color?: string;
  lastUsed?: number;
  /** Shared list it belongs to, and who changed it last there. */
  team?: string;
  by?: string;
  options: ConnOptions;
}

export interface Credential {
  id: string;
  updatedAt: number;
  name: string;
  username: string;
  domain: string;
  password?: string;
  hasPassword?: boolean;
  privateKey?: string;
  hasKey?: boolean;
  passphrase?: string;
  /** The password lives in a password manager and is read each time. */
  source?: SecretSource;
  /** What to look for there: an entry, or the command to run. */
  ref?: string;
  /** KeePass database, or a 1Password vault. */
  store?: string;
  team?: string;
  by?: string;
}
export type SecretSource = 'op' | 'bw' | 'keepassxc' | 'pass' | 'command';

/** A list of connections shared through a file, as this member sees it. */
export type TeamRole = 'owner' | 'editor' | 'viewer';
export interface Team {
  id: string; updatedAt: number; name: string; file: string;
  member: string; memberName: string; role: TeamRole;
  /** The key that signs the list of members. It never changes, so nobody else can take over the list. */
  owner: string;
  /** Private keys of this member. The UI never receives them. */
  sign?: string; open?: string;
  /** Version of the member list last seen: an older file cannot bring a removed member back. */
  rev: number;
  status?: 'ok' | 'missing' | 'out' | 'error'; detail?: string; at?: number;
}
export interface TeamMember { id: string; name: string; role: TeamRole; addedAt: number }

export interface Snippet { id: string; updatedAt: number; name: string; body: string }

export interface Tunnel {
  id: string; updatedAt: number; name: string; connectionId: string;
  type: 'L' | 'R' | 'D';
  bindHost: string; bindPort: number; destHost: string; destPort: number; autoStart: boolean;
}

export interface KnownHost { fingerprint: string; kind: 'ssh' | 'tls'; addedAt: number }

export type AiProvider = 'claude' | 'openai' | 'gemini' | 'local';
export interface AiConfig {
  provider: AiProvider;
  models: Record<AiProvider, string>;
  /** The UI never receives them: it gets the flags instead. */
  keys: Partial<Record<AiProvider, string>>;
  has?: Partial<Record<AiProvider, boolean>>;
  /** OpenAI compatible address of Ollama, LM Studio and the like. */
  localUrl: string;
  /** Allowed in the local terminal, which is not a saved connection. */
  terminal: boolean;
  /** Dollars a month after which the app stops asking. 0 has no limit. */
  cap: number;
  /** What this app worked out from the prices it knows. The bill of the provider is the one that counts. */
  spent: { month: string; usd: number };
  /** How the last task on a desktop was set up. */
  drive: Omit<DriveStart, 'itemId' | 'tab' | 'task'>;
  at: number;
}
/** A document of the project that goes with every question while it is on. The UI receives the size and not the text. */
export interface AiSource { id: string; name: string; text?: string; size: number; on: boolean }
/** Connections that share conversations, notes and sources. A connection or folder is in one project at most. */
export interface AiProject { id: string; updatedAt: number; name: string; notes: string; sources: AiSource[]; items: string[] }
export interface AiAttach { kind: 'terminal' | 'file'; label: string; text: string }
export interface AiMessage {
  role: 'user' | 'assistant'; at: number; text: string;
  /** Connection it was asked from. */
  from?: string; attach?: AiAttach[];
  /** A picture was sent. Pictures are never saved. */
  picture?: boolean;
  provider?: AiProvider; model?: string; in?: number; out?: number; usd?: number; end?: 'stopped' | 'length' | 'refused';
}
/** The scope is "project:id" or "item:id". A conversation never leaves its scope. */
export interface AiChat { id: string; updatedAt: number; createdAt: number; scope: string; title: string; messages: AiMessage[]; summary?: string; /** Messages already covered by the summary. */ upto?: number }
export interface AiChatInfo { id: string; title: string; scope: string; where: string; updatedAt: number; count: number; /** Rough tokens that each new question sends again. */ tokens: number; provider?: AiProvider }
/** An open session, as each window tells the app. */
export interface AiTab { id: string; item: string; as: Protocol; state: string }
export interface AiPlace { allowed: 'yes' | 'off' | 'banned' | 'unsaved'; /** What forbids it. */ by?: string; drive: 'yes' | 'off' | 'banned' | 'unsaved'; project?: string; chats: AiChatInfo[] }
export interface AiAsk { itemId: string; /** Missing starts a new conversation. */ chatId?: string; question: string; attach: AiAttach[]; image?: Uint8Array; imageType?: 'image/png' | 'image/jpeg'; provider: AiProvider }
export interface AiPreview { to: string; model: string; text: string; tokens: { rules: number; chat: number; now: number }; /** Dollars, or nothing when the price of the model is not known. */ usd?: number; masked: number; images: number; /** The old part gets summarised first, with one more request. */ summary: boolean; /** Who answered before, when it is not the same. */ before?: AiProvider }

/** A task for Claude on a desktop. "ask" approves each group of actions; "alone" only what has consequences. */
export interface DriveStart { itemId: string; /** Where the session is open. */ tab: string; task: string; model: string; mode: 'ask' | 'alone'; steps: number; minutes: number; /** Dollars. 0 has no limit. */ usd: number }
/** One action, with the names and fields of the computer tool of Claude. */
export interface DriveCall { name: string; input: { coordinate?: [number, number]; start_coordinate?: [number, number]; text?: string; repeat?: number; duration?: number; scroll_direction?: 'up' | 'down' | 'left' | 'right'; scroll_amount?: number; region?: [number, number, number, number] } }
export interface DriveDone { text?: string; image?: Uint8Array; type?: 'image/png' | 'image/jpeg'; error?: string; /** The session is not there any more. */ gone?: boolean }
export interface DriveLine { at: number; kind: 'you' | 'claude' | 'think' | 'do' | 'yes' | 'no'; text: string; call?: DriveCall }
export interface DriveAsk { kind: 'step' | 'script' | 'risky' | 'permission' | 'takeover' | 'question' | 'limit' | 'retry'; text: string; calls?: DriveCall[] }
export interface DriveView { tab: string; /** The app of this computer that drives, when it is not the panel. */ who?: string; status: 'working' | 'waiting' | 'done' | 'stopped' | 'error'; paused: boolean; step: number; steps: number; usd: number; limit: number; /** Every request had a known price. */ priced: boolean; ask?: DriveAsk; log: DriveLine[]; error?: string; /** Takes another task and remembers this one. */ more?: boolean }

export interface HistoryEntry { at: number; itemId: string; name: string; protocol: Protocol; host: string; ok: boolean; detail?: string; /** Empty for a connection. */ action?: 'transfer' | 'command' | 'script' | 'export' | 'reveal' | 'record' | 'print' | 'team' | 'ai' | 'control'; /** How long it lasted, in milliseconds. */ ms?: number }
export const HISTORY_MAX = 5000;

export interface Settings {
  lang: Lang;
  theme: 'dark' | 'light';
  fontSize: number;
  termTheme: string;
  copyOnSelect: boolean;
  rightClickPaste: boolean;
  confirmMultilinePaste: boolean;
  scrollback: number;
  autoLockMinutes: number;
  hostKeyPolicy: 'ask' | 'accept-new';
  confirmClose: boolean;
  sshMonitor: boolean;
  checkUpdates: boolean;
  keepAwake: boolean;
  recordAll: boolean;
  /** Days that recordings are kept. 0 keeps them. */
  recordDays: number;
}
export const DEFAULT_SETTINGS: Settings = {
  lang: 'es', theme: 'dark', fontSize: 14, termTheme: 'ember', copyOnSelect: true, rightClickPaste: true,
  confirmMultilinePaste: true, scrollback: 10000, autoLockMinutes: 0, hostKeyPolicy: 'ask', confirmClose: true, sshMonitor: true, checkUpdates: true, keepAwake: false, recordAll: false, recordDays: 0,
};

export const DEFAULT_AI: AiConfig = { provider: 'claude', models: { claude: 'claude-haiku-5-5', openai: 'gpt-6-luna', gemini: 'gemini-3.5-flash-lite', local: '' }, keys: {}, localUrl: 'http://127.0.0.1:11434/v1', terminal: false, cap: 5, spent: { month: '', usd: 0 }, drive: { model: 'claude-sonnet-5-6', mode: 'ask', steps: 40, minutes: 15, usd: 0.5 }, at: 0 };

export interface Doc {
  items: Item[];
  credentials: Credential[];
  snippets: Snippet[];
  tunnels: Tunnel[];
  knownHosts: Record<string, KnownHost>;
  history: HistoryEntry[];
  teams: Team[];
  /** Personal credentials for shared connections, by item. They never reach the shared file. */
  mine: Record<string, string>;
  ai: AiConfig;
  projects: AiProject[];
  /** Empty in the UI, which asks for each one. */
  chats: AiChat[];
  settings: Settings;
  settingsAt: number;
  /** Tombstones, so a synced copy does not bring deleted entries back. */
  deleted: Record<string, number>;
}

export type VaultStatus = {
  state: 'new' | 'locked' | 'open';
  mode?: 'password' | 'os';
  osAvailable: boolean;
  path: string;
};

export interface FileEntry { name: string; dir: boolean; link: boolean; size: number; mtime: number; mode?: number; owner?: string }

export interface TransferState {
  id: string; name: string; dir: 'up' | 'down'; total: number; done: number; files: number; filesDone: number;
  status: 'queued' | 'running' | 'done' | 'error' | 'cancelled'; error?: string; speed: number; sessionId: string;
}

export interface TunnelState { id: string; status: 'stopped' | 'starting' | 'running' | 'error'; error?: string; conns: number }

export interface DesktopTicket { url: string; username: string; domain: string; password: string; host: string; port: number }

export interface HostStats { cpu: number; mem: number; memTotal: number; disk: number; load: number; uptime: number }

export type PromptReq =
  | { type: 'trust'; kind: 'ssh' | 'tls'; host: string; fingerprint: string; previous?: string; detail?: string }
  | { type: 'credentials'; host: string; username: string; needUser: boolean }
  | { type: 'notice'; host: string; text: string }
  | { type: 'run'; name: string; command: string; why: 'before' | 'after' | 'secret' | 'local'; shared: boolean }
  | { type: 'use'; name: string; host: string; credential: string; entry: string; shared: boolean }
  /** Another app of this computer asks to see a session, or to type a command in it. */
  | { type: 'aiRead'; tab: string; name: string; who: string }
  | { type: 'aiWrite'; tab: string; name: string; who: string; text: string }
  | { type: 'aiDrive'; tab: string; name: string; who: string; text: string; mode: 'ask' | 'alone' }
  | { type: 'interactive'; host: string; title: string; prompts: { prompt: string; echo: boolean }[] };
export type PromptRes = null | { ok?: true; trust?: 'once' | 'always'; username?: string; password?: string; answers?: string[]; text?: string; image?: Uint8Array; imageType?: 'image/png' | 'image/jpeg'; /** Nothing to read. */ empty?: true };

export interface Recording { file: string; name: string; at: number; size: number; kind: 'term' | 'desk' }
export interface BulkResult { id: string; name: string; status: 'running' | 'ok' | 'error'; code?: number; output: string; ms?: number }
export interface Screen { id: string; x: number; y: number; width: number; height: number; scale: number; here: boolean }

/** Open sessions on their way from the app window to the browser or back. */
export interface Handoff { tabs: { item: Item; as: Protocol; keep?: boolean }[]; layout: string }
export interface UpdateState { status: 'idle' | 'current' | 'available' | 'working'; at?: number; version?: string; notes?: string; url?: string; progress?: number; error?: string; /** This copy cannot replace itself: the person downloads the new one. */ manual?: boolean }
export interface WebAccess { on: boolean; url: string; background: boolean; browsers: { id: string; name: string; addedAt: number; lastUsed: number; connected: boolean }[] }

/** A folder of this computer announced to a remote desktop. */
export interface SharedDrive { id: number; name: string; path: string; readOnly: boolean }
export interface DriveFile { name?: string; dir: boolean; size: number; created: number; accessed: number; written: number; changed: number; attributes?: number; deletePending?: boolean }
/** One file operation asked by the remote desktop, as the RDP engine hands it over. */
export type DriveRequest = { id: number; deviceId: number; fileId: number } & (
  | { op: 'create'; path: string; desiredAccess: number; disposition: number; options: number; attributes: number; shareAccess: number }
  | { op: 'close' | 'flush' | 'stat' | 'volume' | 'reset' }
  | { op: 'read'; offset: number; length: number }
  | { op: 'write'; offset: number; data: Uint8Array }
  | { op: 'list'; path: string }
  | { op: 'setBasic'; created: number; accessed: number; written: number; changed: number; attributes: number }
  | { op: 'setSize'; size: number }
  | { op: 'setDelete'; delete: boolean }
  | { op: 'rename'; to: string; replace: boolean }
  | { op: 'announced'; accepted: boolean; resultCode: number }
);
export interface DriveReply { id: number; status: number; fileId?: number; information?: number; data?: Uint8Array; length?: number; stat?: DriveFile; entries?: DriveFile[]; total?: number; free?: number }

/** What is on the clipboard of this computer. The stamp changes when the content does. */
export interface Clip { stamp: string; text: string; html?: string; image?: Uint8Array; files: boolean }
export interface ClipFile { name: string; /** Folder inside the copy, with Windows separators. */ path?: string; size: number; lastModified: number; isDirectory?: boolean }

export interface ImportResult { items: Item[]; warnings: string[]; needsPassword?: boolean }

export interface Rpc {
  'vault:status': () => VaultStatus;
  'vault:create': (mode: 'password' | 'os', password: string) => Doc;
  'vault:unlock': (password: string) => Doc;
  'vault:lock': () => void;
  'vault:changePassword': (mode: 'password' | 'os', current: string, next: string) => void;
  'vault:move': (how: 'open' | 'save' | 'default') => VaultStatus | null;
  'doc:get': () => Doc;
  'doc:saveItems': (items: Item[]) => Doc;
  'doc:deleteItems': (ids: string[]) => Doc;
  'doc:saveCredential': (c: Credential) => Doc;
  'doc:saveSnippet': (s: Snippet) => Doc;
  'doc:saveTunnel': (t: Tunnel) => Doc;
  'doc:remove': (kind: 'credentials' | 'snippets' | 'tunnels', id: string) => Doc;
  'doc:settings': (s: Partial<Settings>) => Doc;
  'doc:forgetHost': (key: string) => Doc;
  'doc:clearHistory': () => Doc;
  'secret:reveal': (kind: 'item' | 'credential', id: string) => string;
  'term:open': (sid: string, itemId: string, cols: number, rows: number) => void;
  'term:write': (sid: string, data: string) => void;
  'term:resize': (sid: string, cols: number, rows: number) => void;
  'term:ack': (sid: string, bytes: number) => void;
  'term:close': (sid: string) => void;
  'term:break': (sid: string) => void;
  'term:log': (sid: string, on: boolean) => string | null;
  'desk:open': (sid: string, itemId: string) => DesktopTicket;
  'desk:result': (itemId: string, ok: boolean, detail?: string, sid?: string) => void;
  'desk:native': (itemId: string) => string;
  'desk:print': (sid: string, job: number, data: Uint8Array | null, kind: 'pdf' | 'ps') => string | null;
  'desk:mic': () => boolean;
  'screen:list': () => Screen[];
  'screen:full': (on: boolean) => void;
  'serial:list': () => { path: string; name: string }[];
  'bulk:run': (run: string, ids: string[], command: string) => void;
  'bulk:stop': (run: string) => void;
  'rec:term': (sid: string, on: boolean) => string | null;
  'rec:begin': (sid: string, itemId: string) => string;
  'rec:write': (id: string, data: Uint8Array) => void;
  'rec:end': (id: string) => void;
  'rec:list': () => Recording[];
  'rec:read': (file: string, at: number) => Uint8Array;
  'rec:delete': (file: string) => Recording[];
  'rec:folder': () => void;
  'log:list': () => HistoryEntry[];
  'log:export': () => string | null;
  'secret:check': (c: Credential) => { username: string };
  'app:pickFile': (kind: 'kdbx' | 'team') => string | null;
  'team:create': (name: string, memberName: string) => { doc: Doc; id: string } | null;
  'team:join': (file: string, code: string) => { doc: Doc; id: string };
  'team:members': (id: string) => TeamMember[];
  'team:invite': (id: string, name: string, role: TeamRole) => string;
  'team:role': (id: string, member: string, role: TeamRole) => TeamMember[];
  'team:remove': (id: string, member: string) => TeamMember[];
  'team:sync': (id: string) => Doc;
  'team:leave': (id: string) => Doc;
  'team:mine': (itemId: string, credentialId: string) => Doc;
  'fs:open': (sid: string, itemId: string) => { cwd: string; local: string };
  'fs:close': (sid: string) => void;
  'fs:list': (sid: string, side: 'local' | 'remote', path: string) => { path: string; entries: FileEntry[] };
  'fs:mkdir': (sid: string, side: 'local' | 'remote', path: string) => void;
  'fs:rename': (sid: string, side: 'local' | 'remote', from: string, to: string) => void;
  'fs:delete': (sid: string, side: 'local' | 'remote', path: string, dir: boolean) => void;
  'fs:chmod': (sid: string, path: string, mode: number) => void;
  'fs:read': (sid: string, side: 'local' | 'remote', path: string) => string;
  'fs:write': (sid: string, side: 'local' | 'remote', path: string, text: string) => void;
  'fs:transfer': (sid: string, dir: 'up' | 'down', sources: { path: string; dir: boolean }[], destDir: string) => void;
  'fs:cancel': (transferId: string) => void;
  'fs:ping': (sid: string) => void;
  'drive:open': (sid: string, folders: { path: string; readOnly?: boolean }[]) => { drives: SharedDrive[]; missing: string[] };
  'drive:stop': (sid: string, id: number) => void;
  'drive:op': (sid: string, q: DriveRequest) => DriveReply;
  'drive:close': (sid: string) => void;
  'save:begin': (where: 'folder' | 'clipboard') => string | null;
  'save:write': (id: string, name: string, data: Uint8Array | null) => void;
  'save:end': (id: string, ok: boolean) => string;
  'tunnel:start': (id: string) => void;
  'tunnel:stop': (id: string) => void;
  'tunnel:states': () => TunnelState[];
  'net:probe': (ids: string[]) => Record<string, number>;
  'net:wake': (id: string) => void;
  'io:import': (password?: string, file?: { name: string; data: Uint8Array }) => ImportResult | null;
  'io:export': (kind: 'backup' | 'csv', password?: string) => string | null;
  'io:sshConfig': () => ImportResult;
  'prompt:answer': (id: string, res: PromptRes) => void;
  'app:openWindow': (itemId: string) => void;
  'app:handoff': () => Handoff | null;
  'update:state': () => UpdateState;
  'update:check': () => UpdateState;
  'update:install': () => void;
  'web:state': () => WebAccess;
  'web:open': (h: Handoff) => void;
  'web:leave': (h: Handoff) => void;
  'web:background': (on: boolean) => WebAccess;
  'web:off': () => WebAccess;
  'web:revoke': (id: string) => WebAccess;
  'fs:stage': (path: string | undefined, name: string, data: Uint8Array) => string;
  'app:pickFolder': () => string | null;
  'app:awake': (on: boolean) => void;
  'app:external': (url: string) => void;
  'app:version': () => string;
  'app:saveFile': (name: string, data: Uint8Array) => string | null;
  'ai:save': (c: { provider?: AiProvider; models?: Partial<Record<AiProvider, string>>; keys?: Partial<Record<AiProvider, string>>; localUrl?: string; terminal?: boolean; cap?: number }) => Doc;
  'ai:models': (p: AiProvider) => { id: string; name: string }[];
  'ai:place': (itemId: string) => AiPlace;
  'ai:chats': () => AiChatInfo[];
  'ai:chat': (id: string) => AiChat;
  'ai:rename': (id: string, title: string) => void;
  'ai:forget': (ids: string[]) => void;
  'ai:saveProject': (p: AiProject) => Doc;
  'ai:deleteProject': (id: string) => Doc;
  'ai:source': (project: string, source: string) => string;
  'ai:mask': (text: string) => { text: string; count: number };
  'ai:preview': (q: AiAsk) => AiPreview;
  /** Puts it on the clipboard, to paste it in the chat the person already uses. Copies the picture when there is one. */
  'ai:copy': (q: AiAsk) => { count: number };
  /** Ends with the conversation as it was saved. The text arrives meanwhile as "ai" events. */
  'ai:ask': (run: string, q: AiAsk) => AiChat;
  'ai:stop': (run: string) => void;
  /** Ends when the task ends, whatever way. What happens meanwhile arrives as "pilot" events. */
  'pilot:start': (run: string, q: DriveStart) => void;
  /** Dollars that some steps cost, or nothing when the price is not known. */
  'pilot:cost': (model: string, steps: number) => number | null;
  'pilot:stop': (run: string) => void;
  'pilot:drop': (run: string) => void;
  'pilot:pause': (run: string, on: boolean) => void;
  'pilot:say': (run: string, ok: boolean, text?: string) => void;
  'pilot:did': (run: string, seq: number, d: DriveDone) => void;
  /** Turns on or off the way in for Claude Desktop and the like. Without a value it only tells. */
  'ai:link': (on?: boolean) => { on: boolean; program: string };
  'ai:bundle': () => string | null;
  'ai:tabs': (tabs: AiTab[]) => void;
  'clip:read': () => string;
  'clip:write': (text: string) => void;
  'clip:get': (last: string) => Clip | null;
  'clip:put': (c: { text?: string; html?: string; image?: Uint8Array }) => string;
  'clip:files': (sid: string) => ClipFile[];
  'clip:chunk': (sid: string, index: number, at: number, size: number) => Uint8Array;
}

export interface Events {
  'term:data': [sid: string, data: Uint8Array];
  'term:state': [sid: string, state: 'connecting' | 'open' | 'closed' | 'error', detail?: string];
  'term:stats': [sid: string, stats: HostStats];
  'fs:state': [sid: string, state: 'closed', detail?: string];
  'transfer': [t: TransferState];
  'bulk': [run: string, r: BulkResult];
  'rec': [sid: string, on: boolean];
  'tunnel': [t: TunnelState];
  'prompt': [id: string, req: PromptReq];
  'prompt:end': [id: string];
  'doc': [doc: Doc];
  'locked': [];
  'handoff': [];
  'web': [s: WebAccess];
  'ai': [run: string, text: string];
  'pilot': [run: string, v: DriveView];
  /** Asks the window to do one thing on the desktop. It answers with "pilot:did". */
  'pilot:do': [run: string, seq: number, c: DriveCall];
  'update': [s: UpdateState];
}

/** Microsoft's web client for Azure Virtual Desktop and Windows 365. */
export const AVD_HOME = 'https://windows.cloud.microsoft/';
/** The workspace and desktop of a direct link to a web client session. */
export const avdIds = (url: string): { workspace: string; resource: string } | null => {
  const m = /\/webclient\/avd\/([0-9a-f-]{36})\/([0-9a-f-]{36})/i.exec(url);
  return m ? { workspace: m[1]!, resource: m[2]! } : null;
};
/** Accounts do not share their sign in, so several companies can be open at once. */
export const avdPartition = (account: string): string => {
  let h = 0xcbf29ce484222325n;
  for (const c of new TextEncoder().encode(account.trim().toLowerCase())) h = BigInt.asUintN(64, (h ^ BigInt(c)) * 0x100000001b3n);
  return `persist:avd-${account.trim() ? h.toString(16).padStart(16, '0') : 'main'}`;
};

export const uid = (): string => globalThis.crypto.randomUUID();

export function newItem(p: Partial<Item> = {}): Item {
  const protocol = p.protocol ?? 'rdp';
  return {
    id: uid(), kind: 'connection', parentId: null, name: '', order: Date.now(), updatedAt: 0, protocol, host: '',
    port: PROTOCOLS[protocol].port, credMode: 'own', username: '', domain: '', tags: [], notes: '', favorite: false,
    options: {}, ...p,
  };
}

/** Parses "ssh user@host:22", "rdp://dom\\user@host", "host:3389" or "[::1]:22". */
export function parseQuick(text: string): Item | null {
  let s = text.trim();
  if (!s) return null;
  if (/^https?:\/\//i.test(s)) {
    try { const u = new URL(s); return newItem({ protocol: u.host === new URL(AVD_HOME).host ? 'avd' : 'web', name: u.host, host: u.hostname, port: Number(u.port) || (u.protocol === 'https:' ? 443 : 80), options: { url: s }, credMode: 'ask' }); } catch { return null; }
  }
  let protocol: Protocol | undefined;
  const com = /^(?:serial(?::\/\/|\s+))?((?:COM\d+|\/dev\/(?:tty|cu)[\w./-]+))(?:[\s,:]+(\d+))?$/i.exec(s);
  if (com) return newItem({ protocol: 'serial', name: com[1]!, host: com[1]!, options: com[2] ? { baud: Number(com[2]) } : {}, credMode: 'ask' });
  const share = /^\\\\([^\\/\s]+)(?:\\(.*))?$/.exec(s);
  if (share) return newItem({ protocol: 'smb', name: s, host: share[1]!, options: share[2] ? { remotePath: '/' + share[2].replace(/\\/g, '/') } : {}, credMode: 'ask' });
  const m = /^(rdp|vnc|ssh|telnet|sftp|ftps|ftp|smb)(?::\/\/|\s+)/i.exec(s);
  if (m) { protocol = m[1]!.toLowerCase() as Protocol; s = s.slice(m[0].length).trim().replace(/\/+$/, ''); }
  let username = '', domain = '', port = 0;
  const pm = /\s+-p\s*(\d+)/.exec(s);
  if (pm) { port = Number(pm[1]); s = s.replace(pm[0], ''); }
  const at = s.lastIndexOf('@');
  if (at >= 0) {
    username = s.slice(0, at); s = s.slice(at + 1);
    const bs = username.indexOf('\\');
    if (bs >= 0) { domain = username.slice(0, bs); username = username.slice(bs + 1); }
  }
  let host = s;
  const v6 = /^\[([^\]]+)\](?::(\d+))?$/.exec(s);
  if (v6) { host = v6[1]!; if (v6[2]) port = Number(v6[2]); }
  else if ((s.match(/:/g) ?? []).length === 1) { const [h, p] = s.split(':'); if (!/^\d+$/.test(p!)) return null; host = h!; port = Number(p); }
  if (!host || /[\s/]/.test(host) || port > 65535) return null;
  if (!protocol) protocol = (Object.entries(PROTOCOLS).find(([k, v]) => port > 0 && v.port === port && k !== 'sftp' && k !== 'ftps')?.[0] as Protocol | undefined) ?? (username && !domain ? 'ssh' : 'rdp');
  if (protocol === 'local') return null;
  return newItem({ protocol, host, port: port || PROTOCOLS[protocol].port, username, domain, name: (username ? username + '@' : '') + host, credMode: 'ask' });
}
