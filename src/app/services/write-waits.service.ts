import { Injectable, computed, inject, signal } from '@angular/core';
import type { MessageKey } from '../../../shared/i18n';
import { I18nService } from '../i18n';
import { ConfirmDialogService } from './confirm-dialog.service';

/** How long one write may take before whoever waits for it hears of it. */
const SLOW_WRITE_MS = 10_000;
const LOOK_EVERY_MS = 1000;

/** The question about a write that takes long; `message` is given `{what}`. */
export interface WaitQuestion {
  readonly title: MessageKey;
  readonly message: MessageKey;
  readonly go: MessageKey;
}

/** `done`: what was waited for ended. `leave`: the owner goes on without it. `stay`: he gave up what he was about to do. */
export type Waited = 'done' | 'leave' | 'stay';

interface RunningWrite {
  readonly what: string;
  readonly since: number;
}

/**
 * The writes under way, and the question when Quit or a workspace switch waits for one too long: a network drive that
 * is gone may never answer. Nothing goes on by itself, and the question closes when the write ends after all.
 */
@Injectable({ providedIn: 'root' })
export class WriteWaits {
  private readonly i18n = inject(I18nService);
  private readonly dialogs = inject(ConfirmDialogService);
  private readonly running = new Set<RunningWrite>();
  private readonly questions = signal(0);
  /** The question is on screen; another dialog that waits for the same write gives way to it. */
  readonly asking = computed(() => this.questions() > 0);

  /** `work` writes `what` (a note's path, the name of a command). */
  during<T>(what: string, work: Promise<T>): Promise<T> {
    const write: RunningWrite = { what, since: Date.now() };
    this.running.add(write);
    const over = (): void => void this.running.delete(write);
    work.then(over, over);
    return work;
  }

  /** Waits for `work`, however long it takes, unless the owner says otherwise. A failure of `work` counts as its end. */
  async orAsk(work: Promise<unknown>, question: WaitQuestion): Promise<Waited> {
    const ended = work.then(() => undefined, () => undefined);
    const over = ended.then(() => 'done' as const);
    if ((await Promise.race([over, this.slowWrite(ended)])) === 'done') {
      return 'done';
    }
    this.questions.update((count) => count + 1);
    try {
      return await Promise.race([over, this.ask(question, ended)]);
    } finally {
      this.questions.update((count) => count - 1);
    }
  }

  private async ask({ title, message, go }: WaitQuestion, ended: Promise<void>): Promise<Waited> {
    const what = [...new Set(this.slow().map((write) => write.what))].join(', ');
    const leave = await this.dialogs.confirm({ title: this.i18n.t(title), message: this.i18n.t(message, { what }), confirmLabel: this.i18n.t(go), danger: true, unasked: true }, ended);
    return leave ? 'leave' : 'stay';
  }

  private slow(): RunningWrite[] {
    return [...this.running].filter(({ since }) => Date.now() - since >= SLOW_WRITE_MS);
  }

  /** Resolves once a write is slow; never when `ended` comes first. */
  private slowWrite(ended: Promise<void>): Promise<'slow'> {
    return new Promise((resolve) => {
      const timer = setInterval(() => {
        if (this.slow().length > 0) {
          clearInterval(timer);
          resolve('slow');
        }
      }, LOOK_EVERY_MS);
      void ended.then(() => clearInterval(timer));
    });
  }
}
