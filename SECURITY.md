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
- FTP, Telnet and plain VNC are not encrypted by design. Use them inside an SSH tunnel or a trusted network.

Not covered: malware running as your own user while the vault is unlocked.
