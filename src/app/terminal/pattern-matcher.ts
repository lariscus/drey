import type { FindQuery, Span } from '../../../shared/terminal/find-text';

export interface PatternRequest {
  readonly texts: readonly string[];
  readonly query: FindQuery;
  readonly most: number;
}

/** So long a pattern may take for one request; an ordinary one takes milliseconds. */
const LONGEST_MS = 1500;

type Answer = Span[][] | 'slow';

const startWorker = (): Worker => new Worker(new URL('./pattern.worker', import.meta.url), { type: 'module' });

/** Matches patterns in a worker, which alone can be stopped while a pattern runs. */
export class PatternMatcher {
  private worker: Worker | null = null;
  private ready = false;
  private settle: ((answer: Answer) => void) | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly start: () => Worker = startWorker) {}

  /** A request that still runs is given up. `slow` when the pattern took too long. */
  async match(request: PatternRequest): Promise<Answer> {
    if (this.settle !== null) {
      this.stop();
    }
    const worker = (this.worker ??= this.launch());
    return new Promise((resolve) => {
      this.settle = resolve;
      worker.postMessage(request);
      if (this.ready) {
        this.limit();
      }
    });
  }

  stop(): void {
    this.worker?.terminate();
    this.worker = null;
    this.ready = false;
    this.answer('slow');
  }

  private launch(): Worker {
    const worker = this.start();
    worker.onmessage = ({ data }: MessageEvent<Span[][] | 'ready'>) => {
      if (data === 'ready') {
        this.ready = true;
        this.limit();
      } else {
        this.answer(data);
      }
    };
    worker.onerror = (event) => {
      console.error('[terminal] the worker for patterns failed', event.message);
      this.stop();
    };
    return worker;
  }

  /** Runs from the moment the worker works, not while it loads. */
  private limit(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.stop(), LONGEST_MS);
  }

  private answer(answer: Answer): void {
    clearTimeout(this.timer);
    const settle = this.settle;
    this.settle = null;
    settle?.(answer);
  }
}
