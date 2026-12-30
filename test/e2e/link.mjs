// The extension for Claude Desktop, started the way Claude Desktop does, against the real app.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { call, createVault, launch, step } from './driver.mjs';
import { ssh, typed, web } from './server.mjs';
import { redVnc } from '../vnc.mjs';

const vnc = await redVnc();

const { app, page, errors, profile } = await launch();
page.setDefaultTimeout(15000);
const shot = async n => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${n}.png` }); };
await createVault(page);
await call(page, 'doc:settings', { lang: 'en', confirmClose: false, hostKeyPolicy: 'accept-new' });
const base = { kind: 'connection', order: 1, updatedAt: 1, protocol: 'ssh', host: '127.0.0.1', port: ssh.address().port, credMode: 'own', username: 'demo', domain: '', password: 'Secreta-1', tags: [], notes: '', favorite: false, parentId: null };
await call(page, 'doc:saveItems', [{ ...base, id: 'web', name: 'Web server', options: { ai: true } }, { ...base, id: 'db', name: 'Database', options: {} }]);

const server = path.join(import.meta.dirname, '../../dist/link/index.cjs');
const mcp = spawn(process.execPath, [server], { env: { ...process.env, RMP_DATA_DIR: profile }, stdio: ['pipe', 'pipe', 'inherit'] });
mcp.on('exit', c => { if (c) { console.log('FAIL the extension ended:', c); process.exit(1); } });
const wait = new Map(); let n = 0;
readline.createInterface({ input: mcp.stdout }).on('line', l => { const m = JSON.parse(l); wait.get(m.id)?.(m); });
const rpc = (method, params) => new Promise(ok => { const id = ++n; wait.set(id, ok); mcp.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`); });
const tool = async (name, args = {}) => { const r = await rpc('tools/call', { name, arguments: args }); if (r.error) throw new Error(JSON.stringify(r.error)); return r.result; };
const dialog = page.locator('.dialog'), screen = () => page.locator('.slot:not([hidden]) .xterm-rows').first().innerText();
let id;

await step('the extension starts and says it is off', async () => {
  const r = await rpc('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'claude-ai', version: '1' } });
  if (r.result?.serverInfo?.name !== 'speakfriend-remote') throw new Error(JSON.stringify(r));
  mcp.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
  const l = await rpc('tools/list', {}); if (l.result.tools.length !== 6) throw new Error(JSON.stringify(l));
  const t = await tool('list_sessions'); if (!t.isError || !/turn on/.test(t.content[0].text)) throw new Error(JSON.stringify(t));
});
await step('turned on in Settings, it lists only what is allowed', async () => {
  for (const x of ['Web server', 'Database']) { await page.locator('.node', { hasText: x }).dblclick(); await page.waitForTimeout(700); }
  await page.locator('[aria-label="Settings"]:visible').first().click(); await dialog.getByText('Artificial intelligence').click();
  await dialog.getByText('Let other apps on this computer ask').click(); await dialog.getByText('Save extension for Claude Desktop').waitFor(); await page.locator('.link').scrollIntoViewIfNeeded(); await shot('link-1-settings');
  const cmd = await dialog.locator('.link input[readonly]').first().inputValue(); if (!existsSync(/"(.+)"/.exec(cmd)[1])) throw new Error(cmd);
  await page.keyboard.press('Escape');
  const r = JSON.parse((await tool('list_sessions')).content[0].text); if (r.sessions.length !== 1 || r.sessions[0].name !== 'Web server' || r.notShared !== 1) throw new Error(JSON.stringify(r));
  id = r.sessions[0].id;
});
await step('reading waits for the person, who sees and edits it', async () => {
  await page.locator('.tab', { hasText: 'Web server' }).click(); await page.locator('.slot:not([hidden]) .term-host').click(); await page.keyboard.type('export API_TOKEN=abc123secret client-name'); await page.waitForTimeout(300);
  await page.locator('.tab', { hasText: 'Database' }).click();
  const p = tool('read_session', { session: id }); await dialog.getByText('Share this session with the AI?').waitFor();
  const box = dialog.locator('textarea'); await box.waitFor(); await shot('link-2-read');
  const t = await box.inputValue(); if (!t.includes('API_TOKEN=[oculto]')) throw new Error(t);
  if (await page.evaluate(() => document.activeElement.textContent) !== 'Do not share') throw new Error('Enter would share it');
  await box.fill(t.replace('client-name', '***')); await dialog.locator('.primary').click();
  const got = (await p).content[0].text; if (!got.includes('***') || /abc123secret|client-name/.test(got)) throw new Error(got);
});
await step('no means no', async () => {
  const p = tool('read_session', { session: id }); await dialog.locator('textarea').waitFor(); await page.keyboard.press('Escape');
  const r = await p; if (!r.isError || !/said no/.test(r.content[0].text)) throw new Error(JSON.stringify(r));
});
await step('a command is typed and not run', async () => {
  await page.locator('.slot:not([hidden]) .term-host').click(); await page.keyboard.press('Control+C'); await page.waitForTimeout(200);
  typed.length = 0; const p = tool('suggest_command', { session: id, command: 'uptime\u202e\n' });
  await dialog.getByText('Type this command?').waitFor(); await shot('link-3-suggest'); await dialog.locator('.primary').click();
  const r = await p; if (r.isError) throw new Error(JSON.stringify(r)); await page.waitForTimeout(400);
  const t = await screen(); if (!/uptime/.test(t.replace(/\s/g, ''))) throw new Error(t); if (/[\r\n]/.test(typed.join('')) || !typed.length) throw new Error(`it was run: ${JSON.stringify(typed)}`);
});
await step('desktops and web pages go as pictures, which can be covered', async () => {
  await call(page, 'doc:saveItems', [{ ...base, id: 'vnc', name: 'Red desktop', protocol: 'vnc', port: vnc.port, username: '', options: { ai: true, aiDrive: true } }, { ...base, id: 'page', name: 'Router page', protocol: 'web', port: web.address().port, credMode: 'ask', options: { ai: true, url: `http://127.0.0.1:${web.address().port}/` } }]);
  const color = r => page.evaluate(async src => { const m = new Image(); m.src = src; await m.decode(); const c = document.createElement('canvas'); c.width = m.width; c.height = m.height; const g = c.getContext('2d'); g.drawImage(m, 0, 0); return [m.width, m.height, ...g.getImageData(5, 5, 1, 1).data, ...g.getImageData(m.width - 5, m.height - 5, 1, 1).data]; }, `data:${r.content[1].mimeType};base64,${r.content[1].data}`);
  for (const x of ['Red desktop', 'Router page']) { await page.locator('.node', { hasText: x }).dblclick(); await page.waitForTimeout(1500); }
  const l = JSON.parse((await tool('list_sessions')).content[0].text).sessions, of = x => l.find(s => s.name === x).id;
  // The desktop is hidden behind the page.
  let p = tool('read_session', { session: of('Red desktop') }); await dialog.locator('.share img').waitFor(); await dialog.locator('.share').click();
  const c = page.locator('.cloak canvas'); await c.waitFor(); await page.waitForTimeout(200); const b = await c.boundingBox(); await page.mouse.move(b.x + 1, b.y + 1); await page.mouse.down(); await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.up();
  await page.getByText('Use this one').click(); await c.waitFor({ state: 'detached' }); await page.waitForTimeout(200); await shot('link-4-picture'); await dialog.locator('.primary').click();
  let k = await color(await p); if (k[0] !== 64 || k[1] !== 48 || k[2] > 20 || k[6] < 235 || k[7] > 20) throw new Error(`desktop ${k}`);
  p = tool('read_session', { session: of('Router page') }); await dialog.locator('.share img').waitFor(); await shot('link-5-page'); await dialog.locator('.primary').click();
  k = await color(await p); if (k[0] < 300 || k[6] < 250) throw new Error(`page ${k}`);
});
await step('a desktop is controlled for one task, with a yes', async () => {
  const of = JSON.parse((await tool('list_sessions')).content[0].text).sessions.find(s => s.control).id;
  let p = tool('start_control', { session: of, task: 'Open the menu' }); await dialog.getByText('Open the menu').waitFor(); await page.keyboard.press('Enter');
  if (!(await p).isError) throw new Error('Enter allowed it');
  p = tool('start_control', { session: of, task: 'Open the menu' }); await dialog.getByText('Open the menu').waitFor(); await dialog.getByLabel('Permission').selectOption('alone'); await shot('link-6-control'); await dialog.locator('.danger').click();
  let r = await p; if (r.isError || r.content[1].type !== 'image') throw new Error(JSON.stringify(r).slice(0, 300));
  vnc.got.pointer.length = vnc.got.keys.length = 0;
  p = tool('control', { session: of, actions: [{ action: 'left_click', coordinate: [30, 20] }, { action: 'type', text: 'rm -r x' }] });
  await page.getByRole('alertdialog').waitFor(); await shot('link-7-risky'); await page.getByRole('button', { name: 'No', exact: true }).click();
  r = await p; if (!/1\. left_click: OK\n2\. type: Not executed/.test(r.content[0].text) || r.content[1]?.type !== 'image') throw new Error(JSON.stringify(r).slice(0, 300));
  if (!vnc.got.pointer.some(x => x.join() === '1,30,20') || vnc.got.keys.length) throw new Error(JSON.stringify(vnc.got));
  await page.locator('.driving').getByText('Stop').click(); r = await tool('control', { session: of, actions: [{ action: 'key', text: 'a' }] }); if (!r.isError) throw new Error('it went on after Stop');
});
await step('a question that the other app cancels leaves the screen', async () => {
  void tool('read_session', { session: id }); await dialog.locator('textarea').waitFor();
  mcp.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: n } })}\n`); await dialog.waitFor({ state: 'detached' });
});
await step('locking closes it', async () => {
  if ((await call(page, 'log:list')).filter(h => h.action === 'ai').length !== 4 || !(await call(page, 'log:list')).some(h => h.action === 'control')) throw new Error('not in the activity');
  await call(page, 'vault:lock'); const r = await tool('list_sessions'); if (!r.isError) throw new Error(JSON.stringify(r));
});
if (errors.length) { console.log('FAIL errors in the page:', errors.slice(0, 5)); process.exitCode = 1; }
mcp.kill(); await app.close(); process.exit();
