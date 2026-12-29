import { build } from 'esbuild';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { build as vite } from 'vite';
import { bundle } from './mcpb.mjs';

rmSync('dist', { recursive: true, force: true });
const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const common = { bundle: true, platform: 'node', target: 'node24', sourcemap: false, legalComments: 'none', logLevel: 'warning' };
await Promise.all([
  // Native modules stay outside the bundle.
  build({ ...common, entryPoints: ['src/main/main.ts'], outfile: 'dist/main/main.js', format: 'esm', external: ['electron', 'node-pty', 'serialport', 'ssh2'], banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" } }),
  // Runs in the Node of Claude Desktop or of the person, not in ours.
  build({ ...common, target: 'node20', minify: true, entryPoints: ['src/link/server.ts'], outfile: 'dist/link/index.cjs', format: 'cjs', define: { VERSION: JSON.stringify(version) } }).then(() => { mkdirSync('dist/link', { recursive: true }); writeFileSync('dist/link/speakfriend-remote.mcpb', bundle(version)); }),
  build({ ...common, entryPoints: ['src/preload/preload.ts'], outfile: 'dist/preload/preload.cjs', format: 'cjs', external: ['electron'] }),
  vite({ logLevel: 'warn' }).then(() => build({ bundle: true, platform: 'browser', target: ['chrome120', 'firefox128', 'safari17.4'], format: 'iife', logLevel: 'warning', entryPoints: ['src/browser/browser.ts'], outfile: 'dist/renderer/browser.js' })),
]);
