# Cambios / Changelog

## 1.7.0

**Español**
- **Claude puede controlar tus escritorios RDP y VNC.** Le das una tarea en el panel, pestaña *Controlar*, y ve la pantalla, mueve el ratón y escribe hasta terminarla. Usa tu clave de API de Claude, o tu suscripción desde la extensión de Claude Desktop.
- **Cambia lo que prometía la 1.6.0.** Hasta ahora la IA no podía ejecutar nada. Sigue siendo así en las terminales. En un escritorio puede actuar, solo si lo permites en esa conexión y solo en las tareas que tú empiezas o apruebas.
- **Tú decides cuánto.** Apruebas cada paso, con marcas en la pantalla donde hará clic, o lo dejas seguir solo. En los dos casos los scripts se leen y aprueban enteros antes de pasar al equipo, y las contraseñas las escribes tú.
- **Pausa y tope.** Tocar el escritorio lo pone en pausa al momento, y *Detener* lo termina. Cada tarea tiene un tope de pasos, minutos y dólares, y todo queda en *Actividad* y en las conversaciones.
- **Lo que debes saber.** Las capturas de la pantalla completa van a Anthropic y en ellas no se tapan claves. Claude puede equivocarse, y el aviso antes de una acción delicada no es una garantía: usa una cuenta con los permisos justos y vigílalo.

**English**
- **Claude can control your RDP and VNC desktops.** You give it a task in the panel, under *Control*, and it sees the screen, moves the mouse and types until it is done. It uses your Claude API key, or your subscription through the Claude Desktop extension.
- **This changes what 1.6.0 promised.** Until now the AI could not run anything. That is still so in terminals. On a desktop it can act, only if you allow it in that connection and only in tasks you start or approve.
- **You decide how much.** Approve each step, with marks on the screen where it will click, or let it go on alone. Either way, scripts are read and approved whole before they reach the computer, and you type the passwords.
- **Pause and limits.** Touching the desktop pauses it at once, and *Stop* ends it. Each task has a limit of steps, minutes and dollars, and everything stays in *Activity* and in the conversations.
- **What you should know.** Pictures of the whole screen go to Anthropic, and secrets are not hidden in them. Claude can make mistakes, and the warning before a delicate action is not a guarantee: use an account with just the permissions it needs, and watch it.

## 1.6.0

**Español**
- **Pregunta a la IA sobre lo que ves en la sesión.** Viene apagado: lo permites conexión por conexión, y puedes prohibirlo en una carpeta completa. Nada sale hasta que tú lo pides, ves antes el texto exacto y las claves reconocidas van tapadas. Hay tres formas:
  - **Copiar para tu chat.** Junta lo que muestra la sesión y tu pregunta para pegarlo en Claude, ChatGPT, Gemini o Copilot. Sin costo extra.
  - **Tu aplicación de escritorio.** Claude Desktop, ChatGPT, GitHub Copilot y Gemini CLI pueden pedir ver una sesión o proponer un comando. Apruebas cada petición en SpeakFriend Remote, y el comando se escribe sin pulsar Enter.
  - **Panel dentro de la aplicación**, con tu clave de API de Claude, OpenAI o Gemini, o con un modelo en tu equipo (Ollama, LM Studio). Muestra el costo estimado antes de enviar y respeta un tope mensual.
- **Conversaciones y proyectos.** Continúa la anterior o empieza otra. Un proyecto reúne conexiones con sus notas y fuentes, y nunca se mezcla con otro. Todo se guarda cifrado en la bóveda.
- En las capturas puedes tapar partes antes de enviarlas.

**English**
- **Ask the AI about what the session shows.** It is off at first: you allow it connection by connection, and can forbid it for a whole folder. Nothing leaves until you ask for it, you see the exact text first and recognised secrets are hidden. There are three ways:
  - **Copy for your chat.** Joins what the session shows and your question, to paste in Claude, ChatGPT, Gemini or Copilot. At no extra cost.
  - **Your desktop app.** Claude Desktop, ChatGPT, GitHub Copilot and Gemini CLI can ask to see a session or suggest a command. You approve each request in SpeakFriend Remote, and the command is typed without pressing Enter.
  - **A panel inside the app**, with your Claude, OpenAI or Gemini API key, or with a model on your computer (Ollama, LM Studio). It shows the estimated cost before sending and keeps to a monthly cap.
- **Conversations and projects.** Continue the last one or start another. A project joins connections with their notes and sources, and never mixes with another. Everything is kept encrypted in the vault.
- You can cover parts of a screenshot before sending it.

## 1.5.0

**Español**
- **RD Gateway.** Llega a escritorios que están detrás de la puerta de enlace de tu empresa, sin VPN. Entra con la misma cuenta del escritorio o con otra. Los archivos `.rdp` importados conservan su gateway.
- **Micrófono e impresora en RDP.** El micrófono se comparte solo mientras un programa remoto lo usa. Lo que imprimes allá se abre aquí como PDF, listo para imprimir o guardar. Los dos se activan en *Opciones* de cada conexión.
- **Todos tus monitores en RDP.** Cada pantalla muestra su parte del escritorio remoto.
- **Gestores de contraseñas.** 1Password, Bitwarden, KeePass o KeePassXC, pass, o cualquier comando tuyo. La contraseña se lee al conectar y nunca se guarda en la aplicación.
- **Comandos antes y después.** Por ejemplo, levantar una VPN al conectar y cerrarla al salir. Un comando que llega en un respaldo, una importación o una lista compartida no se ejecuta hasta que tú lo lees y lo aceptas.
- **Acciones en grupo.** Selecciona varias conexiones con `Ctrl` o `Shift` para ejecutar un comando en todas por SSH y ver cada respuesta, o para cambiar sus datos de una vez.
- **Grabación y actividad.** Graba terminales y escritorios y reprodúcelos aquí mismo. *Actividad* muestra quién se conectó, a dónde y cuánto duró, y se exporta a CSV.
- **Listas compartidas.** Un equipo usa las mismas conexiones desde una carpeta compartida, sin servidor ni cuentas. Cada persona puede editar o solo usar, y lo que cambia uno llega solo a los demás.
- **Consola serie, S3 y carpetas de Windows (SMB).** Para routers y switches por cable, para Amazon S3 y compatibles, y para carpetas compartidas con los mismos dos paneles de siempre.
- **Corregido:** 1.4.0 no podía conectarse por RDP a servidores con xrdp 0.9, el que traen Ubuntu 24.04 y Debian 12.
- **Corregido:** los medidores de CPU, RAM y disco de SSH se veían mal.

**English**
- **RD Gateway.** Reach desktops behind the gateway of your company, with no VPN. Sign in with the account of the desktop or with another one. Imported `.rdp` files keep their gateway.
- **Microphone and printer in RDP.** The microphone is shared only while a remote program uses it. What you print there opens here as a PDF, ready to print or save. Both are turned on in *Options* of each connection.
- **All your monitors in RDP.** Each screen shows its part of the remote desktop.
- **Password managers.** 1Password, Bitwarden, KeePass or KeePassXC, pass, or any command of yours. The password is read when you connect and never saved in the app.
- **Commands before and after.** For example, bring up a VPN when you connect and close it when you leave. A command that arrives in a backup, an import or a shared list does not run until you read it and accept it.
- **Bulk actions.** Select several connections with `Ctrl` or `Shift` to run one command on all of them over SSH and see each answer, or to change their details at once.
- **Recording and activity.** Record terminals and desktops and play them right here. *Activity* shows who connected, where and for how long, and exports to CSV.
- **Shared lists.** A team uses the same connections from a shared folder, with no server or accounts. Each person can edit or only use, and what one changes reaches the others by itself.
- **Serial console, S3 and Windows shares (SMB).** For routers and switches over a cable, for Amazon S3 and compatible storage, and for shared folders with the same two panes as always.
- **Fixed:** 1.4.0 could not connect over RDP to servers with xrdp 0.9, the one in Ubuntu 24.04 and Debian 12.
- **Fixed:** the CPU, RAM and disk meters of SSH were drawn wrong.

## 1.4.0

**Español**
- **Azure Virtual Desktop y Windows 365.** Elige *Azure* al crear una conexión. Se abre en una pestaña con el cliente web oficial de Microsoft; cada cuenta guarda su propio inicio de sesión y puedes ir directo a un escritorio pegando su enlace. Ahí el portapapeles es de texto y los archivos se pasan con *subir* y *descargar*, como en cualquier navegador.
- **Mantener activa.** El icono de la taza en la pestaña envía una señal inofensiva para que la sesión no se bloquee ni se cierre por inactividad, y evita que tu equipo se suspenda. Sirve en RDP, VNC, SSH, Telnet, SFTP, FTP y Azure. Se puede dejar puesto por conexión o para todas, y cambiar cada cuánto. Si tu empresa bloquea la sesión por otra regla, esa regla manda.
- **Carpetas y unidades compartidas en RDP.** Aparecen como unidades en el equipo remoto. Agrégalas en la conexión o con la sesión abierta, completas o solo para leer.
- **Copiar y pegar completo en RDP.** Texto, texto con formato, imágenes, archivos y carpetas, en ambos sentidos. Lo copiado allá se puede pegar en cualquier carpeta de este equipo.
- **Sonido en RDP**, con botón para silenciar.
- Motor de RDP más nuevo, compilado en este proyecto.
- Al elegir una pestaña ya puedes escribir sin hacer otro clic.
- Si vienes de 1.2.0: RDP Manager Pro ahora se llama SpeakFriend Remote. Es la misma aplicación y conserva todo; las notas de 1.3.0 explican los detalles para Ubuntu, Debian y macOS.

**English**
- **Azure Virtual Desktop and Windows 365.** Choose *Azure* when you create a connection. It opens in a tab with the official Microsoft web client; each account keeps its own sign in, and you can go straight to a desktop by pasting its link. The clipboard there is text only and files go through *upload* and *download*, as in any browser.
- **Keep alive.** The cup icon on the tab sends a harmless signal so the session does not lock or close when idle, and keeps your computer from going to sleep. It works in RDP, VNC, SSH, Telnet, SFTP, FTP and Azure. It can stay on for one connection or for all, and you choose how often. If your company locks the session through another rule, that rule wins.
- **Shared folders and drives in RDP.** They appear as drives on the remote computer. Add them in the connection or while the session is open, in full or read only.
- **Complete copy and paste in RDP.** Text, formatted text, images, files and folders, both ways. What you copy there can be pasted in any folder on this computer.
- **Sound in RDP**, with a mute button.
- A newer RDP engine, built in this project.
- After choosing a tab you can type without another click.
- Coming from 1.2.0: RDP Manager Pro is now called SpeakFriend Remote. It is the same app and keeps everything; the 1.3.0 notes have the details for Ubuntu, Debian and macOS.

## 1.3.0

**Español**
- **RDP Manager Pro ahora se llama SpeakFriend Remote.** Es la misma aplicación: tus conexiones, contraseñas y ajustes se conservan, y la actualización llega sola como siempre.
- En Ubuntu y Debian (`.deb`), abre la aplicación desde el menú después de actualizar; esta vez no se vuelve a abrir sola.
- En macOS, arrastra la aplicación nueva a *Aplicaciones* y borra la anterior.
- Vuelven los instaladores para macOS, que faltaron en 1.1.0 y 1.2.0. El sistema puede pedir tu contraseña para que la versión nueva use el llavero: elige *Permitir siempre*.

**English**
- **RDP Manager Pro is now called SpeakFriend Remote.** It is the same app: your connections, passwords and settings stay, and the update arrives by itself as always.
- On Ubuntu and Debian (`.deb`), open the app from the menu after updating; this time it does not open again by itself.
- On macOS, drag the new app to *Applications* and delete the previous one.
- The macOS installers are back; 1.1.0 and 1.2.0 did not have them. The system may ask for your password so the new version can use the keychain: choose *Always Allow*.

## 1.2.0

**Español**
- **Actualizaciones automáticas.** La aplicación busca versiones nuevas al abrir y dos veces al día. Cuando hay una, aparece el botón *Actualizar* con las novedades; con un clic la descarga, comprueba su huella, la instala y vuelve a abrir.
- Nada se instala sin tu permiso, y puedes desactivar la búsqueda en *Ajustes*, *Apariencia*. Ahí también está *Buscar ahora*.
- Si usas una versión anterior, instala esta a mano una sola vez. Las siguientes llegarán solas.

**English**
- **Automatic updates.** The app looks for new versions when it opens and twice a day. When there is one, an *Update* button appears with what is new; one click downloads it, checks its fingerprint, installs it and opens the app again.
- Nothing is installed without your say, and you can turn the check off in *Settings*, *Appearance*. *Check now* is there too.
- If you use an earlier version, install this one by hand once. The next ones will come by themselves.

## 1.1.0

**Español**
- **Úsalo desde el navegador.** El botón *Ir al navegador* abre la misma interfaz en tu navegador, con todas tus conexiones. Las sesiones abiertas se cierran en la ventana y se vuelven a conectar allá. *Ir a la aplicación* hace el camino de regreso.
- **Dirección fija** `http://127.0.0.1:7345/` para guardarla en favoritos y entrar directo. Responde mientras la aplicación esté abierta o en segundo plano.
- **Inicio con el equipo** (opcional): deja la aplicación en segundo plano para que la dirección siempre responda.
- Solo se puede entrar desde este mismo equipo y con navegadores que tú apruebes. Puedes quitarles el acceso cuando quieras.

**English**
- **Use it from the browser.** *Go to the browser* opens the same interface in your browser with all your connections. Open sessions close in the window and connect again there. *Go to the app* takes you back.
- **Fixed address** `http://127.0.0.1:7345/` to bookmark. It answers while the app is open or in the background.
- **Start with the computer** (optional), in the background, so the address always answers.
- Only this computer can get in, and only browsers you approve. You can remove their access at any time.

## 1.0.0

**Español**
- Primera versión: RDP, VNC, SSH, Telnet, SFTP, FTP, FTPS, terminal local y consolas web en una sola ventana, sin límite de conexiones, sesiones ni túneles.
- Pestañas, vista de hasta 4 sesiones y ventanas adicionales.
- Bóveda cifrada con contraseña maestra o llavero del sistema, y respaldo cifrado.
- Túneles SSH locales, remotos y SOCKS5, saltos encadenados, comandos guardados y escritura en varias terminales.
- Importa mRemoteNG, RDCMan, `.rdp`, PuTTY, MobaXterm, OpenSSH y CSV.
- Límites conocidos: el RDP integrado no tiene sonido, impresoras, unidades compartidas ni RD Gateway. Los instaladores no están firmados.

**English**
- First release: RDP, VNC, SSH, Telnet, SFTP, FTP, FTPS, local terminal and web consoles in one window, with no limit on connections, sessions or tunnels.
- Tabs, split view of up to 4 sessions, and extra windows.
- Vault encrypted with a master password or the system keystore, and encrypted backups.
- Local, remote and SOCKS5 SSH tunnels, chained jump hosts, snippets, and typing into several terminals.
- Imports mRemoteNG, RDCMan, `.rdp`, PuTTY, MobaXterm, OpenSSH and CSV.
- Known limits: embedded RDP has no sound, printers, shared drives or RD Gateway. Installers are not signed.
