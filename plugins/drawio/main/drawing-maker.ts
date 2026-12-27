import type { DrawingEngine, MadeDrawing } from '../../../shared/plugin-api';
import type { PageAnswer, PageJob } from '../shared/drawing-job.js';

/** What Mermaid itself takes at most. */
const MAX_SOURCE = 50_000;
/** A cold start of the editor takes a few seconds on a busy computer; a drawing never does. */
const LIMIT_MS = 30_000;

type Draw = (job: PageJob, signal: AbortSignal) => Promise<PageAnswer>;

function decoded(data: string): string {
  return Buffer.from(data.slice(data.indexOf(',') + 1), 'base64').toString('utf-8');
}

/** The font rules draw.io writes for a shape's `fontSource`: a picture that names a web address would ask for it wherever it is opened. */
function withoutWebFonts(svg: string): string {
  return svg.replace(/<style\b[^>]*>[^<]*<\/style>/g, (style) => (/@import|url\(\s*["']?\s*(?!data:|#)[^"'\s]/i.test(style) ? '' : style));
}

/** The engine behind `ctx.drawings`: one drawing at a time, each in a window of its own, with a limit. */
export class DrawingMaker implements DrawingEngine {
  private last: Promise<unknown> = Promise.resolve();
  private readonly closing = new AbortController();

  constructor(
    private readonly draw: Draw,
    private readonly hasEditor: () => boolean,
    private readonly limitMs = LIMIT_MS,
  ) {}

  async fromMermaid(source: string, signal?: AbortSignal): Promise<MadeDrawing> {
    if (source.length > MAX_SOURCE) {
      return { mistake: `the text is longer than ${MAX_SOURCE} characters` };
    }
    const answer = await this.inTurn({ kind: 'mermaid', source, format: 'svg' }, signal);
    if (answer.ok) {
      return { svg: withoutWebFonts(decoded(answer.data)) };
    }
    if (answer.reason === 'mermaid') {
      return { mistake: answer.detail ?? '' };
    }
    throw new Error('the editor drew no picture');
  }

  async picture(xml: string, format: 'svg' | 'png', signal?: AbortSignal): Promise<string> {
    const answer = await this.inTurn({ kind: 'render', xml, format }, signal);
    if (!answer.ok) {
      throw new Error('the editor drew no picture');
    }
    return format === 'png' ? answer.data : withoutWebFonts(decoded(answer.data));
  }

  /** Ends what runs and what waits. */
  close(): void {
    this.closing.abort();
  }

  private inTurn(job: PageJob, signal?: AbortSignal): Promise<PageAnswer> {
    const drawn = this.last.then(() => this.now(job, signal));
    this.last = drawn.catch(() => undefined);
    return drawn;
  }

  private now(job: PageJob, signal?: AbortSignal): Promise<PageAnswer> {
    if (!this.hasEditor()) {
      throw new Error('the diagram editor is not part of this build');
    }
    const ends = AbortSignal.any([this.closing.signal, AbortSignal.timeout(this.limitMs), ...(signal === undefined ? [] : [signal])]);
    if (ends.aborted) {
      throw new Error('the drawing was stopped');
    }
    return this.draw(job, ends);
  }
}
