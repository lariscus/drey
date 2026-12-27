import * as http from 'node:http';
import * as https from 'node:https';
import type { AddressInfo } from 'node:net';
import { companyProxy, type CompanyProxy } from '../test-support/company-proxy';
import { openAssistant } from './fixtures/assistant-head';
import { sendFromComposer } from './fixtures/composer-send';
import { reloadApp, test, expect, type ElectronApplication, type Page } from './fixtures/drey';
import { FerrySite } from './fixtures/ferry-site';
import { arrangeDocks, sizeWindow } from './fixtures/fidelity-desk';
import { ScriptedModel, type ScriptedRule } from './fixtures/scripted-model';
import { testCertificate } from './fixtures/test-certificate';
import { shoot } from './fixtures/window-shot';
import { workerPort } from './fixtures/worker-port';

/**
 * Drey on a computer that reaches the web only through the proxy of a company (ADR-0199): a PAC file names it, no name
 * from outside has an address here, and the rule about addresses is the real one. Proxy and sites are invented and
 * stand on this computer. The proxy takes the first word of a Windows login for the whole, so none is ever finished.
 */
const MODEL_PORT = workerPort(27481);
const site = new FerrySite(workerPort(27482));
const READ = 'The crossing costs **112 euros** one way.';
const UNREAD = 'I did not reach the fares.';
const rules: ScriptedRule[] = [
  { name: 'fetch', when: { offers: 'web_fetch', test: ({ messages }) => messages.at(-1)?.role === 'user' }, reply: { toolCalls: [{ name: 'web_fetch', args: { url: site.address } }] } },
  { name: 'unread', when: { afterTool: 'web_fetch', toolResult: /^Error: / }, reply: { content: UNREAD } },
  { name: 'read', when: { afterTool: 'web_fetch' }, reply: { content: READ } },
];
const model = new ScriptedModel(rules);
/** What a server may write, and no program should end of; `text` goes on without an end. */
const ODD: Readonly<Record<string, string>> = {
  999: 'HTTP/1.1 999 Odd\r\nContent-Length: 2\r\n\r\nno',
  600: 'HTTP/1.1 600 Odd\r\nContent-Length: 2\r\n\r\nno',
  name: 'HTTP/1.1 200 OK\r\nX-Name: Fähre 日\r\nContent-Length: 2\r\n\r\nok',
  cut: 'HTTP/1.1 200 OK\r\nContent-Length: 50\r\n\r\nok',
  text: 'HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nTransfer-Encoding: chunked\r\n\r\n3\r\none\r\n',
};
const got: string[] = [];
let secure: https.Server;
let inside: http.Server;
let proxy: CompanyProxy;
const portOf = (server: http.Server | https.Server): number => (server.address() as AddressInfo).port;

test.beforeAll(async () => {
  await model.start(MODEL_PORT);
  await site.start();
  secure = https.createServer(testCertificate('ferries.example'), (request, response) => {
    let body = '';
    request.on('data', (data) => (body += String(data))).on('end', () => {
      got.push(`${request.method} ${request.url} ${body}`.trim());
      if (request.url?.startsWith('/odd/') === true) {
        response.socket!.write(ODD[request.url.slice(5)]!);
        if (request.url !== '/odd/text') {
          response.socket!.end();
        }
        return;
      }
      if (request.url === '/slow') {
        response.writeHead(200, { 'content-type': 'text/event-stream' }).write('one ');
        return;
      }
      if (request.url === '/moved') {
        response.writeHead(307, { location: 'https://other.example/' }).end();
        return;
      }
      response.writeHead(200, { 'content-type': 'text/html' }).end(`<title>Secure</title>${body}`);
    });
  });
  inside = http.createServer((request, response) => {
    got.push(`inside ${request.url}`);
    response.end('inside');
  });
  for (const server of [secure, inside]) {
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  }
});
test.afterAll(async () => {
  secure.closeAllConnections();
  secure.close();
  inside.close();
  await model.stop();
  await site.stop();
});
test.beforeEach(async () => {
  got.length = 0;
  site.reset();
  model.script(rules);
  proxy = await companyProxy({ 'ferries.example': site.port, 'secure.example': portOf(secure) }, 'windows');
});
test.afterEach(() => proxy.close());

test.use({
  seedVault: { 'Household/Island trip.md': '# Island trip\n\nTwo adults, two children, from 3 July.\n' },
  appConfig: {
    appearance: { theme: 'dark' },
    llm: { enabled: true, provider: 'openai-compat', baseUrl: `http://127.0.0.1:${MODEL_PORT}/v1`, apiKey: null, model: 'scripted-model' },
    tools: { vault: { write: 'auto' }, tasks: { enabled: false }, templates: { enabled: false, write: 'auto' }, webFetch: { enabled: true, approval: 'allow', searchForms: false }, webSearch: { enabled: false }, servers: [] },
  },
});

/** The settings of this Drey alone; those of the computer stay as they are. */
const behindProxy = (app: ElectronApplication): Promise<void> =>
  app.evaluate(async ({ session }, port) => {
    const names = process.getBuiltinModule('node:dns/promises') as unknown as { lookup: (host: string) => Promise<unknown> };
    names.lookup = (host) => Promise.reject(new Error(`getaddrinfo ENOTFOUND ${host}`));
    const file = `function FindProxyForURL(url, host) { return "PROXY 127.0.0.1:${port}"; }`;
    await session.defaultSession.setProxy({ mode: 'pac_script', pacScript: `data:application/x-ns-proxy-autoconfig;base64,${Buffer.from(file).toString('base64')}` });
    for (const name of ['persist:assistant-tabs', `through http://127.0.0.1:${port}`]) {
      session.fromPartition(name, { cache: false }).setCertificateVerifyProc((_request, done) => done(0));
    }
  }, proxy.port);

async function ask(page: Page, app: ElectronApplication): Promise<void> {
  await sizeWindow(app);
  await arrangeDocks(page, { left: ['Files'], shown: ['Files'], collapsed: [], flexes: {} });
  await reloadApp(page);
  await behindProxy(app);
  await openAssistant(page);
  await page.locator('.assistant-panel').first().locator('.composer-meta button[aria-label^="Web: "]').click();
  await sendFromComposer(page.locator('.assistant-panel').first(), 'What does the ferry to Norderwiek cost?', model);
}

test('the Assistant reads a page behind a proxy that wants the Windows login', async ({ page, electronApp }) => {
  await ask(page, electronApp);
  await expect(page.locator('.assistant-panel').first()).toContainText('112 euros', { timeout: 30_000 });
  expect(site.asked.some((one) => one.startsWith('/fares'))).toBe(true);
  expect(proxy.asked).toEqual(expect.arrayContaining([`GET ${site.address}`, `HEAD http://ferries.example:${site.port}/ (NTLM)`]));
  await shoot(electronApp, 'company-proxy-read');
});

test('the tab says what a proxy asked for that Drey cannot give', async ({ page, electronApp }) => {
  proxy.rule = 'password';
  await ask(page, electronApp);
  await expect(page.locator('.assistant-panel').first()).toContainText(UNREAD, { timeout: 30_000 });
  await expect(page.locator('.drey-browser').filter({ visible: true })).toContainText("This network's proxy asks for a password.");
  expect(site.asked).toEqual([]);
  await shoot(electronApp, 'company-proxy-password');
});

test('a tunnel through the proxy leads to the site and to nothing of the network', async ({ page, electronApp }) => {
  await behindProxy(electronApp);
  await page.evaluate(() => window.dreyApi.invokePlugin('browser', 'create', { tabId: 'browser://assistant-company', url: 'https://secure.example/fares' }));
  const inTab = <T>(code: string): Promise<T> =>
    electronApp.evaluate(({ session, webContents }, script) => {
      const store = session.fromPartition('persist:assistant-tabs');
      return webContents.getAllWebContents().find((one) => one.session === store)?.executeJavaScript(script) as Promise<unknown>;
    }, code) as Promise<T>;
  await expect.poll(() => inTab<string>('document.title').catch(() => '')).toBe('Secure');
  expect(proxy.asked).toEqual(expect.arrayContaining(['CONNECT secure.example:443', 'CONNECT secure.example:443 (NTLM)']));
  const tried = `Promise.all(['https://127.0.0.1:${portOf(inside)}/', 'https://nas/', 'https://10.0.0.7/'].map((one) => fetch(one, { mode: 'no-cors' }).then(() => 'open', () => 'closed')))`;
  expect(await inTab(tried)).toEqual(['closed', 'closed', 'closed']);
  expect(proxy.asked.filter((one) => /127\.0\.0\.1|nas|10\.0/.test(one))).toEqual([]);
  expect(got).not.toContain('inside /');
});

test('no answer of a proxy or a server ends Drey', async ({ page, electronApp }) => {
  await behindProxy(electronApp);
  await electronApp.evaluate(() => {
    const kept = globalThis as unknown as { thrown: string[] };
    kept.thrown = [];
    process.prependListener('uncaughtException', (error) => kept.thrown.push(String(error)));
  });
  proxy.rule = 'password';
  await page.evaluate(() => window.dreyApi.invokePlugin('browser', 'create', { tabId: 'browser://assistant-company', url: 'https://secure.example/fares' }));
  await expect.poll(() => proxy.asked).toContain('CONNECT secure.example:443');
  proxy.rule = 'windows';
  const answers = await electronApp.evaluate(async () => {
    const said: unknown[] = [];
    for (const path of ['999', '600', 'name', 'cut']) {
      said.push(await fetch(`https://secure.example/odd/${path}`).then(async (one) => [one.status, one.headers.get('x-name'), await one.text()], (error: Error) => error.name).catch(() => 'cut'));
    }
    const text = await fetch('https://secure.example/odd/text');
    said.push(Buffer.from((await text.body!.getReader().read()).value!).toString());
    return said;
  });
  expect(answers).toEqual(['TypeError', 'TypeError', [200, Buffer.from('Fähre 日').toString('latin1'), 'ok'], 'cut', 'one']);
  await page.waitForTimeout(500);
  expect(await electronApp.evaluate(() => (globalThis as unknown as { thrown: string[] }).thrown)).toEqual([]);
});

test('what the main process asks of the web goes through the proxy, and what is of this computer does not', async ({ electronApp }) => {
  await behindProxy(electronApp);
  const answers = await electronApp.evaluate(async (_electron, port) => {
    const posted = await fetch('https://secure.example/v1', { method: 'POST', body: 'prompt', headers: { 'content-type': 'application/json', authorization: 'Bearer invented' } });
    const moved = await fetch('https://secure.example/moved', { redirect: 'manual' });
    const stop = new AbortController();
    const slow = await fetch('https://secure.example/slow', { signal: stop.signal });
    const parts = slow.body!.getReader();
    const first = Buffer.from((await parts.read()).value!).toString();
    const ended = parts.read().then(() => 'read', (error: Error) => error.name);
    stop.abort();
    return [posted.status, await posted.text(), moved.status, moved.headers.get('location'), first, await ended, await (await fetch(`http://127.0.0.1:${port}/local`)).text()];
  }, portOf(inside));
  expect(answers).toEqual([200, '<title>Secure</title>prompt', 307, 'https://other.example/', 'one ', 'AbortError', 'inside']);
  expect(got).toEqual(expect.arrayContaining(['POST /v1 prompt', 'inside /local']));
  expect(proxy.asked.filter((one) => one.includes('127.0.0.1'))).toEqual([]);
});
