import { Injectable, effect, inject, untracked } from '@angular/core';
import type { MetaBarAction, MetaBarItem } from '../../../shared/plugin-api/renderer';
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

  /**
   * SDK 1.112 (req-677): the document's one primary action as its bar draws it (*Release for
   * implementation*), whichever plugin set it; null when the bar shows none. `run` is the bar
   * button's own callback — a caller does exactly what the button does, by no other path.
   */
  primaryAction(vaultId: string | null, path: string): MetaBarAction | null {
    for (const item of this.itemsFor(vaultId, path)) {
      const button = item.button;
      if (button !== undefined && button.primary === true && button.disabledKey === undefined) {
        return { labelKey: button.labelKey, ...(item.params !== undefined ? { params: item.params } : {}), run: () => button.run() };
      }
    }
    return null;
  }
}
