import { Injectable } from '@angular/core';
import type { BranchTitleSource, RepositoryRef } from '../../../shared/plugin-api/files-root';
import type { Unsubscribe } from '../../../shared/plugin-api/renderer';

/**
 * What plugins say a branch is about (`files.registerBranchTitles`, SDK 1.224), for the plugin that lists branches:
 * neither knows the other. Asked anew for every list; a source that fails says nothing.
 */
@Injectable({ providedIn: 'root' })
export class BranchTitlesService {
  private sources: readonly { readonly titles: BranchTitleSource }[] = [];

  register(titles: BranchTitleSource): Unsubscribe {
    const entry = { titles };
    this.sources = [...this.sources, entry];
    return () => {
      this.sources = this.sources.filter((one) => one !== entry);
    };
  }

  /** The titles by branch; of two for one branch the one registered first stands. */
  of(repo: RepositoryRef): ReadonlyMap<string, string> {
    const out = new Map<string, string>();
    for (const { titles } of this.sources) {
      try {
        for (const [branch, title] of Object.entries(titles(repo))) {
          if (title.trim() !== '' && !out.has(branch)) {
            out.set(branch, title.trim());
          }
        }
      } catch {
        // a broken plugin says nothing
      }
    }
    return out;
  }
}
