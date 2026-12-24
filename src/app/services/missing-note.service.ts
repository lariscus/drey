import { Injectable, inject } from '@angular/core';
import { unreadFolders } from '../../../shared/link-rewrite/vault-reading';
import { unreadNames } from '../../../shared/shown-indexes';
import { I18nService } from '../i18n';
import { VaultService } from '../vault';
import { ConfirmDialogService } from './confirm-dialog.service';

/** A note about to be made because no vault in `vaultIds` has one of that name. */
export interface MissingNote {
  /** The name or path that was looked for. */
  readonly target: string;
  readonly vaultIds: readonly string[];
}

/** Whether a note called `target` may lie in `folder`: a path names its folder, a bare name may be anywhere. */
function mayHold(folder: string, target: string): boolean {
  return !target.includes('/') || target.toLowerCase().startsWith(`${folder.toLowerCase()}/`);
}

/** Asks before a note is made whose name was not found while something could not be read: it may be there already. */
@Injectable({ providedIn: 'root' })
export class MissingNoteService {
  private readonly vault = inject(VaultService);
  private readonly dialogs = inject(ConfirmDialogService);
  private readonly i18n = inject(I18nService);

  /** The places that could not be read and may hold the note, by the names the owner knows. */
  unreadPlaces({ target, vaultIds }: MissingNote): string[] {
    const vaults = this.vault.vaults().filter(({ id }) => vaultIds.includes(id));
    return unreadNames(vaults, { unread: (id) => this.unreadOf(id, target.trim()) }, (count) => this.i18n.t('search.unread_more', { count }));
  }

  /** True when nothing is in doubt, or when the owner wants the note all the same. */
  async mayCreate(note: MissingNote): Promise<boolean> {
    const places = this.unreadPlaces(note);
    return (
      places.length === 0 ||
      this.dialogs.confirm({
        title: this.i18n.t('links.create_unsure_title'),
        message: this.i18n.t('links.create_unsure', { target: note.target, places: places.join(', ') }),
        confirmLabel: this.i18n.t('links.create_anyway'),
      })
    );
  }

  /** `''` stands for the vault itself. */
  private unreadOf(vaultId: string, target: string): readonly string[] {
    const tree = this.vault.trees()[vaultId];
    const isGone = tree?.length === 0 && this.vault.vaults().find(({ id }) => id === vaultId)?.exists === false;
    return tree !== undefined && !isGone && !this.vault.unreadVaults().has(vaultId) ? unreadFolders(tree).filter((folder) => mayHold(folder, target)) : [''];
  }
}
