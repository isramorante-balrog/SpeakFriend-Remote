# SpeakFriend Remote

All your remote connections in one window. Free, open source, no session limits. [Español](README.md)

![Four sessions at once: SSH, RDP, SFTP and VNC](docs/img/sesiones.png)

- **Protocols:** RDP, Azure Virtual Desktop and Windows 365, VNC, SSH, Telnet, serial console, SFTP, FTP, FTPS, S3, Windows shares (SMB), local terminal and web consoles
- **Sessions:** unlimited tabs, split view of 1, 2 or 4, extra windows
- **Browser:** the same interface in your browser at a fixed local address, with a button to move either way
- **RDP:** NLA, resolution that follows the window, copy and paste of text, images, files and folders both ways, shared folders as drives, sound, microphone, printer, several monitors, RD Gateway, one click to open in the native client
- **Keep alive:** a button on the tab stops the session from locking or closing when idle
- **SSH:** password, key or agent, chained jump hosts, live CPU, RAM and disk, session logs, type into several terminals at once
- **Tunnels:** local, remote and SOCKS5, unlimited, with automatic start
- **Files:** two panes, whole folders, queue, built-in editor, permissions
- **Organization:** folders with inherited credentials, tags, favorites, history, `Ctrl+Shift+K` search, snippets with `{{variables}}`
- **Passwords:** kept in the vault, or read when you connect from 1Password, Bitwarden, KeePassXC, pass or a command of yours
- **Automation:** commands before connecting and when the session ends, one command on many servers at once, bulk changes
- **Claude in control:** give it a task and it uses the mouse and keyboard of an RDP or VNC desktop, with your permission, a pause and limits. Off until you allow it in each connection
- **AI:** ask about what you see: copy for your chat, your Claude, ChatGPT or GitHub Copilot app, or a panel with your key. Off until you allow it in each connection
- **Records:** recording of terminals and desktops with a player, and activity with durations that exports to CSV
- **Teams:** encrypted shared lists in a common folder, with permission to edit or only use
- **Imports:** mRemoteNG, RDCMan, `.rdp`, PuTTY, MobaXterm, OpenSSH config and CSV
- **Vault:** AES-256-GCM with a master password or the system keychain, auto-lock, encrypted backups

No account, telemetry, ads or paid tier. The only thing the app looks up by itself is whether GitHub has a new version, and you can turn that off. The interface is available in English and Spanish.

## From the browser

![The same interface inside a browser](docs/img/navegador.png)

Press **Go to the browser** in the top bar and confirm. Open sessions connect again there. Bookmark `http://127.0.0.1:7345/` to go straight in next time. Tick *Start with the computer, in the background* if the address should always answer; otherwise the app has to be open.

While access is on, closing the window leaves the app in the system tray. It only answers to this computer and to browsers you approve. `Ctrl+W`, `Ctrl+T` and `Ctrl+N` belong to the browser; in Chrome and Edge, full screen sends them to the session.

## Azure Virtual Desktop

Press **+** and choose **Azure**. Sign in on the Microsoft page; the password and two-step verification never go through the app. With several accounts, create one connection for each. To always open the same desktop, enter it, copy the address from the bar and paste it in *Direct link to a desktop*.

## Shared lists

Open **Shared lists**, create one and save the file in a folder everyone can open and write to: OneDrive, Dropbox, Google Drive or a network folder. Invite each person and send them their code through a different channel than the folder. They choose *Join one*, the file and their code.

Whoever can only use the list does not see the passwords in the app, but their computer needs them to connect, so a skilled person could get them out. When you remove someone, also change the passwords they had. More in [SECURITY.md](SECURITY.md).

## Ask the AI

Press the sparkles icon in a session and allow the AI in that connection. With computers of clients, make sure they accept it first; to forbid it in a folder, edit the folder.

- **Copy** what the session shows and your question, and paste them in Claude, ChatGPT, Gemini or Copilot. No extra cost.
- **From Claude Desktop, ChatGPT, GitHub Copilot or Gemini CLI**, turned on in *Settings*, *Artificial intelligence*. They ask, and you approve each request in SpeakFriend Remote.
- **In the panel**, with an API key of Claude, OpenAI or Gemini, paid by use with an estimate and a monthly cap, or with a local model (Ollama, LM Studio).

In terminals the AI never runs anything: it suggests, and you press Enter. The app hides the secrets it recognises, but no filter recognises them all, so check the text before you send it.

## Let Claude control a desktop

In an RDP or VNC session open the AI panel, choose *Control* and allow it in that connection. Write the task, choose whether you approve each step or it goes on alone, and press *Start*. Touching the desktop pauses it. By our own estimate with the prices of December 2026, 20 steps cost about US$0.01 with Haiku 5.5, US$0.23 with Sonnet 5.6 and US$0.46 with Opus 5.6. The Max and Team plans of Claude [include API credits every month](https://platform.claude.com/docs/en/about-claude/api-credits-for-subscribers), and without a key the Claude Desktop extension does the same with your subscription.

> [!WARNING]
> Claude can make mistakes, and a text on the screen can try to trick it. Pictures of the whole screen go to Anthropic without hiding secrets. Use an account with just the permissions it needs, try it first on a computer that is not critical, and do not leave it unwatched. More in [SECURITY.md](SECURITY.md).

See [CHANGELOG.md](CHANGELOG.md) for what changed in each version.

## Install

Get the file for your system from [Releases](https://github.com/isramorante-balrog/SpeakFriend-Remote/releases/latest). Builds are **not signed** with a commercial certificate, so Windows SmartScreen and macOS Gatekeeper will warn the first time. Compare the file with `SHA256SUMS.txt` before you allow it. On Ubuntu and Debian prefer the `.deb`.

## Known limits

- Azure Virtual Desktop uses the Microsoft web client, so the clipboard there is text only and files are uploaded and downloaded. It still needs a test with a real company account; if something fails, open an issue.
- FTP and FTPS cannot go through an SSH jump host.
- RDP was tested with xrdp and FreeRDP, and RD Gateway with [rdpgw](https://github.com/bolkedebruin/rdpgw). A test against Windows Server and its RD Gateway is still missing. The printer needs one too, because those test servers do not print.
- RD Gateway does not support smart cards or two-step verification that opens a web page.
- 1Password and Bitwarden are read with their `op` and `bw` tools, installed separately. They still need a test with real accounts.
- Desktop recordings have no sound. Azure tabs and web consoles cannot be recorded yet.
- Activity is kept in the vault of each person; there is no central audit for teams.
- The AI was tested with simulated services, and with the official Codex, GitHub Copilot, Gemini and Claude Code programs only up to registering the extension. It still needs a test with real accounts.
- Desktop control was tested with xrdp and VNC servers and a simulated Claude. A test with the real Claude and with Windows is still missing. With xrdp 0.9 typed accents do not arrive, but pasted ones do.
- The Copilot app from Microsoft cannot connect to programs on your computer, so use *Copy* with it.
- Using every monitor works in the app, not in the browser.

From 1.2.0 the app updates itself when you approve it: *Update* appears in the top bar. The `.zip` copy only tells you, and Ubuntu and Debian ask for the administrator password. On macOS the system may ask again for permission to use the keychain after an update.

## Develop

`npm ci`, then `npm start`. `npm run check` runs types, lint and unit tests; `npm run test:e2e` drives the real app; `npm run dist` builds installers.

[MIT](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md) · [Security](SECURITY.md)

It was called RDP Manager Pro until version 1.2.
