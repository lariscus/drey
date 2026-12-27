/** What a window dictates: hands its sound to the recognizer and tells it the words. Nothing of either is kept or logged. */
import { MAX_HEARD, type HeardSound, type HeardWord, type ListenAnswer, type ListeningLanguage } from '../../shared/listening';
import type { Recognizer } from '../recognizer/recognizer';
import type { Recognition } from './recognition';

export interface ListeningServiceDeps {
  readonly recognition: Pick<Recognition, 'ready' | 'started' | 'refuse'>;
  readonly recognizer: Pick<Recognizer, 'begin' | 'hear' | 'finish'>;
  language(): Promise<ListeningLanguage>;
  tell(windowId: number, word: HeardWord): void;
}

/** The run a window started last, by the number the window gave it and by the recognizer's. */
interface Run {
  readonly id: number;
  readonly of: number;
}

export class ListeningService {
  private readonly runs = new Map<number, Run>();

  constructor(private readonly deps: ListeningServiceDeps) {}

  async listen(id: number, windowId: number): Promise<ListenAnswer> {
    const ready = await this.deps.recognition.ready();
    if (!('folder' in ready)) {
      return { kind: 'refused', fault: ready.fault?.kind ?? 'none' };
    }
    const language = await this.deps.language();
    const tell = (word: HeardWord): void => this.deps.tell(windowId, word);
    const of = this.deps.recognizer.begin(ready.folder, language, {
      ready: () => {
        this.deps.recognition.started();
        tell({ run: id, kind: 'ready' });
      },
      words: (text, heard) => tell({ run: id, kind: 'words', text, heard }),
      finished: (text) => tell({ run: id, kind: 'finished', text }),
      failed: (begun) => {
        if (!begun) {
          this.deps.recognition.refuse('blocked');
        }
        tell({ run: id, kind: 'failed', begun });
      },
    });
    this.runs.set(windowId, { id, of });
    return { kind: 'ok' };
  }

  hear({ run, samples }: HeardSound, windowId: number): void {
    const known = this.runs.get(windowId);
    if (known?.id === run) {
      this.deps.recognizer.hear(known.of, samples);
    }
  }

  finish(id: number, windowId: number): void {
    const known = this.runs.get(windowId);
    if (known?.id === id) {
      this.deps.recognizer.finish(known.of);
    }
  }
}

export function heardSound(payload: unknown): HeardSound | null {
  const { run, samples } = (payload ?? {}) as Partial<Record<keyof HeardSound, unknown>>;
  return typeof run === 'number' && samples instanceof Float32Array && samples.length <= MAX_HEARD ? { run, samples } : null;
}
