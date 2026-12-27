/**
 * The draw.io editor in a window nobody sees, for one drawing: Mermaid text becomes a diagram, a changed diagram gets
 * its picture. The window is sandboxed, without Node and without a preload, in a session of its own that serves the
 * plugin's files and nothing else: no network, no vault, no page of Drey.
 */
import { BrowserWindow, session, type Session } from 'electron';
import * as fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import type { PageAnswer, PageJob } from '../shared/drawing-job.js';

/** Not `persist:`: nothing of a drawing stays. */
const PARTITION = 'drawio-drawing';
const ORIGIN = 'plugin://drawio';
const PLUGIN_ROOT = path.join(__dirname, '..');

const PAGE =
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Drawing</title>' +
  '<script src="/mermaid.js"></script></head><body><script src="/page/draw.js"></script></body></html>';

/** As the policy of every plugin page (`electron/content-security-policy.ts`): its own files, no address beside them. */
const POLICY = [
  "default-src 'none'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data: blob:",
  "connect-src 'self' data: blob:",
  "frame-src 'self'",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join('; ');

const MIME: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.wasm': 'application/wasm',
};

/** The file behind an address of the page: draw.io's own, the page's script and Mermaid. Null for anything else. */
function fileOf(address: string): string | null {
  const { hostname, pathname } = new URL(address);
  const name = path.posix.normalize(decodeURIComponent(pathname));
  if (hostname !== 'drawio') {
    return null;
  }
  if (name === '/mermaid.js') {
    return createRequire(__filename).resolve('mermaid/dist/mermaid.min.js');
  }
  return name === '/page/draw.js' || (name.startsWith('/webapp/') && !name.includes('\\')) ? path.join(PLUGIN_ROOT, name) : null;
}

async function serve(request: Request): Promise<Response> {
  const headers = { 'Content-Security-Policy': POLICY };
  if (new URL(request.url).pathname === '/drawing') {
    return new Response(PAGE, { headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' } });
  }
  try {
    const file = fileOf(request.url);
    const bytes = file === null ? null : await fs.readFile(file);
    if (bytes !== null) {
      return new Response(new Uint8Array(bytes), { headers: { ...headers, 'Content-Type': MIME[path.extname(file!).toLowerCase()] ?? 'application/octet-stream' } });
    }
  } catch {
    // Not there: the same answer.
  }
  return new Response('Not found', { status: 404, headers });
}

/** Nobody listens there. A page can open connections the session is not asked about (WebRTC), and these go by the proxy. */
const NOWHERE = { mode: 'fixed_servers', proxyRules: 'http://127.0.0.1:9', proxyBypassRules: '<-loopback>' } as const;

let prepared: { readonly own: Session; readonly closed: Promise<void> } | null = null;

/** The session, and when its way out is closed: no page is loaded before. */
function drawingSession(): { readonly own: Session; readonly closed: Promise<void> } {
  if (prepared === null) {
    const own = session.fromPartition(PARTITION);
    own.protocol.handle('plugin', serve);
    own.webRequest.onBeforeRequest(({ url }, answer) => answer({ cancel: !(url.startsWith(`${ORIGIN}/`) || /^(data|blob):/.test(url)) }));
    own.setPermissionRequestHandler((_page, _permission, answer) => answer(false));
    own.setPermissionCheckHandler(() => false);
    own.on('will-download', (event) => event.preventDefault());
    prepared = { own, closed: own.setProxy(NOWHERE) };
  }
  return prepared;
}

/** One job in a window of its own, which is gone afterwards, also when `signal` ends the wait. */
export async function drawInWindow(job: PageJob, signal: AbortSignal): Promise<PageAnswer> {
  const { own, closed } = drawingSession();
  const window = new BrowserWindow({
    show: false,
    width: 1200,
    height: 800,
    skipTaskbar: true,
    webPreferences: { session: own, sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false, backgroundThrottling: false, spellcheck: false },
  });
  const { webContents } = window;
  webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  webContents.on('will-navigate', (event) => event.preventDefault());
  webContents.setAudioMuted(true);
  webContents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp');
  try {
    return await new Promise<PageAnswer>((resolve, reject) => {
      const stop = (): void => reject(new Error('the drawing took too long'));
      signal.addEventListener('abort', stop, { once: true });
      webContents.once('render-process-gone', () => reject(new Error('the drawing window ended')));
      window.once('closed', () => reject(new Error('the drawing window was closed')));
      void closed
        .then(() => window.loadURL(`${ORIGIN}/drawing`))
        .then(() => webContents.executeJavaScript(`window.dreyDraw(${JSON.stringify(job)})`, true) as Promise<PageAnswer>)
        .then(resolve, reject);
    });
  } finally {
    if (!window.isDestroyed()) {
      window.destroy();
    }
  }
}
