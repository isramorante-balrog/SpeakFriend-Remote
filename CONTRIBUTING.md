# Contribuir / Contributing

1. `npm ci` and `npm start` (Node 24 or later).
2. Add or adjust a test for what you change. `test/unit` covers logic, `test/e2e` drives the real app.
3. Run `npm run check`, `npm run test:e2e` and `npm run test:browser` before opening a pull request.
4. Every visible text goes through `L('español', 'English')`.
5. Describe the change in `CHANGELOG.md`. The release notes come from there.
6. After changing a shipped dependency, run `npm run notices`.

`engine/ironrdp` is the RDP engine already compiled, so you do not need Rust. To move to a newer IronRDP, change `REV` in `engine/build.sh`, run it, and commit `engine/`. `engine/ironrdp.patch` holds our changes.

| Folder | Contents |
|---|---|
| `src/main` | Vault, connections, tunnels, transfers. The only code with access to the system |
| `engine` | IronRDP for WebAssembly: build script, our patch and the result |
| `src/preload` | The narrow bridge between both sides |
| `src/renderer` | Interface |
| `src/browser` | What replaces the preload bridge inside a normal browser |
| `src/shared` | Types and the list of calls allowed across the bridge |
