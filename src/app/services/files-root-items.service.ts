import { Injectable, signal } from '@angular/core';
import type { FilesRootItem } from '../../../shared/plugin-api/files-root';

type ItemsOfPlugin = ReadonlyMap<string, FilesRootItem>;

/** What plugins put on the rows of the folders in Files (`files.setRootItem`, SDK 1.224). One item per row: the first plugin's. */
@Injectable({ providedIn: 'root' })
export class FilesRootItemsService {
  private readonly byPlugin = signal<ReadonlyMap<string, ItemsOfPlugin>>(new Map());

  set(pluginId: string, vaultId: string, item: FilesRootItem | null): void {
    this.byPlugin.update((all) => {
      const own = new Map(all.get(pluginId) ?? []);
      if (item === null) {
        own.delete(vaultId);
      } else {
        own.set(vaultId, item);
      }
      return new Map(all).set(pluginId, own);
    });
  }

  clear(pluginId: string): void {
    if (this.byPlugin().has(pluginId)) {
      this.byPlugin.update((all) => new Map([...all].filter(([id]) => id !== pluginId)));
    }
  }

  of(vaultId: string): FilesRootItem | null {
    for (const items of this.byPlugin().values()) {
      const item = items.get(vaultId);
      if (item !== undefined) {
        return item;
      }
    }
    return null;
  }
}
