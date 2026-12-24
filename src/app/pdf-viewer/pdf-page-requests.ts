import { Injectable, effect, inject, signal, untracked } from '@angular/core';
import { OpenDocsStore } from '../services/open-docs.store';

/** A page a link asked a PDF's tab to show; `id` tells two asks for the same page apart. */
export interface PdfPageRequest {
  readonly id: number;
  readonly page: number;
}

/**
 * The pages asked for, by tab key: a tab shows its own, also one that is mounted only afterwards.
 * A request ends with its tab, so a file opened again without a page starts at the beginning.
 */
@Injectable({ providedIn: 'root' })
export class PdfPageRequests {
  private readonly requests = signal<ReadonlyMap<string, PdfPageRequest>>(new Map());
  private readonly tabs = inject(OpenDocsStore);
  private last = 0;

  constructor() {
    effect(() => {
      const open = new Set(this.tabs.docs().map((doc) => doc.key));
      untracked(() => this.forgetAllBut(open));
    });
  }

  show(key: string, page: number): void {
    const request = { id: ++this.last, page };
    this.requests.update((all) => new Map(all).set(key, request));
  }

  private forgetAllBut(open: ReadonlySet<string>): void {
    if ([...this.requests().keys()].some((key) => !open.has(key))) {
      this.requests.update((all) => new Map([...all].filter(([key]) => open.has(key))));
    }
  }

  of(key: string): PdfPageRequest | null {
    return this.requests().get(key) ?? null;
  }
}
