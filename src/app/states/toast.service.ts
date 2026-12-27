import { Injectable, signal } from '@angular/core';

/** What a toast offers: one button that runs once and closes it (Undo, Open, Shape with …). */
export interface ToastAction {
  readonly label: string;
  readonly run: () => void;
}

export interface ToastSpec {
  readonly text: string;
  readonly action?: ToastAction;
  /** D-211: `error` — a refusal or a failure, drawn as an alert; absent = a finished step (the check). */
  readonly kind?: 'done' | 'error';
  /** Drawn quietly instead of the check. */
  readonly icon?: string;
}

export interface ToastEntry extends ToastSpec {
  readonly id: number;
}

/** How long a toast stays; one with a button stays longer so the button can be reached. */
export const TOAST_MS = 6000;
export const TOAST_WITH_ACTION_MS = 8000;
/** D-211: a refusal says what to correct, so it stays long enough to be read. */
export const TOAST_ERROR_MS = 10000;

function toastMs(spec: ToastSpec): number {
  if (spec.kind === 'error') {
    return TOAST_ERROR_MS;
  }
  return spec.action ? TOAST_WITH_ACTION_MS : TOAST_MS;
}

/**
 * The one toast of the app (req-413, board *Polish* 2): a finished step that
 * leaves nothing to decide. One at a time — a new toast replaces the one up —
 * gone after a few seconds or on Escape. A dialog is for what needs a decision;
 * this is for what does not, with *Undo* where the step can be undone.
 */
@Injectable({ providedIn: 'root' })
export class ToastService {
  readonly current = signal<ToastEntry | null>(null);

  private nextId = 1;
  private timer: ReturnType<typeof setTimeout> | null = null;

  /** Shows `spec`; returns a function that closes exactly this toast. */
  show(spec: ToastSpec): () => void {
    const id = this.nextId++;
    this.clearTimer();
    this.current.set({ ...spec, id });
    this.timer = setTimeout(() => this.close(id), toastMs(spec));
    return () => this.close(id);
  }

  /** Closes the toast `id` — or whichever is up when `id` is left out. */
  close(id?: number): void {
    const entry = this.current();
    if (entry === null || (id !== undefined && entry.id !== id)) {
      return;
    }
    this.clearTimer();
    this.current.set(null);
  }

  /** The button: closes first, then runs once. */
  runAction(): void {
    const entry = this.current();
    if (entry === null) {
      return;
    }
    this.close(entry.id);
    entry.action?.run();
  }

  private clearTimer(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }
}
