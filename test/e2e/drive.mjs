// Claude uses a desktop in the real app, against a stand-in for the service and a small VNC server.
import { aiServer, own, use } from '../ai-server.mjs';
import { redVnc } from '../vnc.mjs';
import { call, createVault, launch, step } from './driver.mjs';

const ai = await aiServer(), vnc = await redVnc(1600, 900), { got } = vnc;
process.env.RMP_AI_HOME = ai.url;
const { app, page, errors } = await launch();
page.setDefaultTimeout(15000);
const shot = async n => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${n}.png` }); };
const X = a => page.locator(`[aria-label="${a}"]:visible`).first(), panel = page.locator('.ai'), card = page.getByRole('alertdialog'), text = {
  sent: () => JSON.stringify(ai.seen.at(-1).body.messages),
};
const must = (ok, why) => { if (!ok) throw new Error(typeof why === 'string' ? why : JSON.stringify(why).slice(0, 400)); };
const clear = () => { got.pointer.length = got.keys.length = got.clip.length = 0; ai.seen.length = 0; };
const start = async (t, mode, ...turns) => { clear(); ai.say.turns = turns; await panel.getByLabel('Permission').selectOption(mode); await panel.getByLabel('Task').fill(t); await panel.getByRole('button', { name: 'Start', exact: true }).click(); await page.locator('.driving').waitFor(); };
const done = () => page.locator('.driving').waitFor({ state: 'detached' });
await createVault(page);
await call(page, 'doc:settings', { lang: 'en', confirmClose: false });
await call(page, 'doc:saveItems', [{ id: 'f', kind: 'folder', name: 'Client A', parentId: null, order: 1, updatedAt: 1, protocol: 'vnc', host: '', port: 0, credMode: 'own', username: '', domain: '', tags: [], notes: '', favorite: false, options: {} }, { id: 'd', kind: 'connection', parentId: 'f', name: 'Desktop', order: 1, updatedAt: 1, protocol: 'vnc', host: '127.0.0.1', port: vnc.port, credMode: 'own', username: '', domain: '', password: 'Secreta-1', tags: [], notes: '', favorite: false, options: {} }]);
await step('it needs a permission of its own and a key', async () => {
  await page.locator('.node', { hasText: 'Desktop' }).dblclick(); await page.waitForSelector('.tab .dot.open');
  await X('AI panel').click(); await panel.getByRole('tab', { name: 'Control' }).click();
  await panel.getByText('Let Claude control "Desktop"?').waitFor(); await shot('drive-1-allow'); await panel.getByText('Allow in this connection').click();
  await panel.getByText('Your Claude API key is missing').waitFor(); await call(page, 'ai:save', { keys: { claude: 'sk-ant-test-key-0123456789' } });
  await panel.getByLabel('Task').waitFor(); await panel.getByText('20 steps cost about US$0').waitFor(); await shot('drive-2-task');
});
await step('with a yes for each step, it clicks where Claude saw it', async () => {
  await start('Open the menu', 'ask', [{ type: 'thinking', thinking: 'I open the menu' }, use('left_click', { coordinate: [683, 384] }), use('type', { text: 'ñ€' }), use('key', { text: 'ctrl+s' })], [{ type: 'text', text: 'The menu is **open**.' }]);
  await card.waitFor(); await shot('drive-3-step'); must(!got.pointer.length && !got.keys.length, 'before the yes');
  await card.getByRole('button', { name: 'Approve' }).click(); await done(); await panel.getByText('The menu is').waitFor(); await shot('drive-4-done');
  // The picture is smaller than the screen, and the click lands on the real pixel.
  must(got.pointer.some(p => p.join() === '1,800,450') && got.pointer.at(-1)[0] === 0, got.pointer);
  must(JSON.stringify(got.keys) === JSON.stringify([[1, 0xf1], [0, 0xf1], [1, 0x10020ac], [0, 0x10020ac], [1, 0xffe3], [1, 0x73], [0, 0x73], [0, 0xffe3]]), got.keys);
  const m = ai.seen[1].body.messages.at(-1).content, img = m.at(-1).source; must(m[0].toolset_name === 'computer' && img.type === 'base64', m[0]);
  const size = await page.evaluate(async s => { const i = new Image(); i.src = s; await i.decode(); return [i.width, i.height]; }, `data:${img.media_type};base64,${img.data}`); must(size.join() === '1366,768', size);
});
await step('Enter does not approve, and a no does nothing', async () => {
  await start('Close it', 'ask', [use('left_click', { coordinate: [5, 5] })]); await card.waitFor(); await page.waitForTimeout(200); await page.keyboard.press('Enter'); await done();
  must(!got.pointer.length, got.pointer); must(/said no/.test(text.sent()), 'Claude does not know');
});
await step('scripts are read before they are handed over, and text comes back without secrets', async () => {
  await start('Run the script', 'alone', [own('put_clipboard', { text: 'Get-ADUser -Filter *\r\n| Set-Clipboard' }), use('key', { text: 'ctrl+v' })], [own('read_clipboard')]);
  await card.locator('pre', { hasText: 'Get-ADUser' }).waitFor(); await shot('drive-5-script'); must(!got.clip.length && !got.keys.length, got); await card.getByRole('button', { name: 'Approve' }).click();
  await page.waitForFunction(() => /remote computer/.test([...document.querySelectorAll('.did')].at(-1)?.textContent) && !document.querySelector('.card-ask')); await page.waitForTimeout(1500); vnc.copy('ana, password: hola123'); await done();
  must(got.clip.some(c => c.includes('Get-ADUser')) && got.keys.length === 4, got); must(/ana, password/.test(text.sent()) && !/hola123/.test(text.sent()), text.sent().slice(-600));
});
await step('dangerous text stops even when it goes on alone', async () => {
  await start('Clean', 'alone', [use('type', { text: 'Remove-Item C:\\x' })]); await card.getByText('This may have consequences').waitFor(); await shot('drive-6-risky'); await card.getByRole('button', { name: 'No', exact: true }).click(); await done(); must(!got.keys.length, got.keys);
});
await step('touching the desktop pauses it, and what was planned is dropped', async () => {
  await start('Write', 'alone', [use('type', { text: 'abcdefghij'.repeat(40) }), use('key', { text: 'F5' })]); while (got.keys.length < 20) await page.waitForTimeout(50);
  const b = await page.locator('.desk canvas').boundingBox(); await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2); await page.getByText('Paused: the computer is yours').waitFor(); await shot('drive-7-paused');
  await page.waitForTimeout(200); const n = got.keys.length; must(n < 700 && !got.pointer.some(p => p[0]), 'the click got through'); await page.mouse.click(b.x + 20, b.y + b.height / 2); await page.waitForTimeout(300); must(got.pointer.some(p => p[0] === 1) && got.keys.length === n, 'the person cannot use it');
  await page.locator('.driving').getByText('Continue').click(); await done(); must(/person took control[\s\S]*earlier computer action/.test(text.sent()) && !got.keys.some(k => k[1] === 0xffc2), text.sent().slice(-300));
});
await step('Stop ends it at once and lets go of the keys', async () => {
  await start('Hold', 'alone', [use('hold_key', { text: 'shift', duration: 20 })]); while (!got.keys.length) await page.waitForTimeout(50);
  await page.locator('.driving').getByText('Stop').click(); await done(); await page.waitForTimeout(300); must(JSON.stringify(got.keys) === '[[1,65505],[0,65505]]', got.keys); must(ai.seen.length === 1, 'it asked again');
  await panel.getByText('Stopped.').waitFor();
});
await step('a lost session, a ban and the lock end it', async () => {
  await start('Wait', 'alone', [use('wait', { duration: 30 }), use('key', { text: 'a' })]); await page.waitForTimeout(1800);
  const f = (await call(page, 'doc:get')).items.find(i => i.id === 'f'); await call(page, 'doc:saveItems', [{ ...f, options: { aiOff: true } }]); await panel.getByText('The AI is forbidden here').waitFor();
  await page.locator('.driving').getByText('Stop').click(); await done(); must(!got.keys.length, got.keys);
  await call(page, 'doc:saveItems', [{ ...f, options: {} }]); await panel.getByLabel('Task').waitFor();
  await start('Look', 'alone', [use('wait', { duration: 3 }), use('key', { text: 'a' })]); await page.waitForTimeout(1800); vnc.drop(); await panel.getByText('The session closed or stopped answering.').waitFor();
  const l = await call(page, 'log:list'); must(l.filter(h => h.action === 'control').length === 8, l.filter(h => h.action === 'control').map(h => h.detail)); must((await call(page, 'ai:chats')).length === 8, 'conversations');
  must(!JSON.stringify(await call(page, 'log:list')).includes('hola123'), 'secret in the log');
});
if (errors.length) { console.log('FAIL errors in the page:', errors.slice(0, 5)); process.exitCode = 1; }
await app.close(); ai.close(); process.exit();
