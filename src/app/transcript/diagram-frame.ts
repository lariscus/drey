import type { MermaidConfig } from 'mermaid';
import type { DiagramRender } from './transcript-diagram';

/**
 * Draws an answer's Mermaid source in a page of its own (`public/diagram-frame.html`): sandboxed, without a way back
 * into the app, and under a policy that lets no address load. Mermaid loads a node's picture or a stylesheet while it
 * draws, so where it draws is what keeps the address unread; how the source writes it does not matter. The frame
 * stands beside the window, as wide as the page, so labels are measured as they are painted.
 */
export const DIAGRAM_FRAME = 'diagram-frame.html';
const READY_MS = 15_000;
/** A last way out of a drawing that never ends, far above what a large one takes. Counted from when it begins. */
export const DRAW_LIMIT_MS = 60_000;

type FrameAnswer = { readonly id: number; readonly svg?: string; readonly error?: string; readonly remote: boolean };

/** The drawing, `remote` when the source wanted an address, or the error. */
export function frameResult(answer: FrameAnswer): DiagramRender {
  if (answer.remote) {
    return { remote: true };
  }
  return answer.svg !== undefined ? { svg: answer.svg } : { error: answer.error ?? '' };
}

/** One page that draws, until it is closed. */
class DrawingPage {
  private readonly frame = document.createElement('iframe');
  private port: MessagePort | null = null;
  /** Loaded again: what it drew is lost, and it answers nothing more. */
  dead = false;
  /** The last wait ended by its limit. */
  overran = false;
  private heard: (said: FrameAnswer) => void = () => undefined;
  private fail: (why: Error) => void = () => undefined;

  /** Resolves once the page can draw; rejects when it does not come up. */
  open(): Promise<void> {
    const { frame } = this;
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.setAttribute('aria-hidden', 'true');
    frame.tabIndex = -1;
    frame.style.cssText = 'position:fixed;left:-20000px;top:0;height:100vh;border:0;visibility:hidden;pointer-events:none';
    frame.src = new URL(DIAGRAM_FRAME, document.baseURI).href;
    return this.within(READY_MS, (ready) => {
      frame.addEventListener('load', () => (this.port === null ? this.connect(ready) : this.die()));
      document.body.append(frame);
    });
  }

  /** One drawing; the page is asked for the next one only when this has ended. */
  draw(job: { readonly id: number; readonly source: string; readonly config: MermaidConfig }): Promise<FrameAnswer> {
    this.frame.style.setProperty('width', `${document.documentElement.clientWidth}px`);
    return this.within(DRAW_LIMIT_MS, (drawn) => {
      this.heard = drawn;
      this.port?.postMessage(job);
    });
  }

  private die(): void {
    this.dead = true;
    this.fail(new Error());
  }

  close(): void {
    this.port?.close();
    this.frame.remove();
  }

  private connect(ready: () => void): void {
    const { port1, port2 } = new MessageChannel();
    this.port = port1;
    port1.onmessage = ({ data }: MessageEvent<FrameAnswer | { readonly ready: boolean }>) => {
      if (!('ready' in data)) {
        this.heard(data);
      } else if (data.ready) {
        ready();
      } else {
        this.fail(new Error());
      }
    };
    // The sandboxed page has no origin to name; only this frame's window gets the port.
    this.frame.contentWindow?.postMessage('draw', '*', [port2]);
  }

  /** `begin` ends by its callback, by {@link fail}, or by the limit: a page that crashed says nothing. */
  private within<T>(limitMs: number, begin: (done: (value: T) => void) => void): Promise<T> {
    let limit: ReturnType<typeof setTimeout> | undefined;
    return new Promise<T>((resolve, reject) => {
      this.fail = reject;
      limit = setTimeout(() => {
        this.overran = true;
        reject(new Error());
      }, limitMs);
      begin(resolve);
    }).finally(() => clearTimeout(limit));
  }
}

export class DiagramFrame {
  private page: DrawingPage | null = null;
  private last: Promise<unknown> = Promise.resolve();
  private seq = 0;
  /** Sources that ran into the limit: an answer that is written anew does not wait for them again. */
  private readonly endless = new Set<string>();

  /**
   * One after the other. Never throws: a page that fails is an error like a source that does not parse, with nothing to add.
   * `near`: the block it is for; one that was in the page and is not any more by its turn is skipped.
   */
  draw(source: string, config: MermaidConfig, near?: HTMLElement): Promise<DiagramRender> {
    let shown = false;
    void Promise.resolve().then(() => (shown = near?.isConnected === true)); // it joins the page once the answer is built
    const drawn = this.last.then(() => (this.endless.has(source) || (shown && near?.isConnected === false) ? { error: '' } : this.drawNow(source, config)));
    this.last = drawn;
    return drawn;
  }

  private async drawNow(source: string, config: MermaidConfig): Promise<DiagramRender> {
    if (this.page?.dead === true) {
      this.close();
    }
    let ready = this.page !== null;
    try {
      if (this.page === null) {
        this.page = new DrawingPage();
        await this.page.open();
        ready = true;
      }
      return frameResult(await this.page.draw({ id: ++this.seq, source, config }));
    } catch {
      if (ready && this.page?.overran === true) {
        this.endless.add(source);
      }
      this.close(); // the next diagram is drawn in a new one
      return { error: '' };
    }
  }

  private close(): void {
    this.page?.close();
    this.page = null;
  }
}
