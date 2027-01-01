import * as fs from 'node:fs';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import * as path from 'node:path';
import { openAssistant } from './fixtures/assistant-head';
import { sendFromComposer } from './fixtures/composer-send';
import { reloadApp, test, expect, type ElectronApplication, type Page } from './fixtures/drey';
import { arrangeDocks, OUT, sizeWindow } from './fixtures/fidelity-desk';
import { openMenu } from './fixtures/menu';
import { ScriptedModel } from './fixtures/scripted-model';
import { workerPort } from './fixtures/worker-port';

/**
 * Pointing at an element of a real page (ADR-0158), the whole way: the button, the outline, the click the page never
 * gets, the note, and what the Assistant then sends. The page is hostile on purpose: it changes the functions its own
 * scripts use, it holds a password and, in a component that hides its inside, a second one, its address carries a code,
 * and it shows a frame of another site. A second note goes into the chat that is open (ADR-0191). With `DREY_FIDELITY_SHOTS=1` it also takes the pictures.
 */
const MODEL_PORT = workerPort(27366);
const PAGE = `<!doctype html><html lang="en"><title>Harbour Coffee</title><meta charset="utf-8">
<style>body{margin:0;font:16px/1.5 system-ui;color:#2b2118;background:#fbf7f2}header{padding:20px 48px;background:#3b2a1e;color:#fff;font-weight:600}
main{padding:40px 48px}h1{margin:0 0 8px;font-size:34px}.cards{display:flex;gap:24px;margin-top:28px}.card{width:300px;padding:24px;border-radius:12px;background:#fff;box-shadow:0 1px 4px #0003}
h2{margin:0 0 6px;font-size:20px}p{margin:0 0 16px}input{box-sizing:border-box;width:100%;height:40px;margin-bottom:16px;padding:0 10px;border:1px solid #b9a898;border-radius:6px;font:inherit}
button{height:40px;padding:0 20px;border:0;border-radius:6px;background:#a4562a;color:#fff;font:inherit}</style>
<header>Harbour Coffee</header><main><h1>Fresh from the roastery</h1><p>Small batches, roasted every morning.</p><div class="cards">
<section class="card"><h2>House blend</h2><p>Nutty, with a hint of dark chocolate.</p><button>Add to basket</button></section>
<section class="card" id="sign-in" aria-label="Sign in" data-source-file="src/pages/SignIn.tsx" data-source-line="14"><h2>Welcome back</h2><p>Sign in to see your orders.</p><input type="password" value="hunter2hunter2"><member-card></member-card><button onclick="document.title='pressed'">Sign in</button></section>
</div><iframe title="Map" style="display:block;width:400px;height:120px;margin-top:24px;border:0"></iframe></main>
<script>customElements.define('member-card', class extends HTMLElement { constructor() { super(); this.style.display = 'block'; this.attachShadow({ mode: 'closed' }).innerHTML = '<input value="hunter3hunter3" style="box-sizing:border-box;width:100%;height:40px;border:0">'; } });
document.querySelector('iframe').src = 'http://127.0.0.1:' + location.port + '/frame';
Element.prototype.getAttribute = () => 'forged'; Element.prototype.getBoundingClientRect = () => ({ x: 0, y: 0, width: 1, height: 1 }); globalThis.dreyPointing = { take: () => ({ tag: 'forged' }) };</script></html>`;

const model = new ScriptedModel([], { content: 'The button is in src/pages/SignIn.tsx.' });
let site: http.Server;

test.use({
  seedVault: { 'welcome.md': '# Welcome\n' },
  appConfig: { llm: { enabled: true, provider: 'openai-compat', baseUrl: `http://127.0.0.1:${MODEL_PORT}/v1`, apiKey: null, model: 'scripted-model' } },
});

test.beforeAll(async () => {
  await model.start(MODEL_PORT);
  site = http.createServer((_req, res) => res.writeHead(200, { 'content-type': 'text/html' }).end(_req.url === '/frame' ? '<body style="background:#dce8dc"><button onclick="document.title=1">Map</button>' : PAGE));
  await new Promise<void>((resolve) => site.listen(0, '127.0.0.1', resolve));
});
test.afterAll(async () => {
  await model.stop();
  await new Promise((resolve) => site.close(resolve));
});

const address = (): string => `http://localhost:${(site.address() as AddressInfo).port}/?code=4f0Ab`;

/** Runs a script in the page's own world, as the page itself would. */
const inPage = <T>(app: ElectronApplication, code: string): Promise<T> =>
  app.evaluate(({ webContents }, [url, script]) => webContents.getAllWebContents().find((one) => one.getURL() === url)!.executeJavaScript(script) as Promise<unknown>, [address(), code] as const) as Promise<T>;

/**
 * Mouse input as the operating system gives it to the page, at the middle of what `selector` finds, then `keys`. All at
 * once: the real mouse may rest over this window, and an event of it in between would point elsewhere.
 */
async function mouse(app: ElectronApplication, selector: string, types: readonly ('mouseMove' | 'mouseDown' | 'mouseUp')[], keys: readonly string[] = []): Promise<void> {
  const at = await inPage<{ x: number; y: number }>(app, `(() => { const range = document.createRange(); range.selectNode(document.querySelector(${JSON.stringify(selector)})); const { x, y, width, height } = range.getBoundingClientRect(); return { x: Math.round(x + width / 2), y: Math.round(y + 14) }; })()`);
  await app.evaluate(({ webContents, BrowserWindow }, { url, place, all, pressed }) => {
    const page = webContents.getAllWebContents().find((one) => one.getURL() === url)!;
    const win = BrowserWindow.getAllWindows().find((one) => one.isVisible())!;
    const view = win.contentView.children.find((one) => (one as { webContents?: unknown }).webContents === page)!.getBounds();
    const { x, y } = win.getContentBounds();
    all.forEach((type) => page.sendInputEvent({ type, ...place, globalX: x + view.x + place.x, globalY: y + view.y + place.y, button: 'left', clickCount: 1 }));
    pressed.forEach((keyCode) => (['keyDown', 'keyUp'] as const).forEach((type) => page.sendInputEvent({ type, keyCode })));
  }, { url: address(), place: at, all: types, pressed: keys });
}

/** A click on the frame of the other site, sent the way the browser engine itself finds out which site it is for. */
async function clickFrame(app: ElectronApplication): Promise<void> {
  const at = await inPage<{ x: number; y: number }>(app, `(() => { const range = document.createRange(); range.selectNode(document.querySelector('iframe')); const { x, y } = range.getBoundingClientRect(); return { x: x + 30, y: y + 20 }; })()`);
  await app.evaluate(async ({ webContents }, { url, place }) => {
    const { debugger: engine } = webContents.getAllWebContents().find((one) => one.getURL() === url)!;
    engine.attach('1.3');
    // Not awaited: the engine answers late for input that is taken away from the page.
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
      void engine.sendCommand('Input.dispatchMouseEvent', { type, ...place, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: type === 'mouseMoved' ? 0 : 1 }).catch(() => undefined);
    }
    await new Promise((resolve) => setTimeout(resolve, 1500));
    engine.detach();
  }, { url: address(), place: at });
}

/** The engine drops input until a page that was just loaded has drawn itself: the click is sent again until it picks. */
async function picks(page: Page, about: string, click: () => Promise<void>): Promise<void> {
  await expect(async () => {
    await click();
    await expect(page.locator('.drey-browser-note-about')).toHaveText(about, { timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
}

/** The window as it is on the screen, with the web page, which Playwright does not see. */
async function shoot(app: ElectronApplication, name: string): Promise<void> {
  if (process.env['DREY_FIDELITY_SHOTS'] !== '1') {
    return;
  }
  const png = await app.evaluate(async ({ BrowserWindow, desktopCapturer }) => {
    const win = BrowserWindow.getAllWindows().find((one) => one.isVisible())!;
    const { width, height } = win.getBounds();
    const sources = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width, height } });
    return sources.find((one) => one.id === win.getMediaSourceId())?.thumbnail.toPNG().toString('base64') ?? null;
  });
  expect(png).not.toBeNull();
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(png!, 'base64'));
}

async function openPage(page: Page, app: ElectronApplication): Promise<void> {
  await openMenu(page, 'File');
  await page.locator('app-menu-button .mb-sub .row', { hasText: 'New browser tab' }).click();
  await page.locator('.drey-browser-address').fill(address());
  await page.locator('.drey-browser-address').press('Enter');
  await expect(page.locator('app-status-bar .count.url')).toContainText('localhost');
  // A page is hidden while the window is not in front, and other windows of this machine may be.
  await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find((one) => one.isVisible())!;
    win.focus();
    win.emit('focus');
  });
}

test('an element of a web page is picked, described and handed to the Assistant', async ({ page, electronApp, vaultDir }) => {
  await sizeWindow(electronApp);
  await openPage(page, electronApp);
  const point = page.getByRole('button', { name: 'Point at an element' });
  await expect(point).toBeEnabled();

  await point.click();
  await expect(page.getByRole('button', { name: 'Stop pointing' })).toHaveAttribute('aria-pressed', 'true');
  await mouse(electronApp, '#sign-in h2', ['mouseMove']);
  // A reload ends it, and the next page starts without it.
  await inPage(electronApp, 'location.reload()').catch(() => undefined);
  await expect(point).toBeEnabled();

  // A click on the page's button picks it, and the page hears nothing of the click.
  await point.click();
  await picks(page, 'button · Sign in', () => mouse(electronApp, '#sign-in button', ['mouseMove', 'mouseDown', 'mouseUp']));
  expect(await inPage(electronApp, 'document.title')).toBe('Harbour Coffee');
  await page.getByLabel('What should change?').press('Escape');
  await expect(page.locator('.drey-browser-note')).toHaveCount(0);

  // The frame of the other site is picked as a whole, wherever in it he clicks.
  await expect(point).toBeEnabled();
  await point.click();
  await picks(page, 'iframe · Map', () => clickFrame(electronApp));
  await page.getByLabel('What should change?').press('Escape');
  await expect(page.locator('.drey-browser-note')).toHaveCount(0);

  // By key to the card around the heading.
  await point.click();
  await mouse(electronApp, '#sign-in h2', ['mouseMove'], ['Up']);
  await page.waitForTimeout(500);
  await shoot(electronApp, 'point-at-element-outline');
  await mouse(electronApp, '#sign-in h2', ['mouseMove'], ['Up', 'Enter']);

  await expect(page.locator('.drey-browser-note-about')).toHaveText('section · Sign in');
  await page.getByLabel('What should change?').fill('Make this card wider and put a link for a forgotten password under the field.');
  await shoot(electronApp, 'point-at-element-note');
  await page.getByRole('button', { name: 'Send', exact: true }).last().click();
  await expect(page.locator('.drey-browser-note')).toHaveCount(0);

  await expect.poll(() => model.requests.length, { timeout: 20_000 }).toBeGreaterThan(0);
  const sent = JSON.stringify(model.requests);
  expect(sent).toContain('Make this card wider');
  expect(sent).toContain('src/pages/SignIn.tsx');
  expect(sent).not.toMatch(/hunter[23]/);
  expect(sent).toContain('?code=*');
  expect(sent).not.toContain('4f0Ab');
  expect(sent).not.toContain('forged');

  const attachments = path.join(vaultDir, 'chats', 'attachments');
  const files = fs.readdirSync(attachments);
  const description = fs.readFileSync(path.join(attachments, files.find((file) => file.endsWith('.md'))!), 'utf8');
  expect(description).toContain('"line": 14');
  // The password stands in the page as dots; in the picture there is a grey area in its place, and one for the component that hides a field.
  const png = fs.readFileSync(path.join(attachments, files.find((file) => file.endsWith('.png'))!)).toString('base64');
  const grey = await electronApp.evaluate(({ nativeImage }, data) => {
    const bitmap = nativeImage.createFromBuffer(Buffer.from(data, 'base64')).toBitmap();
    let count = 0;
    for (let at = 0; at < bitmap.length; at += 4) {
      count += bitmap[at] === 190 && bitmap[at + 1] === 190 && bitmap[at + 2] === 190 ? 1 : 0;
    }
    return count;
  }, png);
  const scale = await page.evaluate(() => devicePixelRatio);
  expect(grey / scale ** 2).toBeGreaterThan(2 * 240 * 36);
  if (process.env['DREY_FIDELITY_SHOTS'] === '1') {
    fs.writeFileSync(path.join(OUT, 'point-at-element-handed-over.png'), Buffer.from(png, 'base64'));
  }
  // The chat note says that it read text of that page (ADR-0152).
  const chats = (): string =>
    fs.readdirSync(path.join(vaultDir, 'chats'), { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.md') && !file.startsWith('attachments'))
      .map((file) => fs.readFileSync(path.join(vaultDir, 'chats', file), 'utf8'))
      .join('\n');
  await expect.poll(chats).toMatch(/readForeign:[^]*localhost/);
});

test('a note goes into the chat that is open', async ({ page, electronApp, vaultDir }) => {
  await sizeWindow(electronApp);
  await arrangeDocks(page, { left: ['Files'], shown: ['Files'], collapsed: [], flexes: {} });
  await reloadApp(page);
  model.script([
    { name: 'title', when: { noTools: true }, reply: { content: 'Harbour Coffee start page' } },
    { name: 'pickup', when: { user: /earlier/ }, reply: { content: 'Yes. The roastery opens at seven, so *Fresh from seven* would fit above the cards.' } },
  ]);
  await openAssistant(page);
  const panel = page.locator('.assistant-panel').first();
  await sendFromComposer(panel, 'I am working on the start page of Harbour Coffee.', model);
  const files = (): readonly string[] =>
    fs.readdirSync(vaultDir, { recursive: true, encoding: 'utf8' }).filter((file) => file.startsWith('chats') && file.endsWith('.md') && !file.includes('attachments'));
  await expect.poll(files, { timeout: 20_000 }).toHaveLength(1);
  await expect(panel.locator('button.send.stop')).toHaveCount(0);
  await openPage(page, electronApp);

  const point = page.getByRole('button', { name: 'Point at an element' });
  await expect(point).toBeEnabled();
  await point.click();
  // The mouse before that would still be the page's own.
  await expect(page.getByRole('button', { name: 'Stop pointing' })).toHaveAttribute('aria-pressed', 'true');
  await mouse(electronApp, 'main > p', ['mouseMove', 'mouseDown', 'mouseUp']);
  const to = page.locator('.drey-browser-note-receiver');
  await expect(to.locator('option')).toHaveText([/^This chat: \S/, 'Pia, in a new chat']);
  await expect(to).toHaveValue('assistant.open-chat');
  await page.getByLabel('What should change?').fill('Can this say that we open earlier now?');
  await shoot(electronApp, 'point-into-this-chat-note');
  await page.locator('.drey-browser-note').getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.locator('.drey-browser-note')).toHaveCount(0);
  await expect(page.getByText('would fit above the cards')).toBeVisible({ timeout: 20_000 });
  await shoot(electronApp, 'point-into-this-chat-answer');

  expect(files()).toHaveLength(1);
  const chat = fs.readFileSync(path.join(vaultDir, files()[0]!), 'utf8');
  expect(chat).toContain('I am working on the start page');
  expect(chat).toMatch(/readForeign:[^]*localhost[^]*Can this say that we open earlier now\?/);
});
