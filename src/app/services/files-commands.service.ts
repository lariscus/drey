import { Injectable } from '@angular/core';
import type {
  FilesContextMenuItem,
  FilesContextMenuTarget,
  Unsubscribe,
} from '../../../shared/plugin-api/renderer';

/** One plugin's context-menu contribution callback (`api.files.registerContextMenuItems`). */
export type FilesContextMenuContributor = (
  target: FilesContextMenuTarget,
) => readonly FilesContextMenuItem[];

/**
 * Plugin-contributed rows for the Files-panel context menus (SDK 1.32):
 * sync callbacks, re-evaluated on every menu open over the
 * plugin's cached state so rows can be target-scoped (specific vaults or
 * folders). The panel appends the rows after its built-ins.
 */
@Injectable({ providedIn: 'root' })
export class FilesCommandsService {
  /** In registration order, which is the order of the rows. */
  private contributors: readonly { readonly contribute: FilesContextMenuContributor }[] = [];

  register(contributor: FilesContextMenuContributor): Unsubscribe {
    const entry = { contribute: contributor };
    this.contributors = [...this.contributors, entry];
    return () => {
      this.contributors = this.contributors.filter((one) => one !== entry);
    };
  }

  /**
   * All plugin rows for one menu open, registration order. Deliberately a
   * METHOD, not a computed: the callback form is re-evaluated per open. A
   * throwing contributor contributes nothing (same defensive stance as
   * `EditorContextMenuRegistry`) — one broken plugin must never blank the
   * whole menu.
   */
  itemsFor(target: FilesContextMenuTarget): readonly FilesContextMenuItem[] {
    const out: FilesContextMenuItem[] = [];
    for (const { contribute } of this.contributors) {
      try {
        out.push(...contribute(target));
      } catch {
        // a broken plugin contributes nothing this open
      }
    }
    return out;
  }
}
