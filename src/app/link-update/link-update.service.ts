import { Injectable, inject, signal } from '@angular/core';
import { RenameLinksPreview, RenameLinksRequest } from '../../../shared/ipc-api';
import { NOTE_FILE } from '../../../shared/wikilinks';
import { ConfirmDialogService } from '../services/confirm-dialog.service';
import { EditorService, docKey } from '../services/editor.service';
import { SettingsService } from '../services/settings.service';
import { I18nService } from '../i18n';
import { VaultService } from '../vault';
import { RenameProgressLine } from './rename-progress-line';

/** How the rename dialog was answered. */
export type LinkUpdateChoice = 'update' | 'rename' | 'cancel';

/** The dialog's state: what is being renamed and what it would change. */
export interface PendingLinkUpdate {
  readonly fromRel: string;
  readonly toRel: string;
  readonly preview: RenameLinksPreview;
  resolve: (answer: { choice: LinkUpdateChoice; dontAskAgain: boolean }) => void;
}

/**
 * Renames / moves a vault entry and keeps what points at it intact
 * (milestone 59, ADR-0059): the links other notes hold to a renamed note,
 * and the attachments a moved note embeds. The Files panel routes every
 * rename and move through {@link rename}.
 *
 * Main plans and writes (`shared/link-rewrite/rewriter.ts`); this side decides
 * WHETHER -- Settings -> Vault's `updateLinksOnRename` (`ask` shows the
 * affected notes in `LinkUpdateDialog` first) -- and looks after the open
 * tabs: dirty notes are handed over as buffers and get the new links in the
 * text they hold when the rename is done, never on disk, clean ones re-read, and every tab under the renamed path
 * is re-keyed.
 */
@Injectable({ providedIn: 'root' })
export class LinkUpdateService {
  private readonly vault = inject(VaultService);
  private readonly editor = inject(EditorService);
  private readonly settings = inject(SettingsService);
  private readonly dialogs = inject(ConfirmDialogService);
  private readonly i18n = inject(I18nService);

  /** The rename awaiting an answer, if any (the dialog's `@if` gate). */
  readonly pending = signal<PendingLinkUpdate | null>(null);

  /** The quiet line of a rename that takes a while (req-792); the Files panel draws `progress.shown()`. */
  readonly progress = new RenameProgressLine();
  private opSeq = 0;

  constructor() {
    if (typeof window !== 'undefined' && typeof window.dreyApi?.onVaultRenameProgress === 'function') {
      window.dreyApi.onVaultRenameProgress((push) => this.progress.push(push));
    }
  }

  /** The notes of a vault whose tab holds unsaved changes, as buffers. */
  private dirtyNotes(vaultId: string): RenameLinksRequest['buffers'] {
    return this.editor
      .openDocs()
      .filter(
        (d) =>
          d.kind === 'text' &&
          d.vaultId === vaultId &&
          d.existsOnDisk &&
          d.bufferContent !== d.savedContent &&
          NOTE_FILE.test(d.path),
      )
      .map((d) => ({ path: d.path, content: d.bufferContent }));
  }

  /** The line's Cancel: honoured while the links are checked, never once writing began. */
  cancelRename(): void {
    const opId = this.progress.current();
    if (opId !== null && typeof window !== 'undefined' && window.dreyApi?.cancelVaultRename) {
      void window.dreyApi.cancelVaultRename(opId);
    }
  }

  /** Runs one main-side step under a fresh operation id, its line up while it runs. */
  private async watched<T>(run: (opId: string) => Promise<T>): Promise<T> {
    const opId = `rename-${++this.opSeq}`;
    this.progress.begin(opId);
    try {
      return await run(opId);
    } finally {
      this.progress.end();
    }
  }

  /**
   * Renames `fromRel` to `toRel` (possibly into another vault). Resolves to
   * the new vault-relative path, or `null` when the user cancelled. Errors
   * of the rename itself propagate.
   */
  async rename(
    fromVaultId: string,
    fromRel: string,
    toVaultId: string,
    toRel: string,
  ): Promise<string | null> {
    const mode = this.settings.config()?.vault.updateLinksOnRename ?? 'ask';
    if (mode === 'never') {
      return this.plainRename(fromVaultId, fromRel, toVaultId, toRel);
    }

    const request: RenameLinksRequest = {
      fromRel,
      toRel,
      fromVaultId,
      toVaultId,
      buffers: this.dirtyNotes(fromVaultId),
    };

    let preview: RenameLinksPreview;
    try {
      preview = await this.watched((opId) => this.vault.previewRename({ ...request, opId }));
    } catch {
      return (await this.renameUnchecked()) ? this.plainRename(fromVaultId, fromRel, toVaultId, toRel) : null;
    }
    if (preview.cancelled === true) {
      return null;
    }
    const taken = preview.taken ?? [];
    if (preview.files.length === 0 && preview.assets.length === 0 && taken.length === 0) {
      const next = await this.plainRename(fromVaultId, fromRel, toVaultId, toRel);
      this.tellLeft((preview.unread ?? []).map((path) => this.i18n.t('links.update.unread', { path })));
      return next;
    }

    if (mode === 'ask') {
      const answer = await new Promise<{ choice: LinkUpdateChoice; dontAskAgain: boolean }>(
        (resolve) => this.pending.set({ fromRel, toRel, preview, resolve }),
      );
      this.pending.set(null);
      if (answer.choice === 'cancel') {
        return null;
      }
      if (answer.dontAskAgain) {
        void this.settings.setUpdateLinksOnRename(answer.choice === 'update' ? 'always' : 'never');
      }
      if (answer.choice === 'rename') {
        return this.plainRename(fromVaultId, fromRel, toVaultId, toRel);
      }
    }

    // The dialog may have stayed open while a tab was edited: the apply
    // takes the tabs as they are now, so an unsaved note goes through its
    // tab, never under it on disk (D-161 review).
    const result = await this.watched((opId) =>
      this.vault.renameWithLinks({ ...request, buffers: this.dirtyNotes(fromVaultId), opId }),
    );
    if (result === null) {
      return null;
    }
    this.editor.retargetTabs(docKey(fromVaultId, fromRel), docKey(toVaultId, toRel));
    for (const asset of result.assets) {
      if (asset.kind === 'move') {
        this.editor.retargetTabs(docKey(fromVaultId, asset.from), docKey(toVaultId, asset.to));
      }
    }
    // The question has named the notes that could not be read and the taken places already.
    const told = new Set(mode === 'ask' ? (preview.unread ?? []) : []);
    const left = result.failed.filter(({ path }) => !told.has(path)).map(({ path, reason }) => `${path}: ${reason}`);
    for (const buffer of result.buffers) {
      if (!this.editor.relinkBuffer(docKey(fromVaultId, buffer.path), buffer.replacements)) {
        left.push(this.i18n.t('links.update.tab_closed', { path: buffer.path }));
      }
    }
    await this.editor.reloadFromVaultChange(fromVaultId, result.written);
    this.tellLeft(mode === 'ask' ? left : [...left, ...taken.map((asset) => this.i18n.t('links.update.taken_line', { ...asset }))]);
    return result.path;
  }

  /** The check itself failed: the owner decides whether to rename without it. */
  private renameUnchecked(): Promise<boolean> {
    return this.dialogs.confirm({
      title: this.i18n.t('links.update.unchecked_title'),
      message: this.i18n.t('links.update.unchecked'),
      confirmLabel: this.i18n.t('links.update.rename_anyway'),
    });
  }

  /** Names what a finished rename left as it was. */
  private tellLeft(lines: readonly string[]): void {
    if (lines.length > 0) {
      void this.dialogs.message({ title: this.i18n.t('links.update.left_title'), message: lines.join('\n') });
    }
  }

  /** The dialog's buttons. */
  answer(choice: LinkUpdateChoice, dontAskAgain: boolean): void {
    this.pending()?.resolve({ choice, dontAskAgain });
  }

  private async plainRename(
    fromVaultId: string,
    fromRel: string,
    toVaultId: string,
    toRel: string,
  ): Promise<string> {
    const next = await this.vault.renameEntry(fromRel, toRel, fromVaultId, toVaultId);
    this.editor.retargetTabs(docKey(fromVaultId, fromRel), docKey(toVaultId, toRel));
    return next;
  }
}
