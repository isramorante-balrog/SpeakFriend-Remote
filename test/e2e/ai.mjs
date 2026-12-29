// The AI panel in the real app, against stand-ins for the services.
import { aiServer } from '../ai-server.mjs';
import { call, createVault, launch, step } from './driver.mjs';
import { ssh, typed } from './server.mjs';

const ai = await aiServer();
process.env.RMP_AI_HOME = ai.url;
const { app, page, errors } = await launch();
page.setDefaultTimeout(15000);
const shot = async n => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${n}.png` }); };
const X = a => page.locator(`[aria-label="${a}"]:visible`).first(), panel = page.locator('.ai'), clip = () => app.evaluate(({ clipboard }) => clipboard.readText());
const screen = () => page.locator('.slot:not([hidden]) .xterm-rows').first().innerText();
await createVault(page);
await call(page, 'doc:settings', { lang: 'en', confirmClose: false, hostKeyPolicy: 'accept-new' });
const base = { kind: 'connection', order: 1, updatedAt: 1, protocol: 'ssh', host: '127.0.0.1', port: ssh.address().port, credMode: 'own', username: 'demo', domain: '', password: 'Secreta-1', tags: [], notes: '', favorite: false, options: {}, parentId: 'f' };
await call(page, 'doc:saveItems', [{ ...base, id: 'f', kind: 'folder', name: 'Client A', parentId: null, password: undefined }, { ...base, id: 'web', name: 'Web server' }, { ...base, id: 'db', name: 'Database', order: 2 }]);
await step('nothing is offered before the person allows it', async () => {
  await page.locator('.node', { hasText: 'Web server' }).dblclick();
  await page.waitForSelector('.tab .dot.open'); await page.waitForTimeout(500);
  await page.locator('.term-host').click(); await page.keyboard.type('export API_TOKEN=abc123secret Secreta-1'); await page.waitForTimeout(300);
  await X('Ask the AI').click();
  await panel.getByText('Allow the AI in "Web server"?').waitFor(); await shot('1-allow');
  await panel.getByText('Allow in this connection').click();
  await panel.locator('.ask').waitFor();
});
await step('copy for my chat, with the secrets hidden', async () => {
  await X('Ask the AI').click();
  await panel.locator('.att textarea').waitFor();
  const t = await panel.locator('.att textarea').inputValue();
  if (/abc123secret|Secreta-1/.test(t) || !/API_TOKEN=\[oculto\]/.test(t)) throw new Error(t);
  await panel.getByLabel('Question').fill('What is this?'); await shot('2-copy');
  await panel.locator('.ask .primary').click();
  await page.locator('.toasts', { hasText: 'Copied' }).waitFor();
  const c = await clip(); if (!c.includes('What is this?') || !c.includes('API_TOKEN=[oculto]') || /abc123/.test(c)) throw new Error(c);
  if (ai.seen.length) throw new Error('something was sent');
});
await step('set up a key and test it', async () => {
  await X('AI settings').click();
  await page.locator('.dialog .secret input').fill('sk-ant-test-key-0123456789');
  await page.getByText('Save and test').click(); await page.locator('.toasts', { hasText: 'It works' }).waitFor(); await shot('3-settings');
  await page.keyboard.press('Escape');
  if (JSON.stringify(await call(page, 'doc:get')).includes('sk-ant')) throw new Error('the interface has the key');
});
const ask = async (q, n) => { await panel.getByLabel('Question').fill(q); await panel.locator('.hint', { hasText: 'Goes to' }).waitFor(); await panel.locator('.ask .primary:enabled').click(); await panel.locator('.msg:not(.user) .cmd').nth(n).waitFor(); await page.waitForFunction(() => !document.querySelector('.ai .wait')); };
await step('ask, see what it costs, and write the command without running it', async () => {
  await panel.getByLabel('Where it goes').selectOption('claude');
  ai.seen.length = 0; await ask('Why is it slow?', 0); await shot('4-answer');
  const b = JSON.stringify(ai.seen[0].body); if (!b.includes('API_TOKEN=[oculto]') || /abc123secret|Secreta-1/.test(b)) throw new Error(b);
  await page.locator('.term-host').click(); await page.keyboard.press('Control+C'); await page.waitForTimeout(200);
  typed.length = 0;
  await panel.getByText('Type in the terminal').click(); await page.waitForTimeout(500);
  const t = await screen(); if (!/df-h/.test(t.replace(/\s/g, ''))) throw new Error(t);
  if (/[\r\n]/.test(typed.join('')) || !typed.length) throw new Error(`it was run: ${JSON.stringify(typed)}`);
});
await step('continue the last conversation or start another', async () => {
  await page.reload(); await page.waitForSelector('.bar');
  await page.locator('.node', { hasText: 'Web server' }).dblclick(); await page.waitForSelector('.tab .dot.open'); await page.waitForTimeout(400);
  await X('AI panel').click(); await panel.locator('.choose').waitFor(); await shot('5-choose');
  await panel.locator('.card', { hasText: 'Continue' }).click(); await panel.locator('.msg.user').waitFor();
  ai.seen.length = 0; await ask('And now?', 1); if (ai.seen[0].body.messages.length !== 3) throw new Error('without the past');
  await panel.getByLabel('Conversation', { exact: true }).selectOption('');
  ai.seen.length = 0; await ask('Something else', 0); if (ai.seen[0].body.messages.length !== 1) throw new Error('with the past');
});
await step('a project joins connections with notes and sources', async () => {
  await panel.getByText('No project').click(); await page.getByText('New project').click();
  await page.getByLabel('Name', { exact: true }).fill('Client A'); await page.getByLabel(/Notes and instructions/).fill('Never touch nginx');
  await page.locator('.dialog input[type=file]').setInputFiles({ name: 'manual.md', mimeType: 'text/plain', buffer: Buffer.from('Version 9 of the manual') });
  await page.locator('.list', { hasText: 'manual.md' }).waitFor(); await page.locator('.pick label', { hasText: 'Client A' }).click(); await shot('6-project');
  await page.locator('.dialog footer .primary').click(); await page.locator('.list', { hasText: 'Client A' }).waitFor(); await page.keyboard.press('Escape');
  ai.seen.length = 0; await panel.getByLabel('Conversation', { exact: true }).selectOption(''); await ask('With notes', 0);
  if (!/Never touch nginx[\s\S]*Version 9/.test(ai.seen[0].body.system)) throw new Error(ai.seen[0].body.system);
  await panel.getByText('See everything that leaves').click(); await page.locator('pre.whole', { hasText: 'Never touch nginx' }).waitFor(); await shot('7-all'); await page.keyboard.press('Escape');
});
await step('a ban on the folder closes it at once', async () => {
  const f = (await call(page, 'doc:get')).items.find(i => i.id === 'f');
  await call(page, 'doc:saveItems', [{ ...f, options: { aiOff: true } }]);
  await panel.getByText('The AI is forbidden here').waitFor();
});
await step('everything saved can be seen and deleted', async () => {
  await X('Conversations and projects').click(); await page.locator('.list li').first().getByText('See').click(); await page.locator('.dialog .msg').first().waitFor(); await page.getByText('Back').click();
  await page.getByText('Delete all').click(); await page.locator('.dialog footer .danger').click(); await page.getByText('There are no conversations yet.').waitFor(); await page.keyboard.press('Escape');
  if ((await call(page, 'ai:chats')).length) throw new Error('still there');
  if (!(await call(page, 'log:list')).some(h => h.action === 'ai')) throw new Error('not in the activity');
});
if (errors.length) { console.log('FAIL errors in the page:', errors.slice(0, 5)); process.exitCode = 1; }
await app.close(); ai.close(); process.exit();
