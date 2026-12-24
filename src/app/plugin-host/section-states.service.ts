import { Injectable, effect, inject, untracked } from '@angular/core';
import type { SectionState } from '../../../shared/plugin-api/renderer';
import { OpenDocsStore } from '../services/open-docs.store';
import { PerDocPluginStore } from './per-doc-plugin-store';

/**
 * The section-state seam (SDK 1.69): plugins hand in the chips of a
 * document's sections (`api.ui.setSectionStates`), the Outline reads one
 * merged list (`api.ui.sectionStates`). The base knows only that a section
 * has a chip with a label key and a tone. Merge rule: for one section the
 * plugin that first set states for the document is overridden by a later
 * one. A document's states go when its tab closes.
 */
@Injectable({ providedIn: 'root' })
export class SectionStatesService {
  private readonly store = new PerDocPluginStore<readonly SectionState[]>();
  private readonly docs = inject(OpenDocsStore);

  constructor() {
    effect(() => {
      const open = new Set(this.docs.docs().map((doc) => doc.key));
      untracked(() => this.store.retainOnly((key) => open.has(key)));
    });
  }

  set(owner: string, vaultId: string, path: string, states: readonly SectionState[] | null): void {
    this.store.set(owner, vaultId, path, states === null || states.length === 0 ? null : [...states]);
  }

  clear(owner: string): void {
    this.store.clear(owner);
  }

  /** The merged states of one document. */
  statesFor(vaultId: string, path: string): readonly SectionState[] {
    const merged = new Map<string, SectionState>();
    for (const { value } of this.store.entriesFor(vaultId, path)) {
      for (const state of value) {
        merged.set(`${state.title}\u0000${state.occurrence}`, state);
      }
    }
    return [...merged.values()];
  }

  onChange(listener: () => void): () => void {
    return this.store.onChange(listener);
  }
}
