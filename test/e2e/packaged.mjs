// Checks an installed or unpacked build: node test/e2e/packaged.mjs <path to the executable>
// The released app refuses the Node inspector, so it is driven through Chromium's own port instead.
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { call, createVault, step } from './driver.mjs';

const exe = process.argv[2];
const port = await new Promise(r => { const s = createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
const env = { ...process.env, RMP_DATA_DIR: mkdtempSync(path.join(os.tmpdir(), 'rmp-pack-')) };
delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(exe, [`--remote-debugging-port=${port}`, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], { env, stdio: 'inherit' });
child.on('error', e => { console.log('FAIL start:', e.message); process.exit(1); });
let browser;
for (let i = 0; i < 60 && !browser; i++) { try { browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`); } catch { await new Promise(r => setTimeout(r, 500)); } }
if (!browser) { console.log('FAIL the app did not start'); child.kill(); process.exit(1); }
const ctx = browser.contexts()[0];
const page = ctx.pages()[0] ?? await ctx.waitForEvent('page');
page.setDefaultTimeout(20000);
const errors = [];
page.on('pageerror', e => errors.push(String(e)));
await page.waitForSelector('.gate form');
await step('create the vault', () => createVault(page));
await call(page, 'doc:settings', { lang: 'en' });
await step('local terminal (native module)', async () => {
  await page.locator('[aria-label="Local terminal"]').first().click();
  await page.waitForSelector('.tab .dot.open'); await page.waitForTimeout(2000);
  await page.keyboard.type('echo loc-ok'); await page.keyboard.press('Enter');
  await page.locator('.slot:not([hidden]) .xterm-rows', { hasText: /loc-ok[\s\S]*loc-ok/ }).waitFor();
});
const base = { kind: 'connection', parentId: null, order: 0, updatedAt: 0, host: '127.0.0.1', credMode: 'own', username: 'u', domain: '', password: 'p', tags: [], notes: '', favorite: false, options: {} };
await step('RDP engine loads (WebAssembly)', async () => {
  await call(page, 'doc:saveItems', [{ ...base, id: 'r', name: 'Desk', protocol: 'rdp', port: 9 }]);
  await page.locator('.node', { hasText: 'Desk' }).dblclick();
  await page.locator('.slot:not([hidden]) .cover .why', { hasText: 'ECONNREFUSED' }).waitFor();
});
await step('serial port driver (native module)', async () => {
  await call(page, 'serial:list');
  // Only the driver itself can tell that this port does not exist.
  await call(page, 'doc:saveItems', [{ ...base, id: 'c', name: 'Consola', protocol: 'serial', host: process.platform === 'win32' ? 'COM250' : '/dev/ttyNONE', port: 0 }]);
  await page.locator('.node', { hasText: 'Consola' }).dblclick();
  await page.locator('.slot:not([hidden])', { hasText: /The port \S+ does not exist/ }).waitFor();
});
await step('the extension for other AI apps', async () => {
  await call(page, 'ai:save', { terminal: true });
  const { program } = await call(page, 'ai:link', true);
  const say = [{ id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'test', version: '1' } } }, { method: 'notifications/initialized' }, { id: 2, method: 'tools/call', params: { name: 'list_sessions', arguments: {} } }];
  const p = spawn(process.execPath, [program], { env, stdio: ['pipe', 'pipe', 'inherit'] }); let out = '';
  p.stdout.on('data', d => { out += d; }); p.stdin.write(say.map(x => `${JSON.stringify({ jsonrpc: '2.0', ...x })}\n`).join(''));
  for (let i = 0; i < 50 && !out.includes('"id":2'); i++) await new Promise(r => setTimeout(r, 200));
  p.kill(); if (!/\\"name\\":\\"Terminal\\"/.test(out)) throw new Error(out);
});
if (errors.length) { console.log('page errors:', errors); process.exitCode = 1; }
console.log(`version ${await call(page, 'app:version')}`);
child.kill();
process.exit();
