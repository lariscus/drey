/**
 * The page of the hidden window (`main/drawing-window.ts`): it holds the draw.io editor in a frame and asks it, over the
 * JSON embed protocol, for a drawing from Mermaid text or for the picture of a diagram. The window calls
 * `window.dreyDraw`; the page has no way back into Drey beside the answer.
 */
import type { PageAnswer, PageJob } from '../shared/drawing-job';

interface MermaidGlobal {
  initialize(config: Record<string, unknown>): void;
  parse(source: string): Promise<unknown>;
}

declare global {
  interface Window {
    dreyDraw?: (job: PageJob) => Promise<PageAnswer>;
    mermaid?: MermaidGlobal;
  }
}

type Said = Readonly<Record<string, unknown>>;

/** Same protocol switches as a diagram tab (`renderer/embed-session.ts`), always on a light page. */
const EDITOR = 'webapp/index.html?embed=1&proto=json&spin=1&offline=1&stealth=1&lang=en&libraries=0&noSaveBtn=1&noExitBtn=1&saveAndExit=0&modified=0&dark=0';

class EditorFrame {
  private readonly frame = document.createElement('iframe');
  private readonly waiting = new Map<string, (said: Said) => void>();

  open(): Promise<Said> {
    window.addEventListener('message', (event) => {
      if (event.source === this.frame.contentWindow && event.origin === window.origin && typeof event.data === 'string') {
        this.heard(event.data);
      }
    });
    this.frame.style.cssText = 'border:0;width:1100px;height:700px';
    this.frame.src = EDITOR;
    const ready = this.next('init');
    document.body.append(this.frame);
    return ready;
  }

  /** Sends one message and waits for the event that answers it; the window that asked holds the time limit. */
  ask(message: Said, answer: string): Promise<Said> {
    const heard = this.next(answer);
    this.frame.contentWindow?.postMessage(JSON.stringify(message), window.origin);
    return heard;
  }

  private next(event: string): Promise<Said> {
    return new Promise((resolve) => this.waiting.set(event, resolve));
  }

  private heard(raw: string): void {
    let said: Said;
    try {
      said = JSON.parse(raw) as Said;
    } catch {
      return;
    }
    const event = String(said['event']);
    const resolve = this.waiting.get(event);
    this.waiting.delete(event);
    resolve?.(said);
  }
}

/** The first line of what Mermaid says of a text it cannot read; null when it can. draw.io itself says nothing. */
async function mermaidError(source: string): Promise<string | null> {
  const { mermaid } = window;
  if (mermaid === undefined) {
    return 'the Mermaid reader is missing';
  }
  mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', suppressErrorRendering: true });
  try {
    await mermaid.parse(source);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

window.dreyDraw = async (job) => {
  if (job.kind === 'mermaid') {
    const wrong = await mermaidError(job.source);
    if (wrong !== null) {
      return { ok: false, reason: 'mermaid', detail: wrong };
    }
  }
  const editor = new EditorFrame();
  await editor.open();
  const load = job.kind === 'mermaid' ? { descriptor: { format: 'mermaid', data: job.source } } : { xml: job.xml };
  const loaded = await editor.ask({ action: 'load', autosave: 1, ...load }, 'load');
  const drawn = await editor.ask({ action: 'export', format: job.format === 'png' ? 'xmlpng' : 'xmlsvg' }, 'export');
  return typeof drawn['data'] === 'string'
    ? { ok: true, data: drawn['data'], xml: typeof loaded['xml'] === 'string' ? loaded['xml'] : '' }
    : { ok: false, reason: 'no-picture' };
};
