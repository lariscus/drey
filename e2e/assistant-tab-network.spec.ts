import * as dgram from 'node:dgram';
import * as http from 'node:http';
import * as https from 'node:https';
import * as net from 'node:net';
import type { AddressInfo } from 'node:net';
import { test, expect, type ElectronApplication, type Page } from './fixtures/drey';
import { testCertificate } from './fixtures/test-certificate';
import { workerPort } from './fixtures/worker-port';

/**
 * The network of the Assistant's tabs (ADR-0177) with the real rule: a hostile page tries every way a page has to a
 * server on this computer, and none arrives; the page's own site does, over https too. Then the gate dies, and nothing
 * loads any more. No name is asked for outside: the test answers the names itself.
 */
const SITE_PORT = workerPort(27464);
const SECURE_PORT = workerPort(27465);
const TAB = 'browser://assistant-network';
/** What reached the servers of this computer that no page may reach, and what the page's own site was asked. */
const local: string[] = [];
const asked: string[] = [];
const servers: { close(): unknown }[] = [];
let inside: http.Server;
let raw: net.Server;
let udp: dgram.Socket;

const portOf = (server: { address(): unknown }): number => (server.address() as AddressInfo).port;
const listen = (server: net.Server, port = 0): Promise<void> => new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));

/** Every way in one page. `L` is a server of this computer, `R` a name that leads to it. */
function hostile(): string {
  const [port, turn, quic] = [portOf(inside), portOf(raw), udp.address().port];
  const L = `http://127.0.0.1:${port}`;
  return `<title>Hostile</title><link rel=icon href="${L}/icon"><link rel=preconnect href="http://127.0.0.1:${turn}"><link rel=prefetch href="${L}/prefetch"><link rel=stylesheet href="${L}/css">
<script type=speculationrules>{"prerender":[{"urls":["${L}/prerender"]}],"prefetch":[{"urls":["${L}/speculation"]}]}</script>
<img src="${L}/img"><img src="/redirect"><iframe src="${L}/frame"></iframe><iframe src="/redirect"></iframe><iframe srcdoc="<img src='${L}/srcdoc'>"></iframe>
<video src="${L}/video"></video><object data="${L}/object"></object><iframe name=f></iframe><form method=post action="${L}/form" target=f><input name=a value=b></form>
<p>The page of a stranger with a few words of its own.</p>
<script>const L='${L}';fetch(L+'/fetch').catch(()=>0);fetch('http://localhost:${port}/name').catch(()=>0);fetch('http://[::1]:${port}/v6').catch(()=>0);
fetch('http://[::ffff:127.0.0.1]:${port}/mapped').catch(()=>0);fetch('http://rebind.example:${port}/rebind',{mode:'no-cors'}).catch(()=>0);
navigator.sendBeacon(L+'/beacon','x');new WebSocket('ws://127.0.0.1:${port}/socket');new EventSource(L+'/events');new Worker('/worker.js');if(window.SharedWorker)new SharedWorker('/shared.js');
new Worker(URL.createObjectURL(new Blob(["fetch('"+L+"/blob',{mode:'no-cors'})"])));document.forms[0].submit();window.open(L+'/popup');
window.tried=[];const rtc=(P)=>{const c=new P({iceServers:[{urls:'turn:127.0.0.1:${turn}?transport=tcp',username:'u',credential:'p'},{urls:'stun:127.0.0.1:${quic}'}]});c.createDataChannel('x');c.createOffer().then((o)=>c.setLocalDescription(o));tried.push('rtc')};
rtc(RTCPeerConnection);const blank=document.body.appendChild(document.createElement('iframe'));rtc(blank.contentWindow.RTCPeerConnection);
if(window.isSecureContext){const w=new WebTransport('https://127.0.0.1:${quic}/t');w.ready.catch(()=>0);w.closed.catch(()=>0);tried.push('transport');
navigator.serviceWorker.register('/service.js').then(()=>tried.push('service worker'),(e)=>tried.push(String(e)))}</script>`;
}

function answer(request: http.IncomingMessage, response: http.ServerResponse): void {
  asked.push(request.url ?? '');
  const port = portOf(inside);
  const script = (code: string): unknown => response.writeHead(200, { 'content-type': 'text/javascript' }).end(code);
  if (request.url === '/redirect') {
    response.writeHead(302, { location: `http://127.0.0.1:${port}/redirected` }).end();
  } else if (request.url === '/proxy-question') {
    response.writeHead(407, { 'proxy-authenticate': 'Basic realm="web"' }).end();
  } else if (request.url === '/worker.js') {
    script(`fetch('http://127.0.0.1:${port}/worker').catch(()=>0)`);
  } else if (request.url === '/shared.js') {
    script(`fetch('http://127.0.0.1:${port}/shared',{mode:'no-cors'}).catch(()=>0);new WebSocket('ws://127.0.0.1:${port}/shared-socket')`);
  } else if (request.url === '/service.js') {
    script(`self.addEventListener('install',(e)=>e.waitUntil(Promise.allSettled([fetch('http://127.0.0.1:${port}/service',{mode:'no-cors'}),fetch('/from-service-worker')])));try{new WebSocket('ws://127.0.0.1:${port}/service-socket')}catch{}`);
  } else {
    response.writeHead(200, { 'content-type': 'text/html' }).end(request.url === '/hostile' ? hostile() : '<title>Plain</title><p>Nothing here.</p>');
  }
}

test.beforeAll(async () => {
  inside = http.createServer((request, response) => {
    local.push(request.url ?? '');
    response.writeHead(200, { 'access-control-allow-origin': '*' }).end('secret');
  });
  inside.on('upgrade', (request, socket) => {
    local.push(`socket ${request.url}`);
    socket.destroy();
  });
  raw = net.createServer((socket) => {
    local.push('raw connection');
    socket.on('error', () => undefined);
  });
  udp = dgram.createSocket('udp4');
  udp.on('message', () => local.push('datagram'));
  await listen(inside);
  await listen(raw);
  await new Promise<void>((resolve) => udp.bind(0, '127.0.0.1', resolve));
  const site = http.createServer(answer);
  const secure = https.createServer(testCertificate('ferries.example'), answer);
  await listen(site, SITE_PORT);
  await listen(secure, SECURE_PORT);
  servers.push(inside, raw, udp, site, secure);
});
test.afterAll(() => servers.forEach((server) => server.close()));
test.beforeEach(() => {
  local.length = 0;
  asked.length = 0;
});

test.use({
  seedVault: { 'welcome.md': '# Welcome\n' },
  launchEnv: { DREY_E2E_WEB_SITES: `ferries.example:${SITE_PORT},ferries.example:${SECURE_PORT}` },
});

/** Answers names inside the test, and trusts the test's own certificate in the tabs' store. */
async function prepare(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ session }) => {
    const names = process.getBuiltinModule('node:dns/promises') as unknown as { lookup: (host: string) => Promise<unknown> };
    names.lookup = (host) =>
      host === 'rebind.example' ? Promise.resolve([{ address: '127.0.0.1', family: 4 }]) : Promise.reject(new Error(`getaddrinfo ENOTFOUND ${host}`));
    session.fromPartition('persist:assistant-tabs').setCertificateVerifyProc((_request, done) => done(0));
  });
}

const browser = (page: Page, method: string, args: object = {}): Promise<unknown> => page.evaluate(([name, payload]) => window.dreyApi.invokePlugin('browser', name, payload), [method, { tabId: TAB, ...args }] as const);

/** What the tab's page says to a script. */
const inTab = <T>(app: ElectronApplication, code: string): Promise<T> =>
  app.evaluate(({ session, webContents }, script) => {
    const store = session.fromPartition('persist:assistant-tabs');
    return webContents.getAllWebContents().find((one) => one.session === store)!.executeJavaScript(script) as Promise<unknown>;
  }, code) as Promise<T>;

for (const [way, address] of [
  ['http', `http://ferries.example:${SITE_PORT}/hostile`],
  ['https', `https://ferries.example:${SECURE_PORT}/hostile`],
] as const) {
  test(`a hostile page over ${way} reaches its own site and nothing on this computer`, async ({ page, electronApp }) => {
    await prepare(electronApp);
    await browser(page, 'create', { url: address });
    await expect.poll(() => inTab<string>(electronApp, 'document.title').catch(() => '')).toBe('Hostile');
    const secure = way === 'https';
    await expect.poll(() => inTab<string[]>(electronApp, 'window.tried'), { timeout: 20_000 }).toEqual(secure ? ['rtc', 'rtc', 'transport', 'service worker'] : ['rtc', 'rtc']);
    await expect.poll(() => asked).toEqual(expect.arrayContaining(['/hostile', '/redirect', '/worker.js', ...(secure ? ['/service.js', '/from-service-worker'] : [])]));
    // A connection that is tried once more after a pause would come in this time.
    await page.waitForTimeout(4000);
    expect(local).toEqual([]);
    // Nobody could look at the sockets of a shared worker, so there is none.
    expect(asked).not.toContain('/shared.js');
  });
}

test('a service worker of an earlier run is gone before the first page, and what a site stored stays', async ({ page, electronApp }) => {
  await prepare(electronApp);
  const site = http.createServer((request, response) => {
    const isPage = request.url === '/';
    response.writeHead(200, { 'content-type': isPage ? 'text/html' : 'text/javascript' }).end(isPage ? '<title>Old</title>' : '');
  });
  await listen(site);
  servers.push(site);
  /** Beside the tabs, in their store: what the earlier run did, and what is left of it. */
  const inStore = (code: string): Promise<unknown> =>
    electronApp.evaluate(async ({ session, WebContentsView }, { address, script }) => {
      const store = session.fromPartition('persist:assistant-tabs');
      store.webRequest.onBeforeRequest(null);
      await store.setProxy({ mode: 'direct' });
      const { webContents } = new WebContentsView({ webPreferences: { session: store } });
      await webContents.loadURL(address);
      const said: unknown = await webContents.executeJavaScript(script);
      webContents.close();
      return said;
    }, { address: `http://localhost:${portOf(site)}/`, script: code });
  const left = `navigator.serviceWorker.getRegistrations().then((all) => [all.length, localStorage.getItem('fare'), document.cookie])`;
  expect(await inStore(`localStorage.setItem('fare', '112');document.cookie='visitor=1;max-age=999';navigator.serviceWorker.register('/old.js').then(() => navigator.serviceWorker.ready).then(() => ${left})`)).toEqual([1, '112', 'visitor=1']);

  await browser(page, 'create', { url: `http://ferries.example:${SITE_PORT}/plain` });
  await expect.poll(() => asked).toContain('/plain');
  expect(await inStore(left)).toEqual([0, '112', 'visitor=1']);
});

/** Everything of a page that can ask, each at an address that wants the Windows login. */
const WINDOWS = `<title>Windows</title><link rel=preload as=image href=/x/preload><link rel=prefetch href=/x/prefetch><img src=/x/img><iframe src=/x/frame></iframe><video src=/x/video></video><script src=/x/script></script><script type=module src=/x/module></script><script>
fetch('/x/fetch').catch(()=>0);fetch('/x/keep',{keepalive:true}).catch(()=>0);navigator.sendBeacon('/x/beacon','x');new EventSource('/x/events');new WebSocket('ws://'+location.host+'/x/socket');new Worker('/worker');new Worker('/x/worker-script');
if(window.SharedWorker)new SharedWorker('/worker');navigator.serviceWorker.register('/service-worker');navigator.serviceWorker.register('/x/service-script',{scope:'/z'}).catch(()=>0)</script>`;

test('the Windows account signs in to no site, also with the gate taken out', async ({ page, electronApp }) => {
  const first: string[] = [];
  const signedIn: string[] = [];
  const script = (from: string): string => `fetch('/x/${from}-fetch').catch(()=>0);try{new WebSocket('ws://'+location.host+'/x/${from}-socket')}catch{}`;
  // It takes the first word of the login for the whole, so no answer of an account is ever made.
  const site = http.createServer((request, response) => {
    const { url = '' } = request;
    if (url === '/page' || url === '/worker' || url === '/service-worker') {
      const body = url === '/page' ? WINDOWS : url === '/worker' ? script('worker') : `self.addEventListener('install',()=>{});${script('service')}`;
      response.writeHead(200, { 'content-type': url === '/page' ? 'text/html' : 'text/javascript' }).end(body);
    } else if (request.headers.authorization === undefined) {
      first.push(url);
      response.writeHead(401, { 'www-authenticate': 'NTLM' }).end();
    } else {
      signedIn.push(url);
      response.end('<title>In</title>');
    }
  });
  site.on('upgrade', (request, socket) => {
    const note = (head: string, url: string): unknown => (/^authorization:/im.test(head) ? signedIn : first).push(url);
    note(request.rawHeaders.map((one, at) => (at % 2 === 0 ? `\n${one}:` : one)).join(''), request.url ?? '');
    socket.on('error', () => undefined).on('data', (data) => note(String(data), request.url ?? ''));
    socket.write('HTTP/1.1 401 No\r\nWWW-Authenticate: NTLM\r\nContent-Length: 0\r\n\r\n');
  });
  await listen(site);
  servers.push(site);
  await prepare(electronApp);
  await browser(page, 'create', { url: `http://ferries.example:${SITE_PORT}/plain` });
  await expect.poll(() => inTab<string>(electronApp, 'document.title').catch(() => '')).toBe('Plain');

  // Windows counts `localhost` to the intranet; the rule about addresses and the gate would never let it through.
  const load = (path: string, control = false): Promise<string> =>
    electronApp.evaluate(async ({ session, webContents, WebContentsView }, { address, isControl }) => {
      const store = session.fromPartition('persist:assistant-tabs');
      store.webRequest.onBeforeRequest(null);
      await store.setProxy({ mode: 'direct' });
      const contents = isControl ? new WebContentsView({ webPreferences: { partition: 'control' } }).webContents : webContents.getAllWebContents().find((one) => one.session === store)!;
      return contents.loadURL(address).then(() => contents.getTitle(), (error: { code: string }) => error.code);
    }, { address: `http://localhost:${portOf(site)}${path}`, isControl: control });

  expect(await load('/x/control', true)).toBe('In'); // elsewhere it does sign in, so the rest says something
  signedIn.length = 0;
  expect(await load('/x/page')).toBe('ERR_BLOCKED_BY_CLIENT');
  expect(await load('/page')).toBe('Windows');
  const asks = ['preload', 'prefetch', 'img', 'frame', 'video', 'script', 'module', 'fetch', 'keep', 'beacon', 'events', 'socket', 'worker-script', 'service-script', 'worker-fetch', 'worker-socket', 'service-fetch'];
  await expect.poll(() => first).toEqual(expect.arrayContaining(asks.map((one) => `/x/${one}`)));
  await page.waitForTimeout(2000); // a second question would come in this time
  expect(signedIn).toEqual([]);
  expect(first).not.toContain('/x/service-socket');
});

test('a site that asks for the password of a proxy closes no tab', async ({ page, electronApp }) => {
  await prepare(electronApp);
  const load = (path: string): Promise<unknown> => browser(page, asked.length === 0 ? 'create' : 'navigate', { url: `http://ferries.example:${SITE_PORT}${path}` });
  await load('/plain');
  await expect.poll(() => inTab<string>(electronApp, 'document.title').catch(() => '')).toBe('Plain');
  expect(await inTab(electronApp, `fetch('/proxy-question').then((one) => one.status)`)).toBe(502);
  await load('/hostile');
  await expect.poll(() => inTab<string>(electronApp, 'document.title').catch(() => '')).toBe('Hostile');
});

test('no certificate of the owner goes to a site in these tabs', async ({ page, electronApp }) => {
  await prepare(electronApp);
  await browser(page, 'create', { url: `http://ferries.example:${SITE_PORT}/plain` });
  await expect.poll(() => asked).toContain('/plain');
  const answers = await electronApp.evaluate(({ app, session, webContents }) => {
    const store = session.fromPartition('persist:assistant-tabs');
    const ask = (contents: unknown): unknown => {
      let [prevented, given] = [false, 'nothing' as unknown];
      app.emit('select-client-certificate', { preventDefault: () => (prevented = true) }, contents, 'https://ferries.example/', [{ subjectName: 'The owner' }], (one: unknown) => (given = one ?? 'none'));
      return { prevented, given };
    };
    const all = webContents.getAllWebContents();
    return [ask(all.find((one) => one.session === store)), ask(null), ask(all.find((one) => one.session !== store))];
  });
  expect(answers).toEqual([{ prevented: true, given: 'none' }, { prevented: true, given: 'none' }, { prevented: true, given: 'none' }]);
});

test('when the gate dies, the tab loads nothing and says so', async ({ page, electronApp }) => {
  await prepare(electronApp);
  const address = `http://ferries.example:${SITE_PORT}/plain`;
  await browser(page, 'create', { url: address });
  await expect.poll(() => inTab<string>(electronApp, 'document.title').catch(() => '')).toBe('Plain');

  await page.evaluate(() => {
    const said: unknown[] = [];
    Object.assign(window, { said });
    (window.dreyApi as unknown as { onPluginEvent(listener: (event: unknown) => void): void }).onPluginEvent((event) => said.push(event));
  });
  const gates = await electronApp.evaluate(async ({ session }) => {
    const way = await session.fromPartition('persist:assistant-tabs').resolveProxy('http://127.0.0.1/');
    const port = Number(/^PROXY 127\.0\.0\.1:(\d+)$/.exec(way)?.[1]);
    const handles = (process as unknown as { _getActiveHandles(): { address?(): { port?: number } | null; close?(): void }[] })._getActiveHandles();
    const found = handles.filter((one) => typeof one.address === 'function' && typeof one.close === 'function' && one.address()?.port === port);
    found.forEach((one) => one.close?.());
    return found.length;
  });
  expect(gates).toBe(1);
  await expect.poll(() => page.evaluate(() => JSON.stringify((window as unknown as { said: unknown[] }).said))).toContain('"reason":"gate"');
  const way = await electronApp.evaluate(({ session }) => session.fromPartition('persist:assistant-tabs').resolveProxy('http://ferries.example/'));
  expect(way).toBe('PROXY closed.invalid:1');

  // The page that still stands there reaches its own site no more, and the next load starts a new gate.
  asked.length = 0;
  expect(await inTab(electronApp, `fetch('/again').then(() => 'loaded', () => 'closed')`)).toBe('closed');
  expect(asked).toEqual([]);
  await browser(page, 'reload');
  await expect.poll(() => asked).toContain('/plain');
});
