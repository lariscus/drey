import { Injectable, signal } from '@angular/core';
import type { ActionResultKind } from '../../../shared/llm';

/**
 * One change awaiting the user's yes/no, for the shared confirmation
 * dialog. `previewStyle` picks the view: `'localized'` -> inline line diff
 * of the affected lines; `'document'` -> side-by-side before/after.
 */
export interface ConfirmationRequest {
  title: string;
  /** Sub-line under the title, e.g. "Add tags: #foo, #bar". */
  summary?: string;
  /** A small tag beside the title — the Private mark of ADR-0141 rule 3. */
  tag?: string;
  /** Why he is asked, where the change itself does not say it. */
  reason?: string;
  previewStyle: ActionResultKind;
  before: string;
  after: string;
}

/**
 * The single confirmation mechanism for a proposed rewrite --
 * one dialog, no parallel implementations. `request()` shows the dialog and resolves to
 * the user's choice; callers `await` it and apply the change (or not).
 * Requests are handled one at a time: a caller with several just awaits
 * them in a loop.
 */
@Injectable({ providedIn: 'root' })
export class ConfirmationService {
  private readonly _pending = signal<ConfirmationRequest | null>(null);
  readonly pending = this._pending.asReadonly();

  private resolver: ((confirmed: boolean) => void) | null = null;

  request(req: ConfirmationRequest): Promise<boolean> {
    // An earlier unresolved request should never be silently dropped.
    this.resolver?.(false);
    this._pending.set(req);
    return new Promise<boolean>((resolve) => {
      this.resolver = resolve;
    });
  }

  /** Accept. */
  confirm(): void {
    this.settle(true);
  }

  cancel(): void {
    this.settle(false);
  }

  private settle(confirmed: boolean): void {
    this._pending.set(null);
    const resolve = this.resolver;
    this.resolver = null;
    resolve?.(confirmed);
  }
}
