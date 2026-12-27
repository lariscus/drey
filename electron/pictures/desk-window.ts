import { app, BrowserWindow, session, type Session, type WebContents } from 'electron';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { CSP_HEADER } from '../content-security-policy';
import { DESK_HOST, type DeskCall, type DeskReply, type DeskWindow, type Drawn, type DrawnPages } from './desk-page';

// WebAssembly: the decoders a scanned PDF needs (`pdf.worker.js`). No other code is made from text.
const PAGE_POLICY = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

const SCRIPT = 'text/javascript; charset=utf-8';
const DECODER = 'application/wasm';
/** Every file the page may have, by its name under the desk's folder. */
const TYPES: Readonly<Record<string, string>> = {
  'index.html': 'text/html; charset=utf-8',
  'page.js': SCRIPT,
  'pdf.js': SCRIPT,
  'pdf.worker.js': SCRIPT,
  'wasm/jbig2.wasm': DECODER,
  'wasm/openjpeg.wasm': DECODER,
  'wasm/qcms_bg.wasm': DECODER,
};
/** The tables of characters and the fonts a PDF may name without bringing them. */
const TABLE = /^(?:cmaps\/[\w-]+\.bcmap|fonts\/\w+\.pfb)$/;
const typeOf = (name: string): string | undefined => TYPES[name] ?? (TABLE.test(name) ? 'application/octet-stream' : undefined);

/** Nobody listens there. A page can open connections the session is not asked about (WebRTC), and these go by the proxy. */
const NOWHERE = { mode: 'fixed_servers', proxyRules: 'http://127.0.0.1:9', proxyBypassRules: '<-loopback>' } as const;

/** What the window may take, in KB; one that takes more is closed. It has about 100 MB before a file is opened. */
const MOST_MEMORY = 1536 * 1024;
const LOOK_MS = 50;

/** Closes the window of a file that unpacks to more than {@link MOST_MEMORY}; the return value ends the watch. */
function watchMemory(contents: WebContents, close: () => void): () => void {
  const pid = contents.getOSProcessId();
  const clock = setInterval(() => {
    const memory = app.getAppMetrics().find((one) => one.pid === pid)?.memory;
    if ((memory?.privateBytes ?? memory?.workingSetSize ?? 0) > MOST_MEMORY) {
      close();
    }
  }, LOOK_MS);
  return () => clearInterval(clock);
}

/** The session of a window; `ready`: it reaches no address any more. */
interface DeskAccess {
  readonly session: Session;
  readonly ready: Promise<unknown>;
}

/** The answers of the desk's own origin: its page, and the one file it is open for. */
class DeskSession {
  private made: DeskAccess | null = null;
  private file: Uint8Array = new Uint8Array();

  constructor(private readonly folder: string) {}

  /** The session, with `file` at `/file`: in memory, without network and without rights. */
  open(file: Uint8Array): DeskAccess {
    this.file = file;
    this.made ??= this.make();
    return this.made;
  }

  /** Nothing of the file stays. */
  close(): void {
    this.file = new Uint8Array();
  }

  private make(): DeskAccess {
    const own = session.fromPartition(DESK_HOST, { cache: false });
    own.setPermissionRequestHandler((_contents, _permission, answer) => answer(false));
    own.setPermissionCheckHandler(() => false);
    own.webRequest.onBeforeRequest(({ url }, answer) => answer({ cancel: !url.startsWith(`app://${DESK_HOST}/`) }));
    own.protocol.handle('app', ({ url }) => this.answer(new URL(url).pathname.slice(1)));
    return { session: own, ready: own.setProxy(NOWHERE) };
  }

  private async answer(name: string): Promise<Response> {
    const headers = { [CSP_HEADER]: PAGE_POLICY, 'Cache-Control': 'no-store' };
    if (name === 'file') {
      return new Response(new Uint8Array(this.file), { headers });
    }
    const type = typeOf(name);
    return type === undefined ? new Response('Not found', { status: 404 }) : new Response(new Uint8Array(await fs.readFile(path.join(this.folder, name))), { headers: { ...headers, 'Content-Type': type } });
  }
}

const isDrawn = (value: unknown): value is Drawn => {
  const { width, height, base64, png } = (value ?? {}) as Partial<Drawn>;
  return Number.isInteger(width) && Number.isInteger(height) && (png === undefined || png === true) && typeof base64 === 'string' && /^[A-Za-z0-9+/]+={0,2}$/.test(base64);
};

/** What the page answered, as far as it is what it should be: a hostile file may have taken the page. */
function checked(value: unknown): DeskReply {
  const { count, pages, stopped } = (value ?? {}) as Partial<DrawnPages>;
  const pictures = Array.isArray(pages) ? pages : [value];
  if (!pictures.every(isDrawn) || !(count === undefined || Number.isInteger(count)) || !(stopped === undefined || stopped === 'too-large' || stopped === 'incomplete')) {
    return { kind: 'refused' };
  }
  return { kind: 'drawn', drawn: { count: count ?? 1, pictures, ...(stopped === undefined ? {} : { stopped }) } };
}

/**
 * Opens the desk's window: never shown, sandboxed, without Node and without a bridge (ADR-0001). `folder`: where its page lies.
 * One window at a time: the session serves one file.
 */
export function deskWindows(folder: string): (file: Uint8Array) => DeskWindow {
  const desk = new DeskSession(folder);
  return (file) => {
    const { session: own, ready } = desk.open(file);
    const window = new BrowserWindow({
      show: false,
      skipTaskbar: true,
      webPreferences: { session: own, contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false, backgroundThrottling: false },
    });
    window.webContents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp');
    window.webContents.on('will-navigate', (event) => event.preventDefault());
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    const gone = new Promise<DeskReply>((resolve) => {
      window.webContents.once('render-process-gone', () => resolve({ kind: 'gone' }));
      window.once('closed', () => resolve({ kind: 'gone' }));
    });
    const loaded = ready.then(() => window.loadURL(`app://${DESK_HOST}/index.html`));
    let unwatch: () => void = () => undefined;
    const close = (): void => {
      unwatch();
      desk.close();
      if (!window.isDestroyed()) {
        window.destroy();
      }
    };
    const run = async ({ name, args }: DeskCall): Promise<DeskReply> => {
      await loaded;
      unwatch = watchMemory(window.webContents, close);
      const answer: unknown = await window.webContents.executeJavaScript(`desk.${name}(...${JSON.stringify(args)})`);
      return checked(answer);
    };
    return {
      ask: (call) => Promise.race([run(call).catch((): DeskReply => ({ kind: 'refused' })), gone]),
      close,
    };
  };
}
