import { Injectable, effect, inject, untracked } from '@angular/core';
import type { MetaBarItem } from '../../../shared/plugin-api/renderer';
import { OpenDocsStore } from '../services/open-docs.store';
import { PerDocPluginStore } from './per-doc-plugin-store';

/**
 * The meta-bar seam (SDK 1.69): a plugin hands in one line with at most one
 * button per document (`api.editor.setMetaBarItem`); the editor's meta bar
 * draws it with its own classes. Each plugin has its own line, in the order
 * the plugins first set one. A document's lines go when its tab closes.
 */
@Injectable({ providedIn: 'root' })
export class MetaBarItemsService {
  private readonly store = new PerDocPluginStore<MetaBarItem>();
  private readonly docs = inject(OpenDocsStore);

  constructor() {
    effect(() => {
      const open = new Set(this.docs.docs().map((doc) => doc.key));
      untracked(() => this.store.retainOnly((key) => open.has(key)));
    });
  }

  set(owner: string, vaultId: string, path: string, item: MetaBarItem | null): void {
    this.store.set(owner, vaultId, path, item);
  }

  clear(owner: string): void {
    this.store.clear(owner);
  }

  /** Reads the store's revision, so a computed that calls it follows every change. */
  itemsFor(vaultId: string | null, path: string): readonly MetaBarItem[] {
    this.store.revision();
    return vaultId === null ? [] : this.store.entriesFor(vaultId, path).map((entry) => entry.value);
  }
}
