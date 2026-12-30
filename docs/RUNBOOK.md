# Runbook de SpeakFriend Remote

Todos los comandos son para **PowerShell 7 (`pwsh`)** y funcionan en Windows, macOS y Linux salvo que se indique. Ejecuta las fases en orden. Cada paso que publica o borra algo va solo y después de una verificación.

| Fase | Para qué | ¿Cambia algo fuera de tu equipo? |
|---|---|---|
| [1](#fase-1-descargar-verificar-e-instalar) | Descargar, verificar e instalar | No |
| [2](#fase-2-primer-uso) | Crear la bóveda y la primera conexión | No |
| [3](#fase-3-respaldar-y-restaurar) | Respaldar y restaurar | No |
| [4](#fase-4-preparar-el-código) | Preparar el código | No |
| [5](#fase-5-comprobar-sin-publicar) | Comprobar y empaquetar sin publicar | No |
| [6](#fase-6-publicar-una-versión) | Publicar una versión | **Sí** |
| [7](#fase-7-retirar-una-versión) | Retirar una versión | **Sí, borra** |

Para usar la aplicación bastan las fases 1 a 3. El uso desde el navegador está en [2B](#fase-2b-usarla-desde-el-navegador), Azure en [2D](#fase-2d-azure-virtual-desktop) y las carpetas compartidas, el portapapeles y *Mantener activa* en [2E](#fase-2e-carpetas-portapapeles-y-mantener-activa). Lo nuevo de 1.7.0: [Claude controla un escritorio](#fase-2m-claude-controla-un-escritorio). De 1.6.0: [preguntar a la IA](#fase-2l-preguntar-a-la-ia). De 1.5.0: [RD Gateway, micrófono, impresora y monitores](#fase-2f-rd-gateway-micrófono-impresora-y-monitores), [gestores de contraseñas](#fase-2g-gestores-de-contraseñas), [comandos y acciones en grupo](#fase-2h-comandos-y-acciones-en-grupo), [grabaciones](#fase-2i-grabaciones-y-actividad), [listas compartidas](#fase-2j-listas-compartidas) y [consola serie, S3 y carpetas de Windows](#fase-2k-consola-serie-s3-y-carpetas-de-windows).

## Fase 1. Descargar, verificar e instalar

Necesitas [GitHub CLI](https://cli.github.com) con sesión iniciada. También puedes bajar los archivos desde la página de Releases y seguir en 1.3.

**1.1 Sesión en GitHub**

```powershell
gh auth status
```

Resultado esperado: `✓ Logged in to github.com account <tu usuario>`. Si no aparece, ejecuta `gh auth login`.

**1.2 Descargar**

```powershell
$Repo   = 'isramorante-balrog/SpeakFriend-Remote'
$Tag    = 'v1.7.0'
$Folder = Join-Path $HOME 'Downloads' "speakfriend-remote-$Tag"
New-Item -ItemType Directory -Path $Folder -Force | Out-Null
gh release download $Tag --repo $Repo --pattern '*win-x64.exe' --pattern 'SHA256SUMS.txt' --dir $Folder
Get-ChildItem $Folder
```

| Parámetro | Significado |
|---|---|
| `$Tag` | Versión que quieres instalar |
| `--repo` | Repositorio de origen |
| `--pattern` | Archivos a bajar. En macOS usa `'*mac-arm64.dmg'` o `'*mac-x64.dmg'`; en Linux `'*.deb'` o `'*.AppImage'` |
| `--dir` | Carpeta de destino |

Resultado esperado: el instalador y `SHA256SUMS.txt`.

**1.3 Verificar**

```powershell
$File     = Get-ChildItem $Folder -File | Where-Object Name -ne 'SHA256SUMS.txt' | Select-Object -First 1
$Expected = (Select-String -Path "$Folder/SHA256SUMS.txt" -SimpleMatch $File.Name).Line.Split(' ')[0]
$Actual   = (Get-FileHash $File.FullName -Algorithm SHA256).Hash
$Actual -eq $Expected
```

Resultado esperado: `True`.

> **STOP & VERIFY:** confirma que la salida es `True` antes de ejecutar el instalador. Si es `False`, borra el archivo y descárgalo otra vez.

**1.4 Instalar**

| Sistema | Comando | Aviso esperado |
|---|---|---|
| Windows | `Start-Process $File.FullName` | SmartScreen: *Más información*, *Ejecutar de todas formas* |
| macOS | `open $File.FullName` y arrastra la app a Aplicaciones | Gatekeeper: *Ajustes del Sistema*, *Privacidad y seguridad*, *Abrir de todos modos* |
| Ubuntu y Debian | `sudo apt install $File.FullName` | Ninguno |
| Otro Linux | `chmod +x $File.FullName`, y luego `& $File.FullName` | Requiere FUSE 2 (`libfuse2`) |

Los avisos aparecen porque los instaladores no están firmados. Éxito: la aplicación abre en la pantalla para crear la bóveda.

## Fase 2. Primer uso

1. Elige cómo proteger la bóveda. *Contraseña maestra* sirve para llevarla a otro equipo; *llavero del sistema* abre sin preguntar en este equipo.

> **STOP & VERIFY:** confirma que guardaste la contraseña maestra en un lugar seguro antes de cargar conexiones. No existe forma de recuperarla.

2. Comprueba que tu equipo alcanza el servidor.

```powershell
Test-NetConnection -ComputerName 192.168.1.10 -Port 3389   # solo Windows
```

| Parámetro | Significado |
|---|---|
| `-ComputerName` | Nombre o IP del servidor |
| `-Port` | RDP 3389, SSH y SFTP 22, VNC 5900, FTP 21, FTPS implícito 990, Telnet 23 |

Resultado esperado: `TcpTestSucceeded : True`. En otros sistemas usa el botón *Comprobar qué servidores responden*.

3. Pulsa **+**, elige el protocolo, llena los datos y pulsa *Guardar y conectar*.
4. La primera vez verás la huella del servidor.

> **STOP & VERIFY:** confirma que la huella coincide con la del servidor antes de pulsar *Confiar y conectar*. En un servidor SSH se obtiene con `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub`.

Éxito: el punto de la pestaña queda verde.

| Mensaje | Qué revisar |
|---|---|
| El servidor rechazó la conexión (`ECONNREFUSED`) | El puerto o que el servicio esté encendido |
| `ETIMEDOUT` | Firewall, VPN o dirección |
| Usuario o contraseña incorrectos | Credencial y dominio |
| La llave o el certificado cambió | No continúes hasta saber por qué cambió |

## Fase 2B. Usarla desde el navegador

**2B.1 Activar.** Pulsa *Ir al navegador* en la barra superior y confirma en la ventana. Éxito: el navegador abre con tus conexiones y las sesiones que tenías se vuelven a conectar.

**2B.2 Comprobar la dirección**

```powershell
$Url = 'http://127.0.0.1:7345/'
(Invoke-WebRequest -Uri $Url).StatusCode
```

| Parámetro | Significado |
|---|---|
| `-Uri` | Tu dirección. Si otro programa ocupa el puerto 7345 se usa el siguiente libre; la correcta aparece en la ventana del botón |

Resultado esperado: `200`. Si no conecta, la aplicación no está abierta o el acceso está desactivado.

**2B.3 Entrar directo.** Guarda la dirección en favoritos. Marca *Iniciar con el equipo, en segundo plano* para que responda siempre.

```powershell
Start-Process $Url
```

**2B.4 Otro navegador.** Abre la dirección y pulsa *Pedir acceso*. La aplicación preguntará si lo dejas entrar.

> **STOP & VERIFY:** confirma que tú lo pediste y que el número de la aplicación es el mismo que muestra el navegador antes de pulsar *Permitir*. Ese navegador podrá usar todas tus conexiones.

**2B.5 Desactivar.** En la misma ventana, *Desactivar acceso* cierra la dirección y sus sesiones, y el icono de basura quita un solo navegador. Compruébalo:

```powershell
Test-NetConnection -ComputerName 127.0.0.1 -Port 7345   # solo Windows
```

Resultado esperado: `TcpTestSucceeded : False`.

## Fase 2C. Actualizar

La búsqueda es automática. Para hacerla en el momento: *Ajustes*, *Apariencia*, *Buscar ahora*.

**2C.1 Ver qué versión hay publicada**

```powershell
$Repo = 'isramorante-balrog/SpeakFriend-Remote'
(Invoke-RestMethod -Uri "https://api.github.com/repos/$Repo/releases/latest").tag_name
```

`-Uri` es la misma dirección que consulta la aplicación. Resultado esperado: `v1.7.0` o posterior.

**2C.2 Instalar.** Pulsa *Actualizar* en la barra superior y lee las novedades.

> **STOP & VERIFY:** confirma que no tienes trabajo a medias en sesiones abiertas y que tu respaldo (fase 3) está al día antes de pulsar *Actualizar y reiniciar*. Las sesiones se cierran.

Éxito: la aplicación se cierra, vuelve a abrir y *Ajustes* muestra la versión nueva. Si dice que la huella no coincide, no se instaló nada; vuelve a intentarlo más tarde.

## Fase 2D. Azure Virtual Desktop

**2D.1 Comprobar que tu red llega al servicio**

```powershell
$Avd = 'https://windows.cloud.microsoft/'
(Invoke-WebRequest -Uri $Avd -MaximumRedirection 5).StatusCode
```

| Parámetro | Significado |
|---|---|
| `-Uri` | Cliente web de Microsoft para Azure Virtual Desktop y Windows 365 |
| `-MaximumRedirection` | Cuántos saltos se siguen hasta la página final |

Resultado esperado: `200`. Si falla, revisa el proxy o el firewall de tu empresa.

> **STOP & VERIFY:** confirma el `200` y que tu cuenta tiene un escritorio asignado antes de crear la conexión. Sin escritorio asignado, la página abre vacía.

**2D.2 Crear la conexión.** Pulsa **+**, elige *Azure*, escribe tu cuenta (opcional) y pulsa *Guardar y conectar*. Inicia sesión en la página de Microsoft. Éxito: ves tus escritorios y, al abrir uno, sigue en la misma pestaña.

**2D.3 Ir directo a un escritorio.** Abre el escritorio, copia la dirección de la barra y pégala en *Enlace directo a un escritorio*. Tiene esta forma:

```text
https://windows.cloud.microsoft/webclient/avd/<id del área de trabajo>/<id del recurso>
```

**2D.4 Abrir en la app de Windows (solo Windows).** Con el enlace directo guardado, usa *Abrir con el cliente nativo*. Requiere [Windows App](https://learn.microsoft.com/windows-app/). Ahí sí hay portapapeles de archivos y varios monitores, si tu empresa lo permite.

## Fase 2E. Carpetas, portapapeles y mantener activa

**2E.1 Preparar una carpeta para compartir**

```powershell
$Share = Join-Path $HOME 'Compartida'
New-Item -ItemType Directory -Path $Share -Force | Out-Null
Get-ChildItem $Share -Recurse | Select-Object FullName, Length
```

| Parámetro | Significado |
|---|---|
| `-Path` | Carpeta que verá el equipo remoto |
| `-Force` | No da error si ya existe, y no borra nada |
| `-Recurse` | Muestra también lo que hay en las subcarpetas |

> **STOP & VERIFY:** confirma que en la lista no hay nada que el servidor no deba ver o borrar antes de compartirla. Si solo vas a enviar archivos, elige *solo para leer*.

**2E.2 Compartirla.** En la conexión RDP: *Opciones*, *Agregar carpeta*. Con la sesión abierta: barra superior del escritorio, icono de disco, *Compartir una carpeta*. Compruébalo dentro del equipo remoto con Windows:

```powershell
Test-Path '\\tsclient\Compartida'
Copy-Item '\\tsclient\Compartida\prueba.txt' -Destination $HOME
Get-FileHash (Join-Path $HOME 'prueba.txt') -Algorithm SHA256
```

`\\tsclient` es tu equipo visto desde el remoto; `-Destination` es la carpeta de allá. Resultado esperado: `True` y el mismo `Hash` que da `Get-FileHash` en tu equipo.

**2E.3 Copiar y pegar.** Copia en un lado y pega en el otro. Cuando copias archivos en el remoto aparece un aviso: *Copiar a este equipo* los deja listos para pegar aquí, y *Guardar en una carpeta* los guarda directo. Los archivos de más de 2 GB van mejor por la carpeta compartida.

**2E.4 Mantener activa.** Pulsa la taza en la barra de la sesión o el clic derecho en la pestaña. En *Opciones* de la conexión se deja fija y se cambia cada cuánto (60 segundos si no lo cambias). En Windows remoto puedes ver el tiempo inactivo:

```powershell
query user
```

Resultado esperado: la columna `IDLE TIME` de tu sesión no pasa de `1`.

> **STOP & VERIFY:** confirma que las reglas de tu empresa permiten mantener sesiones abiertas antes de dejarlo fijo. La aplicación no cambia ninguna política del servidor.

## Fase 2F. RD Gateway, micrófono, impresora y monitores

**2F.1 Comprobar que llegas al gateway**

```powershell
$Gateway = 'gateway.empresa.com'
Test-NetConnection -ComputerName $Gateway -Port 443   # solo Windows
```

| Parámetro | Significado |
|---|---|
| `-ComputerName` | Dirección del RD Gateway, no la del escritorio |
| `-Port` | 443, salvo que tu empresa use otro. En ese caso escribe `gateway.empresa.com:8443` en la aplicación |

Resultado esperado: `TcpTestSucceeded : True`.

> **STOP & VERIFY:** confirma `True` y que tu cuenta tiene permiso en el gateway antes de configurar la conexión.

**2F.2 Configurarlo.** En la conexión RDP: *Opciones*, *RD Gateway*. En *Servidor* va el nombre del escritorio tal como lo ve la red de la empresa. Éxito: el escritorio abre. El error dice si falló la cuenta, el permiso para entrar o el permiso para llegar a ese equipo.

**2F.3 Micrófono e impresora.** Actívalos en *Opciones* y vuelve a conectar. Dentro del equipo remoto con Windows:

```powershell
Get-Printer | Where-Object Name -like '*SpeakFriend*' | Select-Object Name, DriverName, PortName
```

`-like` busca por parte del nombre. Resultado esperado: una impresora redirigida. Al imprimir en ella, el documento se abre en tu equipo.

**2F.4 Todos los monitores.** Con la sesión abierta, pulsa *Usar todos los monitores* en la barra. Se vuelve a conectar con un escritorio que cubre todas tus pantallas.

## Fase 2G. Gestores de contraseñas

**2G.1 Comprobar la herramienta**

```powershell
op --version              # 1Password
bw status                 # Bitwarden
keepassxc-cli --version   # KeePass y KeePassXC
```

Resultado esperado: un número de versión, y en Bitwarden un JSON con `"status":"locked"` o `"unlocked"`. Si dice `unauthenticated`, ejecuta `bw login`.

> **STOP & VERIFY:** confirma que tu herramienta responde antes de crear la credencial. En 1Password activa además *Integrate with 1Password CLI* en los ajustes de su aplicación.

**2G.2 Crear la credencial.** *Credenciales*, *Credencial nueva*, elige *Dónde está la contraseña*, escribe la entrada y pulsa *Probar*. Éxito: `Funciona. Usuario: ...`. La contraseña no se muestra ni se guarda.

## Fase 2H. Comandos y acciones en grupo

**2H.1 Probar el comando fuera de la aplicación**

```powershell
$env:SF_NAME = 'Prueba'; $env:SF_HOST = '192.168.1.10'
pwsh -NoProfile -NonInteractive -Command 'rasdial "VPN Empresa"; exit $LASTEXITCODE'
$LASTEXITCODE
```

| Parámetro | Significado |
|---|---|
| `-NoProfile` | No carga tu perfil, igual que la aplicación |
| `-NonInteractive` | Falla en lugar de quedarse esperando una respuesta |
| `-Command` | El texto que vas a poner en la conexión |

Resultado esperado: `0`. Con otro número la sesión no se abre, salvo que marques *Conectar aunque ese comando falle*.

> **STOP & VERIFY:** confirma el `0` antes de copiar el comando a *Automatización*, *Comando antes de conectar*.

Variables disponibles: `SF_NAME`, `SF_HOST`, `SF_PORT`, `SF_PROTOCOL`, `SF_USER` y, al terminar, `SF_SECONDS`. En Linux y macOS el comando lo ejecuta `sh`.

**2H.2 Un comando en varios servidores.** Selecciona conexiones SSH con `Ctrl` o `Shift`, clic derecho, *Ejecutar un comando*.

> **STOP & VERIFY:** ejecuta primero un comando que solo lea, como `hostname`, y confirma que la lista de servidores es la correcta antes de ejecutar uno que cambie algo. No se puede deshacer.

## Fase 2I. Grabaciones y actividad

El botón con un círculo graba la sesión. En *Actividad y grabaciones* se reproducen y se exporta el registro.

```powershell
$Records = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'SpeakFriend Remote' 'recordings'
Get-ChildItem $Records | Sort-Object LastWriteTime -Descending | Select-Object -First 5 Name, Length
```

| Parámetro | Significado |
|---|---|
| `-Descending` | Las más nuevas primero |
| `-First` | Cuántas se muestran |

Resultado esperado: archivos `.cast` (terminales) y `.webm` (escritorios). No van cifrados.

> **STOP & VERIFY:** confirma que nadie más puede abrir esa carpeta, y que tienes permiso para grabar, antes de activar *Grabar todas las sesiones*.

## Fase 2J. Listas compartidas

**2J.1 Comprobar la carpeta común**

```powershell
$Folder = Join-Path $HOME 'OneDrive' 'Equipo'
$Probe  = Join-Path $Folder 'prueba.txt'
Set-Content -Path $Probe -Value 'ok'
Get-Content -Path $Probe
```

Resultado esperado: `ok`, y que las demás personas vean `prueba.txt`. Bórralo después con `Remove-Item -Path $Probe`.

> **STOP & VERIFY:** confirma que cada persona ve el archivo de prueba antes de crear la lista.

**2J.2 Crear e invitar.** *Listas compartidas*, *Lista nueva*, guarda el archivo `.sfteam` en esa carpeta. Escribe el nombre de la persona, elige *Puede editar* o *Solo usar* y envíale el código por otro medio.

**2J.3 Unirse.** La otra persona elige *Unirse a una*, el mismo archivo y su código. Éxito: la lista aparece en su árbol y los cambios llegan solos.

**2J.4 Quitar a alguien.** En la lista, *Quitar* junto a su nombre.

> **STOP & VERIFY:** anota qué contraseñas tenía esa lista y cámbialas en los servidores. Quitar a la persona corta los cambios nuevos, pero no borra lo que ya conocía.

Cuando una lista usa tu contraseña personal o tu gestor, la aplicación muestra el servidor y pregunta. Acepta solo si lo reconoces.

## Fase 2K. Consola serie, S3 y carpetas de Windows

```powershell
[System.IO.Ports.SerialPort]::GetPortNames()                     # puertos serie, en Windows
Test-NetConnection -ComputerName nas.local -Port 445             # carpeta de Windows
(Invoke-WebRequest -Uri 'https://s3.amazonaws.com' -SkipHttpErrorCheck).StatusCode
```

| Parámetro | Significado |
|---|---|
| `-Port` | 445 es el de las carpetas de Windows (SMB) |
| `-SkipHttpErrorCheck` | Muestra el código aunque el servicio responda con un rechazo |

Resultado esperado: tu puerto (por ejemplo `COM3`), `TcpTestSucceeded : True` y cualquier código HTTP, que demuestra que hay respuesta.

> **STOP & VERIFY:** confirma la velocidad en el manual del equipo antes de abrir la consola serie; las más comunes son 9600 y 115200. Con otra velocidad verás símbolos sin sentido.

En la caja de conexión rápida también sirven `COM3 115200`, `/dev/ttyUSB0 9600` y `\\nas\fotos`.

## Fase 2L. Preguntar a la IA

Orden: permitir la conexión, probar con *Copiar*, y solo después conectar una aplicación o una clave. Con equipos de clientes, pregunta antes si lo permiten.

**2L.1 Permitir y copiar.** Abre una sesión, pulsa las chispas y luego *Permitir en esta conexión*. Vuelve a pulsar las chispas, escribe tu pregunta y pulsa *Copiar*. Comprueba lo copiado:

```powershell
Get-Clipboard -Raw
```

| Parámetro | Significado |
|---|---|
| `-Raw` | Muestra todo como un solo texto, sin separar líneas |

Resultado esperado: tu pregunta y el texto de la sesión, con `[oculto]` en lugar de las claves reconocidas. En Linux, `Get-Clipboard` necesita `xclip`.

> **STOP & VERIFY:** confirma que no quedó ninguna clave ni dato de un cliente antes de pegarlo en un chat.

**2L.2 Conectar tu aplicación.** En *Ajustes*, *Inteligencia artificial*, marca *Dejar que otras aplicaciones de este equipo lo pidan*.

- **Claude Desktop:** pulsa *Guardar extensión para Claude Desktop*. En Claude abre *Settings*, *Extensions* y arrastra ahí el archivo. No necesita nada más.
- **ChatGPT:** en la aplicación de escritorio abre *Settings*, *MCP servers*, *Add server*, elige *STDIO*, pega el primer comando que muestran los ajustes, guarda y reinicia.
- **GitHub Copilot en VS Code:** ejecuta *MCP: Add Server* y pega el mismo comando.
- **Copilot de Microsoft:** no admite programas de tu equipo. Usa el paso 2L.1.

Todas menos Claude Desktop necesitan Node.js. Compruébalo y registra la que uses:

```powershell
node --version
$Base = $IsWindows ? $env:APPDATA : $IsMacOS ? "$HOME/Library/Application Support" : "$HOME/.config"
$Link = Join-Path $Base 'RDP Manager Pro' 'ai-link.cjs'
Test-Path $Link
```

> **STOP & VERIFY:** confirma que la versión es `v20` o superior y que la última línea dice `True` antes de ejecutar el comando de tu aplicación. Si dice `False`, falta marcar la casilla en *Ajustes*.

```powershell
codex mcp add speakfriend -- node $Link                       # ChatGPT y Codex
copilot mcp add speakfriend -- node $Link                     # GitHub Copilot CLI
gemini mcp add -s user speakfriend node $Link                 # Gemini CLI
claude mcp add --scope user speakfriend -- node $Link         # Claude Code
```

| Parámetro | Significado |
|---|---|
| `speakfriend` | Nombre con el que aparece en esa aplicación |
| `--` | Lo que sigue es el programa que se inicia, no opciones |
| `-s user`, `--scope user` | Vale para todas tus carpetas, no solo la actual |

Ejecuta solo la línea de la aplicación que uses. Resultado esperado: un mensaje como `Added global MCP server 'speakfriend'`. Después, con una sesión permitida abierta, pide: *lista mis sesiones de SpeakFriend y lee la primera*. SpeakFriend Remote muestra el texto y espera tu respuesta. ChatGPT deja de esperar al minuto; para darle más tiempo agrega `tool_timeout_sec = 300` bajo `[mcp_servers.speakfriend]` en `~/.codex/config.toml`.

> **STOP & VERIFY:** confirma el nombre de la sesión y el texto antes de pulsar *Compartir*, y lee el comando completo antes de pulsar Enter en la terminal.

**2L.3 Panel con clave.** En *Ajustes*, *Inteligencia artificial*, elige el servicio, pega la clave y pulsa *Guardar y probar*. Resultado esperado: `Funciona:` con el número de modelos. La clave se paga por uso, aparte de tu suscripción.

> **STOP & VERIFY:** confirma el tope mensual en la aplicación y pon también un límite en tu cuenta del servicio antes de la primera pregunta.

**2L.4 Quitarlo.** Desmarca la casilla: la conexión se cierra al momento y `Test-Path $Link` devuelve `False`. Después quita el registro de la otra aplicación, por ejemplo con `codex mcp remove speakfriend`. Las conversaciones se borran en *Conversaciones y proyectos*.

## Fase 2M. Claude controla un escritorio

Orden: preparar una cuenta con pocos permisos, probar una tarea que solo lee, revisar lo que hizo, y solo después dejar que cambie algo. Con equipos de clientes, pregunta antes si lo permiten: las capturas de la pantalla completa van a Anthropic.

**2M.1 Conseguir la clave.** Crea una en la consola de Claude y pégala en *Ajustes*, *Inteligencia artificial*. Si tienes el plan Max o Team, reclama antes los créditos de API en claude.ai, *Settings*, *Billing*. Comprueba la clave sin gastar:

```powershell
$Key = Read-Host 'Clave de API' -MaskInput
(Invoke-RestMethod -Uri 'https://api.anthropic.com/v1/models?limit=100' -Headers @{ 'x-api-key' = $Key; 'anthropic-version' = '2023-06-01' }).data.id
Remove-Variable Key
```

| Parámetro | Significado |
|---|---|
| `-MaskInput` | No muestra la clave al escribirla ni la deja en el historial |
| `-Uri` | Lista de modelos de tu cuenta. Consultarla no tiene costo |
| `-Headers` | La clave y la versión de la API |

Resultado esperado: una lista que incluye `claude-sonnet-5-6`. Un error `401` indica que la clave no sirve.

> **STOP & VERIFY:** confirma que aparece `claude-sonnet-5-6` y que tu cuenta de Anthropic tiene un límite de gasto antes de permitir el control.

**2M.2 Permitir y elegir los topes.** Conéctate con una cuenta que solo tenga los permisos necesarios. Cierra lo que Claude no deba ver. Abre el panel de IA, *Controlar*, *Permitir en esta conexión*. Deja *Apruebo cada paso* la primera vez.

| Opción | Significado |
|---|---|
| Modelo | Haiku 5.5 es el más barato, Sonnet 5.6 el equilibrado y Opus 5.6 el más capaz |
| *Apruebo cada paso* | Nada ocurre hasta que lees las acciones y pulsas *Aprobar* |
| *Sigue solo* | Solo espera en los scripts y en lo que la app o Claude reconocen como delicado. No es una garantía |
| Pasos, Minutos, US$ | Al llegar a un tope se detiene y pregunta |

**2M.3 Primera tarea, solo de lectura.** Escribe, por ejemplo: *Abre PowerShell, muestra los usuarios de AD que no entran desde hace 90 días y tráeme la lista. No cambies nada.* Claude propone un script como este, que lees completo antes de aprobarlo:

```powershell
$Limit = (Get-Date).AddDays(-90)
Get-ADUser -Filter 'LastLogonDate -lt $Limit' -Properties LastLogonDate |
  Select-Object SamAccountName, LastLogonDate | ConvertTo-Csv | Set-Clipboard
```

Resultado esperado: el script se pega, el resultado vuelve como texto y el panel muestra un informe, los pasos y el costo.

> **STOP & VERIFY:** confirma que el script solo tiene comandos `Get-`, `Select-` y `ConvertTo-` antes de pulsar *Aprobar*, y compara el informe con lo que ves en el equipo.

**2M.4 Una tarea que cambia algo.** Pídela en dos partes: primero la prueba con `-WhatIf` y, cuando la hayas revisado, el cambio.

```powershell
Disable-ADAccount -Identity 'ana' -WhatIf
```

`-Identity` es la cuenta y `-WhatIf` muestra lo que haría sin hacerlo. Resultado esperado: una línea que empieza con `What if:` y nombra solo esa cuenta.

> **STOP & VERIFY:** confirma que la prueba nombra solo las cuentas esperadas antes de aprobar el mismo comando sin `-WhatIf`.

**2M.5 Pausar y detener.** Haz clic en el escritorio: aparece *En pausa: el equipo es tuyo*. *Continuar* le devuelve el control y mira la pantalla otra vez. *Detener* termina la tarea; lo que ya hizo no se deshace.

**2M.6 Con tu suscripción, sin clave.** Haz el paso 2L.2 y guarda otra vez la extensión, porque la de 1.6.0 no sabe controlar. En Claude Desktop pide: *usa SpeakFriend para abrir el Administrador de servidores en DC01*. La aplicación pregunta antes de empezar y vale para esa tarea. Gasta del límite de tu plan.

**2M.7 Revisar y quitar.** Cada tarea queda en *Actividad* como *Control por IA* y completa en *Conversaciones y proyectos*. Para quitar el permiso, edita la conexión, *Detalles*, y desmarca *Permitir que Claude controle este escritorio*.

## Fase 3. Respaldar y restaurar

**3.1 Respaldar.** Abre *Importar y exportar*, escribe una contraseña para el respaldo y pulsa *Guardar respaldo*. Comprueba el archivo:

```powershell
$Backup = Read-Host 'Ruta del respaldo'
Get-Item $Backup | Select-Object Name, Length, LastWriteTime
Select-String -Path $Backup -SimpleMatch '192.168.1.10' -Quiet
```

Resultado esperado: el archivo pesa más de 0 y la última línea no devuelve `True`, porque el contenido va cifrado. Cambia la IP por la de uno de tus servidores.

**3.2 Restaurar.** En *Importar y exportar* pulsa *Elegir archivo* y selecciona el respaldo. Éxito: aparece el número de conexiones importadas.

> **STOP & VERIFY:** confirma que restauraste el respaldo en otro equipo o perfil y que abre con su contraseña antes de desinstalar o borrar la bóveda original.

## Fase 4. Preparar el código

```powershell
git clone https://github.com/isramorante-balrog/SpeakFriend-Remote.git
Set-Location SpeakFriend-Remote
node --version
npm ci
```

Resultado esperado: `v24` o superior, y `added ... packages` sin `npm error`. `npm ci` instala exactamente lo que indica `package-lock.json`. En Linux hacen falta `python3`, `make` y `g++`.

```powershell
npm start
```

Compila y abre la aplicación. Para no tocar tu bóveda real, define antes una carpeta de datos aparte:

```powershell
$env:RMP_DATA_DIR = Join-Path ([IO.Path]::GetTempPath()) 'rmp-dev'
```

## Fase 5. Comprobar sin publicar

**5.1 Tipos, estilo y pruebas unitarias**

```powershell
npm run check
$LASTEXITCODE
```

Resultado esperado: `Test Files 11 passed`, `Tests 84 passed` y `0`.

**5.2 Aplicación real contra un servidor de prueba**

```powershell
npm run build
npm run test:e2e     # en Linux sin pantalla: xvfb-run -a npm run test:e2e
$LASTEXITCODE
npm run test:browser # necesita Google Chrome instalado
$LASTEXITCODE
npm run test:ai      # la IA y la extensión, sin cuentas reales
$LASTEXITCODE
```

Resultado esperado: dieciséis líneas `ok` en la primera prueba, once en la segunda y veinticinco en la tercera, ninguna con `FAIL`, y `0`.

```text
ok   ask for the host key, sign in and type (393 ms)
ok   download over SFTP (136 ms)
ok   reopen: locked, nothing readable, data intact (1712 ms)
```

> **STOP & VERIFY:** confirma que todos los `$LASTEXITCODE` son `0` antes de empaquetar.

**5.3 Empaquetar en tu equipo**

```powershell
npm run dist
$Exe = Get-Item 'release/win-unpacked/SpeakFriend Remote.exe'
npm run test:packaged -- $Exe.FullName
```

`npm run dist` usa `--publish never`, así que nunca sube nada. El argumento de `test:packaged` es el ejecutable: en Linux `release/linux-unpacked/rdp-manager-pro`; en macOS con Apple Silicon `release/mac-arm64/SpeakFriend Remote.app/Contents/MacOS/SpeakFriend Remote`.

Resultado esperado: cinco líneas `ok` y `version 1.7.0`.

**5.3B Probar la actualización automática**

El ensayo 5.4 lo hace en los tres sistemas. En Linux también puedes hacerlo en tu equipo, creando antes una versión 0.0.1:

```powershell
npx electron-builder --linux AppImage --x64 --publish never '-c.extraMetadata.version=0.0.1' '-c.directories.output=release-old'
npm run test:update -- (Get-Item release-old/*.AppImage).FullName (Get-Item release/*.AppImage).FullName
```

El primer argumento es la versión anterior y el segundo la nueva. Resultado esperado: tres líneas `ok`.

**5.4 Ensayo en los tres sistemas**

```powershell
$Repo = 'isramorante-balrog/SpeakFriend-Remote'
gh workflow run release.yml --repo $Repo --ref main
Start-Sleep -Seconds 10
$RunId = gh run list --repo $Repo --workflow release.yml --limit 1 --json databaseId --jq '.[0].databaseId'
gh run watch $RunId --repo $Repo --exit-status
```

| Parámetro | Significado |
|---|---|
| `--ref` | Rama que se construye. Desde una rama se construye y prueba, pero no se publica |
| `--workflow`, `--limit` | Localizan la ejecución que acabas de lanzar |
| `--exit-status` | Devuelve error si la ejecución falla |

Resultado esperado: `windows`, `linux` y `macos` en verde, y los dos `publish` omitidos.

## Fase 6. Publicar una versión

**6.1 Notas y número de versión**

Agrega a `CHANGELOG.md` una sección `## 1.5.1`; de ahí salen las notas de la versión. Sin ella, la publicación se detiene. Compruébalo con `node scripts/release-notes.mjs 1.5.1`, que debe mostrar ese texto.

```powershell
$Version = '1.5.1'
npm version $Version --no-git-tag-version
git add package.json package-lock.json CHANGELOG.md
git commit -m "Version $Version"
git push origin main
```

`--no-git-tag-version` cambia los archivos sin crear la etiqueta, para que publicar siga siendo un paso aparte.

> **STOP & VERIFY:** confirma que el flujo *CI* de ese commit está en verde (`gh run list --repo $Repo --limit 3`) y que `$Version` coincide con `package.json` antes de crear la etiqueta.

**6.2 Publicar**

```powershell
git tag "v$Version"
git push origin "v$Version"
```

También puedes hacerlo desde la web: *Releases*, *Draft a new release*, escribe la etiqueta y pulsa *Publish release*. En ambos casos GitHub tarda unos 10 minutos en construir, probar y adjuntar los instaladores; si falla una prueba de Windows o Linux no adjunta ninguno.

Windows y Linux se publican sin esperar a macOS. Si GitHub no tiene una máquina macOS libre, cancela esa parte. Puedes relanzarla con `gh run rerun $RunId --failed --repo $Repo`, o adjuntar los instaladores de un ensayo (5.4) que haya pasado en ese mismo commit:

```powershell
gh workflow run attach.yml --repo $Repo -f tag="v$Version" -f run=$RunId
```

`tag` es la versión ya publicada y `run` el número del ensayo. Si el commit no coincide, el flujo se detiene sin subir nada.

**6.3 Verificar**

```powershell
gh release view "v$Version" --repo $Repo --json tagName,isDraft,assets --jq '{tag:.tagName, draft:.isDraft, files:[.assets[].name]}'
```

Resultado esperado, con siete instaladores y la lista de huellas:

```json
{
  "tag": "v1.5.1",
  "draft": false,
  "files": [
    "SpeakFriend-Remote-1.5.1-linux-amd64.deb",
    "SpeakFriend-Remote-1.5.1-linux-x86_64.AppImage",
    "SpeakFriend-Remote-1.5.1-mac-arm64.dmg",
    "SpeakFriend-Remote-1.5.1-mac-x64.dmg",
    "SpeakFriend-Remote-1.5.1-win-arm64.exe",
    "SpeakFriend-Remote-1.5.1-win-x64.exe",
    "SpeakFriend-Remote-1.5.1-win-x64.zip",
    "SHA256SUMS.txt"
  ]
}
```

## Fase 7. Retirar una versión

Primero ocúltala, que se puede deshacer:

```powershell
gh release edit "v$Version" --repo $Repo --draft=true
```

`--draft=true` la quita de la vista pública sin borrar nada; `--draft=false` la devuelve.

> **STOP & VERIFY:** confirma con `gh release view "v$Version" --repo $Repo` que es la versión correcta y que tienes copia de sus archivos antes de borrarla. Este paso no se puede deshacer.

```powershell
gh release delete "v$Version" --repo $Repo --cleanup-tag
```

`--cleanup-tag` borra también la etiqueta. El comando pide confirmación; no agregues `--yes`.

## Mapa de módulos

| Módulo | Función | Cómo comprobarlo |
|---|---|---|
| `src/main/vault.ts` | Cifrado, bloqueo y fusión de bóvedas | `npx vitest run test/unit/vault.test.ts` |
| `src/main/importers.ts` | Importar y exportar | `npx vitest run test/unit/importers.test.ts` |
| `src/shared/types.ts`, `resolve.ts` | Conexión rápida, herencia de accesos | `npx vitest run test/unit/core.test.ts` |
| `src/main/ssh.ts`, `terminals.ts`, `telnet.ts` | Terminales | `npm run test:e2e`, pasos *sign in* y *local terminal* |
| `src/main/files.ts` | SFTP, FTP y FTPS | `npm run test:e2e`, paso *download over SFTP* |
| `src/main/tunnels.ts` | Túneles | `npm run test:e2e`, paso *local tunnel* |
| `src/main/gateway.ts`, `rdcleanpath.ts` | Puente de RDP y VNC | `npm run test:e2e`, paso *RDP engine*; la sesión completa se prueba con un servidor RDP |
| `src/main/drives.ts`, `pickup.ts` | Carpetas compartidas y archivos copiados | `npx vitest run test/unit/drives.test.ts` |
| `src/main/rdgateway.ts`, `ntlm.ts` | RD Gateway e inicio de sesión NTLM | `npx vitest run test/unit/protocols.test.ts`; la sesión completa necesita un RD Gateway |
| `src/main/smb.ts`, `s3.ts`, `serial.ts` | Carpetas de Windows, S3 y consola serie | `npx vitest run test/unit/protocols.test.ts`; fase 2K con un servidor real |
| `src/main/secrets.ts`, `shellrun.ts`, `sessions.ts` | Gestores de contraseñas, comandos y permiso para ejecutarlos | `npm run test:e2e`, pasos *a command before connecting* y *a command that came with the vault* |
| `src/main/teams.ts` | Listas compartidas, firmas y permisos | `npx vitest run test/unit/teams.test.ts` |
| `src/main/bulk.ts`, `recorder.ts` | Comando en grupo y grabaciones | `npm run test:e2e`, pasos *one command on several servers* y *a recording that plays back* |
| `src/main/print.ts`, `src/renderer/views/mic.ts`, `monitors.ts` | Impresora, micrófono y monitores | Fase 2F con un Windows remoto |
| `src/renderer/views/keep.tsx` | Mantener activa | `npm run test:e2e`, paso *Azure*; `query user` en un Windows remoto |
| `src/main/ai.ts`, `assistant.ts`, `mask.ts` | Servicios de IA, conversaciones, permisos y claves tapadas | `npx vitest run test/unit/ai.test.ts`; `npm run test:ai` |
| `src/main/pilot.ts`, `src/renderer/views/drive.ts`, `DrivePanel.tsx` | Tareas de Claude en un escritorio, permisos, topes, ratón y teclado | `npx vitest run test/unit/pilot.test.ts`; `node test/e2e/drive.mjs` |
| `src/main/link.ts`, `src/link`, `scripts/mcpb.mjs` | Conexión con Claude Desktop, ChatGPT y otras | `npx vitest run test/unit/link.test.ts`; `npm run test:ai` |
| `engine/` | Motor de RDP compilado | `bash engine/build.sh` lo vuelve a crear; después, `npm run test:e2e` |
| `src/main/web.ts`, `src/browser` | Acceso desde el navegador | `npm run test:browser` |
| `src/main/updates.ts` | Buscar e instalar versiones nuevas | `npm run test:update` |
| `electron-builder.yml` | Instaladores | `npm run test:packaged` |
