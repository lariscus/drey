import { Injectable, effect, inject, untracked } from '@angular/core';
import type { MetaBarMenu } from '../../../shared/plugin-api/renderer';
import { OpenDocsStore } from '../services/open-docs.store';
import { PerDocPluginStore } from './per-doc-plugin-store';

/** The menus plugins hang into a document's head (SDK 1.245, `api.editor.setMetaBarMenu`), one per plugin; they go with its tab. */
@Injectable({ providedIn: 'root' })
export class MetaBarMenusService {
  private readonly store = new PerDocPluginStore<MetaBarMenu>();
  private readonly docs = inject(OpenDocsStore);

  constructor() {
    effect(() => {
      const open = new Set(this.docs.docs().map((doc) => doc.key));
      untracked(() => this.store.retainOnly((key) => open.has(key)));
    });
  }

  set(owner: string, vaultId: string, path: string, menu: MetaBarMenu | null): void {
    this.store.set(owner, vaultId, path, menu);
  }

  clear(owner: string): void {
    this.store.clear(owner);
  }

  /** Reads the store's revision, so a computed that calls it follows every change. */
  menusFor(vaultId: string | null, path: string): readonly { readonly owner: string; readonly value: MetaBarMenu }[] {
    this.store.revision();
    return vaultId === null ? [] : this.store.entriesFor(vaultId, path);
  }
}
