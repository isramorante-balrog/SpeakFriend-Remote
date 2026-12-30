<p align="center"><img src="build/icon.png" width="96" alt=""></p>
<h1 align="center">SpeakFriend Remote</h1>
<p align="center">Todas tus conexiones remotas en una sola ventana. Gratis, de código abierto y sin límites de sesiones.<br><a href="README.en.md">English</a> · <a href="https://github.com/isramorante-balrog/SpeakFriend-Remote/releases/latest">Descargar</a> · <a href="docs/RUNBOOK.md">Runbook</a> · <a href="SECURITY.md">Seguridad</a></p>

![Cuatro sesiones a la vez: SSH, RDP, SFTP y VNC](docs/img/sesiones.png)

## Qué hace

| | |
|---|---|
| **Protocolos** | RDP, Azure Virtual Desktop y Windows 365, VNC, SSH, Telnet, consola serie, SFTP, FTP, FTPS, S3, carpetas de Windows (SMB), terminal local y consolas web |
| **Sesiones** | Pestañas sin límite, vista de 1, 2 o 4 sesiones y ventanas adicionales |
| **Navegador** | La misma interfaz en tu navegador, en una dirección local fija, con un botón para pasar de un lado al otro |
| **RDP** | NLA, resolución que se ajusta a la ventana, copiar y pegar texto, imágenes, archivos y carpetas en ambos sentidos, carpetas compartidas como unidades, sonido, micrófono, impresora, varios monitores, RD Gateway, capturas, botón para abrir la conexión en el cliente nativo |
| **Mantener activa** | Un botón en la pestaña evita que la sesión se bloquee o se cierre por inactividad |
| **SSH** | Contraseña, llave o agente, saltos encadenados, CPU, RAM y disco del servidor en vivo, registro de sesión, escribir en varias terminales a la vez |
| **Túneles** | Locales, remotos y SOCKS5, sin límite y con inicio automático |
| **Archivos** | Dos paneles, arrastrar y soltar, carpetas completas, cola con cancelación, editor de texto y permisos |
| **Organización** | Carpetas que heredan acceso, etiquetas, favoritos, historial, búsqueda con `Ctrl+Shift+K`, comandos guardados con `{{variables}}` |
| **Contraseñas** | Guardadas en la bóveda, o leídas al conectar desde 1Password, Bitwarden, KeePassXC, pass o un comando tuyo |
| **Automatizar** | Comandos antes de conectar y al terminar, un comando en muchos servidores a la vez, cambios en grupo |
| **Claude controla** | Dale una tarea y usa el ratón y el teclado de un escritorio RDP o VNC, con tu permiso, pausa y tope. Apagado hasta que lo permites en cada conexión |
| **IA** | Pregunta sobre lo que ves: copiar para tu chat, tu aplicación de Claude, ChatGPT o GitHub Copilot, o un panel con tu clave. Apagada hasta que la permites en cada conexión |
| **Registro** | Grabación de terminales y escritorios con reproductor, y actividad con duración que se exporta a CSV |
| **Equipos** | Listas compartidas cifradas en una carpeta común, con permisos de editar o solo usar |
| **Red** | Comprobar qué servidores responden, Wake-on-LAN |
| **Migración** | Importa mRemoteNG, RDCMan, `.rdp`, PuTTY, MobaXterm, OpenSSH y CSV |
| **Bóveda** | AES-256-GCM con contraseña maestra o el llavero del sistema, bloqueo automático, respaldo cifrado, archivo que puedes poner en tu propia carpeta sincronizada |

No hay cuenta, telemetría, publicidad ni versión de pago. Lo único que la aplicación consulta por su cuenta es si hay una versión nueva en GitHub, y se puede desactivar.

![Archivos por SFTP](docs/img/archivos.png)

## Desde el navegador

![La misma interfaz dentro del navegador](docs/img/navegador.png)

1. Pulsa **Ir al navegador** en la barra superior y confirma. Tus sesiones abiertas se vuelven a conectar en el navegador.
2. Guarda `http://127.0.0.1:7345/` en favoritos para entrar directo la próxima vez.
3. Marca *Iniciar con el equipo, en segundo plano* si quieres que la dirección responda siempre. Sin eso, la aplicación tiene que estar abierta.

Al cerrar la ventana, la aplicación sigue en la bandeja del sistema mientras el acceso esté activo. Solo responde a este equipo y a los navegadores que apruebes. En el navegador, `Ctrl+W`, `Ctrl+T` y `Ctrl+N` los toma el propio navegador; en Chrome y Edge, la pantalla completa los envía a la sesión.

## Azure Virtual Desktop

1. Pulsa **+** y elige **Azure**. Escribe tu cuenta de empresa si quieres; con varias cuentas, crea una conexión para cada una.
2. Inicia sesión en la página de Microsoft. La contraseña y la verificación en dos pasos no pasan por la aplicación.
3. Para abrir siempre el mismo escritorio, entra a él, copia la dirección de la barra y pégala en *Enlace directo a un escritorio*.

## Listas compartidas

1. Abre **Listas compartidas**, crea una y guarda el archivo en una carpeta que todos puedan abrir y escribir: OneDrive, Dropbox, Google Drive o una carpeta de red.
2. Invita a cada persona. La aplicación da un código para cada una; envíaselo por un medio distinto al de la carpeta.
3. La otra persona elige *Unirse a una*, el archivo y su código.

Quien solo puede usar no ve las contraseñas en la aplicación, pero su equipo las necesita para conectar, así que alguien con conocimientos podría sacarlas. Al quitar a una persona, cambia también las contraseñas que conocía. Más en [SECURITY.md](SECURITY.md).

## Preguntar a la IA

Pulsa el icono de las chispas en una sesión y permite la IA en esa conexión. Con equipos de clientes, confirma antes que lo aceptan; para prohibirla en una carpeta, edítala y marca *Prohibir la IA en todo lo que contiene*.

| Forma | Qué necesitas | Costo |
|---|---|---|
| Copiar y pegar en tu chat | Claude, ChatGPT, Gemini o Copilot | Ninguno extra |
| Desde Claude Desktop, ChatGPT, GitHub Copilot o Gemini CLI | Activarlo en *Ajustes*, *Inteligencia artificial* | El de tu suscripción |
| Panel de la aplicación | Clave de API de Claude, OpenAI o Gemini | Por uso, con estimado y tope |
| Panel con un modelo local | Ollama o LM Studio | Ninguno |

En las terminales la IA nunca ejecuta nada: propone, y tú pulsas Enter. La aplicación tapa las claves que reconoce, pero ningún filtro las reconoce todas, así que revisa el texto antes de enviarlo. Los pasos están en el [runbook](docs/RUNBOOK.md#fase-2l-preguntar-a-la-ia).

## Dejar que Claude controle un escritorio

En una sesión RDP o VNC abre el panel de IA, elige *Controlar* y permítelo en esa conexión. Escribe la tarea, elige si apruebas cada paso o si sigue solo, y pulsa *Empezar*. Tocar el escritorio lo pone en pausa.

| Modelo | 20 pasos | 40 pasos |
|---|---|---|
| Haiku 5.5 | US$0.01 | US$0.04 |
| Sonnet 5.6 | US$0.23 | US$0.53 |
| Opus 5.6 | US$0.46 | US$1.06 |

Son cálculos con los precios de diciembre de 2026, no mediciones. Los planes Max y Team de Claude [incluyen créditos de API cada mes](https://platform.claude.com/docs/en/about-claude/api-credits-for-subscribers). Sin clave, la extensión de Claude Desktop hace lo mismo con tu suscripción.

> [!WARNING]
> Claude puede equivocarse, y un texto en la pantalla puede intentar engañarlo. Las capturas de la pantalla completa van a Anthropic sin tapar claves. Usa una cuenta con los permisos justos, prueba primero en un equipo que no sea crítico y no lo dejes sin vigilar. Más en [SECURITY.md](SECURITY.md).

Consulta los cambios de cada versión en [CHANGELOG.md](CHANGELOG.md).

## Instalación

Descarga el archivo de tu sistema en [Releases](https://github.com/isramorante-balrog/SpeakFriend-Remote/releases/latest).

| Sistema | Archivo |
|---|---|
| Windows | `...-win-x64.exe` o `...-win-arm64.exe`. El `.zip` funciona sin instalar |
| macOS | `...-mac-arm64.dmg` (Apple Silicon) o `...-mac-x64.dmg` (Intel) |
| Ubuntu y Debian | `.deb` (recomendado) |
| Otras distribuciones | `.AppImage` |

Desde la versión 1.2.0 la aplicación se actualiza sola cuando tú lo apruebas: aparece *Actualizar* en la barra superior. La copia `.zip` solo avisa, y en Ubuntu y Debian se pide la contraseña de administrador. En macOS, el sistema puede pedirte otra vez permiso para usar el llavero después de actualizar.

Los instaladores **no están firmados** con un certificado comercial, así que el sistema avisará la primera vez. En Windows: *Más información* y luego *Ejecutar de todas formas*. En macOS: *Ajustes del Sistema*, *Privacidad y seguridad*, *Abrir de todos modos*. Antes de hacerlo, compara el archivo con `SHA256SUMS.txt`; el [runbook](docs/RUNBOOK.md) explica cómo.

## Frente a la competencia

Datos de las ediciones gratuitas, consultados en diciembre de 2026.

| Producto | Límite principal de la edición gratuita |
|---|---|
| MobaXterm Home | 12 sesiones, 2 túneles SSH, 4 macros; solo Windows [[1]](https://thebackroomtech.com/best-remote-connection-managers-sysadmins-ssh-rdp-vnc/) |
| Royal TS | 10 conexiones y 10 credenciales; sin cliente para Linux [[1]](https://thebackroomtech.com/best-remote-connection-managers-sysadmins-ssh-rdp-vnc/) |
| Remote Desktop Manager Free | Sin integración con gestores de contraseñas ni estado de conexión en tiempo real, entre otras funciones [[2]](https://docs.devolutions.net/rdm/overview-of-devolutions-rdm/compare-editions) |
| Termius Starter | Sincronización y registros de sesión son de pago [[3]](https://termius.com/pricing) |
| mRemoteNG | Gratis y abierto; solo Windows [[1]](https://thebackroomtech.com/best-remote-connection-managers-sysadmins-ssh-rdp-vnc/) |
| **SpeakFriend Remote** | Sin límite de conexiones, credenciales, sesiones ni túneles; Windows, macOS y Linux |

[electerm](https://github.com/electerm/electerm) es otra opción abierta muy completa. Aquí el énfasis está en la bóveda cifrada, la verificación de certificados RDP antes de enviar la contraseña y la herencia de accesos.

## Lo que todavía no hace

- Azure Virtual Desktop usa el cliente web de Microsoft, así que ahí el portapapeles es solo de texto y los archivos se suben y se descargan. Falta probarlo con una cuenta real de empresa; si algo falla, abre un reporte.
- FTP y FTPS no pasan por un salto SSH.
- El RDP se ha probado con xrdp y con FreeRDP, y el RD Gateway con [rdpgw](https://github.com/bolkedebruin/rdpgw). Falta una prueba contra Windows Server y su RD Gateway, y ahí también falta probar la impresora, porque esos servidores de prueba no imprimen; si algo falla, [abre un reporte](https://github.com/isramorante-balrog/SpeakFriend-Remote/issues).
- El RD Gateway no usa tarjeta inteligente ni la verificación en dos pasos que abre una página web.
- 1Password y Bitwarden se leen con sus herramientas `op` y `bw`, que hay que instalar aparte. Falta probarlos con cuentas reales.
- Las grabaciones de escritorio no llevan sonido. Las de Azure y consolas web no existen todavía.
- La actividad se guarda en la bóveda de cada persona; no hay auditoría central para equipos.
- La IA se ha probado con servicios simulados y con los programas oficiales de Codex, GitHub Copilot, Gemini y Claude Code solo hasta el registro. Falta probarla con cuentas reales.
- El control de escritorios se ha probado con xrdp y servidores VNC y un Claude simulado. Falta probarlo con Claude real y con Windows. Con xrdp 0.9 no llegan los acentos al teclear, pero sí al pegar.
- La aplicación Copilot de Microsoft no permite conectar programas de tu equipo, así que con ella se usa *Copiar*.
- Usar todos los monitores funciona en la aplicación, no en el navegador.

## Desarrollo

```powershell
npm ci            # dependencias
npm start         # compilar y abrir
npm run check     # tipos, estilo y pruebas unitarias
npm run test:e2e  # la aplicación real contra un servidor SSH de prueba
npm run test:browser  # la interfaz dentro de Chrome
npm run test:ai   # la IA y la extensión, contra servicios simulados
npm run dist      # instaladores en release/
```

Electron, TypeScript y React, con [IronRDP](https://github.com/Devolutions/IronRDP), [noVNC](https://github.com/novnc/noVNC), [xterm.js](https://xtermjs.org), [ssh2](https://github.com/mscdex/ssh2) y [basic-ftp](https://github.com/patrickjuchli/basic-ftp). Consulta [CONTRIBUTING.md](CONTRIBUTING.md).

Licencia [MIT](LICENSE). Componentes de terceros en [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Proyecto independiente, sin relación con Microsoft ni con los productos mencionados.

Hasta la versión 1.2 se llamó RDP Manager Pro.
