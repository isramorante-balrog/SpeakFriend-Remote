# Cambios / Changelog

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
