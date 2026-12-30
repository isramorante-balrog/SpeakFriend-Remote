# Seguridad / Security

## Reportar un problema / Report a problem
Usa **Security, Report a vulnerability** en GitHub. No abras un issue público con detalles que permitan explotarlo.
Please use GitHub private vulnerability reporting instead of a public issue.

## Diseño / Design
- The vault is one file encrypted with AES-256-GCM. Its random key is wrapped with scrypt (N=131072) from your master password, or with the system keychain if you choose that mode.
- **A lost master password cannot be recovered.** Keep an encrypted backup.
- Stored passwords stay in the main process. The interface only gets one when you press the eye button.
- RDP and VNC passwords are the exception while connecting: those engines run in the sandboxed interface and receive the password for that session.
- SSH host keys and TLS certificates are checked before credentials are sent. A changed key or certificate always stops and asks.
- Remote desktops go through a gateway that listens on loopback only and takes single-use tickets.
- A shared folder lets the remote computer read it and, unless it is read only, change and delete what is inside. The server never gets out of that folder: links that point outside are refused. Share only with servers you trust.
- Files copied on a remote computer are saved under cleaned names, inside the folder you choose or a temporary one that is removed later.
- Azure tabs load only the Microsoft site you opened, in a space separate from the app and from other accounts. The page has no access to the vault. The microphone and camera are asked for each time.
- Keep alive moves the pointer one pixel or sends a character that deletes itself. It does not change policies on the server. Follow the rules of your company.
- Browser access is off until you use it. It listens on 127.0.0.1 only, refuses other host names and origins, and does nothing for a browser that was not let in from the app. The button uses a single-use code that lasts one minute; any other browser needs your approval in the app, with a matching number. Each browser keeps its own key, stored only as a hash on the app side, and can be removed at any time.
- An approved browser can use every connection while the vault is open. On a computer shared under one user account, do not approve one.
- The update check asks the GitHub API for the latest release, with no data about you beyond the request itself. An update is downloaded only when you press the button, from this repository over HTTPS, and is installed only if its SHA-256 matches the release list. Builds are not signed, so the trust is in this GitHub repository.
- Commands (before and after a session, password commands, local programs) run with your own permissions. The list of accepted commands stays on this computer, outside the vault, so a command that arrives in a backup, an import, a synced vault or a shared list shows its full text and waits for you. Changing one character asks again. The password is never passed to them.
- Password managers are read when you connect. The password is not written to the vault or to the log. The master password of a KeePass file is asked for and kept in memory only while the vault is open.
- A shared list is one encrypted file. The owner signs who belongs to it and what each person may do, and every change is signed by its author: the app ignores changes by someone who may only use the list, by a removed person or by nobody. An older list of members never replaces a newer one. Removing someone changes the key for what is written afterwards.
- Whoever can edit a shared list chooses the addresses in it. So before a personal password, or one read from your password manager, goes to a server of a shared list, the app shows the server and waits for your yes. If the address changes, it asks again. Folders, microphone, printer, SSH agent and recording are never decided by the list: each person sets their own.
- **What a shared list cannot do:** someone who may only use it still has the passwords inside their computer in order to connect, and a removed person may keep a copy of what they already had. Change those passwords. Whoever can write to the folder can delete the file or put an older copy of it back; connections stay in the vault of each member.
- Recordings are plain files in your documents folder, not encrypted, and show everything that was on screen. Protect that folder and set how long they are kept in *Settings*.
- Activity records who connected, where and when. It is inside the vault, and it can be cleared by whoever uses that vault, so it is not proof for an audit.
- The microphone reaches a remote computer only if you turn it on for that connection, and only while a program there uses it. A printed document is opened only if it really is a PDF or PostScript file.
- The certificate of an RD Gateway, S3 or FTPS server that no authority backs is shown before the password is sent. S3 without encryption and SMB should stay inside a trusted network or VPN; SMB signs its messages and encrypts when the server asks for it.
- The AI is off until you allow it in a connection, and a ban on a folder wins over anything inside it. Text leaves only when you press send, copy or share, and only what the app shows you. Vault passwords and recognised secrets are replaced by `[oculto]`; no filter recognises them all, and pictures are not filtered, so check before sending. What you send is then under the terms of the service you chose.
- What a remote computer prints could try to give orders to the AI. So in terminals the AI has no way to run anything: commands are shown, typed without Enter and stripped of invisible characters. Answers show no links or pictures. Read a command before you run it.
- Desktops are different since 1.7.0: with a permission of its own in each connection, off at first and never shared in lists, Claude can use the mouse and keyboard of an RDP or VNC session. It only starts with a task that you write, or that you approve when another app asks. A ban on a folder wins, and is checked again before each action.
- While it works, touching the desktop pauses it at once and *Stop* ends it. Each task has limits of steps, minutes and dollars. Locking the vault, closing the tab or losing the session ends it too. What it did is in *Activity* and in the conversations.
- In both modes, text for the remote clipboard waits until you approve the whole of it. When it goes on alone, commands and keys that the app recognises as dangerous wait for you too, and Claude is told to ask before it deletes, installs, sends or restarts and never to type secrets. **None of this is a guarantee**: a list of patterns can be avoided, and a model can be wrong or be tricked by what is on the screen. The real limit is what the remote account can do, so use one with few permissions.
- Pictures of the whole remote screen go to Anthropic, or to the service of the app that drives, and secrets in them cannot be hidden. Text read from the clipboard is masked like the rest.
- API keys and conversations are kept in the encrypted vault. The interface never receives the keys. They are sent only to the service they belong to, over HTTPS, without following redirects. The monthly cap is worked out by the app: set a limit in the account of the service too.
- Other apps on this computer (Claude Desktop, ChatGPT and the like) can ask only if you turn it on. They use a local socket or named pipe with a random key that changes each time the vault opens, in a file only your user can read. They see the names of the open sessions you allow, and each reading or command waits for your yes. The name shown for the app that asks is the one it gives, so it is not proof of who it is. It closes when the vault locks.
- FTP, Telnet and plain VNC are not encrypted by design. Use them inside an SSH tunnel or a trusted network.

Not covered: malware running as your own user while the vault is unlocked.
