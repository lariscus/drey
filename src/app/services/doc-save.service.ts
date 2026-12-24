import { Injectable, inject } from '@angular/core';
import type { DreyApi, NoteSaveConflict } from '../../../shared/ipc-api';
import { ConflictService, mergeTyped } from '../conflict';
import { VaultService } from '../vault';
import { DocDiskSyncService } from './doc-disk-sync.service';
import { OpenDoc, docKey, isDirty, splitEol } from './open-doc';
import { OpenDocsStore } from './open-docs.store';
import { WriteWaits } from './write-waits.service';
import { writeSettled, type SettleConflict, type WriteAttempt } from './settled-write';

/** What both saves answer: the text as written and its time, or the version that was in the way. */
interface GuardedAnswer {
  readonly content: string;
  readonly modifiedMs: number;
  readonly conflict?: NoteSaveConflict;
}

/**
 * Writes open documents: the vault save pipeline with its conflict guard,
 * the in-place write of an external file, the exit-time draft commit and
 * the "Save as…" copy. Which of these a save takes -- and the order saves
 * run in -- is `EditorService`'s routing; nothing here opens or closes a
 * tab.
 */
@Injectable({ providedIn: 'root' })
export class DocSaveService {
  private readonly store = inject(OpenDocsStore);
  private readonly vault = inject(VaultService);
  private readonly conflicts = inject(ConflictService);
  private readonly diskSync = inject(DocDiskSyncService);
  private readonly waits = inject(WriteWaits);

  private get api() {
    return typeof window !== 'undefined' ? window.dreyApi : undefined;
  }

  /**
   * Saves a buffer through the vault pipeline (`note:save`): main checks
   * the file against the state this tab last saw (ADR-0060), bumps
   * `updated:` where the note has it and runs the save hooks. The returned
   * `content` is the note as written -- adopted as saved text, and as
   * buffer text when the buffer still holds what was sent, so the tab is
   * clean. No-op when nothing changed. An auto-saved file (a chat note, a
   * draft) is checked too, but nobody is asked: the text typed in it joins
   * what its other writer wrote.
   */
  async saveToVault(
    doc: OpenDoc,
    options: { runOnSaveActions?: boolean; origin?: string } = {},
  ): Promise<void> {
    const wasDraft = doc.existsOnDisk === false;
    const saved = await this.saveGuarded(doc, {
      baseModifiedMs: wasDraft ? 0 : doc.modifiedMs,
      origin: options.origin,
      settle: this.vault.isAutoSave(doc.path, doc.vaultId)
        ? async ({ base, disk, mine }) => mergeTyped(base, disk, mine)
        : this.ask(doc.path),
      write: (api, attempt) =>
        api.saveNote({
          path: doc.path,
          vaultId: doc.vaultId ?? undefined,
          eol: doc.eol,
          runOnSaveActions: options.runOnSaveActions,
          ...attempt,
        }),
    });
    if (!saved) {
      return;
    }
    // A first save of a draft (a daily note opened from the calendar, or
    // the quick-capture hotkey) creates a file the sidebar tree does not
    // know about yet -- no watcher, so pull the tree in.
    if (wasDraft) {
      void this.vault.refresh();
    }
  }

  /**
   * Writes an external document back to the path it was opened from, or --
   * a file a plugin routes (req-725) -- through that route. Main restores the
   * file's own line ending. A conflict is asked like a vault save's
   * (ADR-0060): a changed file -- or a ticket another writer moved on --
   * comes back as `conflict`. What is committed is the buffer as of the call
   * -- typing during the write keeps the tab dirty.
   */
  async saveExternal(doc: OpenDoc): Promise<void> {
    await this.saveGuarded(doc, {
      baseModifiedMs: doc.modifiedMs,
      settle: this.ask(doc.path),
      write: (api, attempt) => api.saveExternalFile({ path: doc.path, eol: doc.eol, ...attempt }),
    });
  }

  /** The merge view for a version that is in the way of `path`. */
  private ask(path: string): SettleConflict {
    return (versions) => this.conflicts.ask({ path, ...versions, saving: true });
  }

  /** The save both kinds of tab share; false when nothing was written. A failure is in `error`. */
  private async saveGuarded(
    doc: OpenDoc,
    save: {
      readonly baseModifiedMs: number;
      readonly origin?: string;
      readonly settle: SettleConflict;
      readonly write: (api: DreyApi, attempt: WriteAttempt) => Promise<GuardedAnswer>;
    },
  ): Promise<boolean> {
    const api = this.api;
    if (!api || !isDirty(doc)) {
      return false;
    }
    this.store.isSaving.set(true);
    this.store.error.set(null);
    try {
      // What is sent is the buffer as of now -- one edited while the save
      // runs (a checkbox ticked mid-save, typing) must not be clobbered by
      // the response.
      const first = { body: doc.bufferContent, baseModifiedMs: save.baseModifiedMs, ...(save.origin === undefined ? {} : { origin: save.origin }) };
      const settle: SettleConflict = async (versions) => {
        const settled = await save.settle(versions);
        return settled !== null && this.takeAnswer(doc, versions, settled) ? settled : null;
      };
      const outcome = await writeSettled(first, doc.savedContent, (attempt) => this.waits.during(doc.path, save.write(api, attempt)), settle);
      if (outcome.kind === 'disk') {
        await this.diskSync.adoptDisk(doc.key, outcome.body);
      } else if (outcome.kind === 'stopped') {
        this.store.patch(doc.key, { diskChanged: true });
      } else {
        this.adoptWritten(doc.key, outcome.body, outcome.result);
      }
      return outcome.kind === 'written';
    } catch (err) {
      this.store.fail(err);
      return false;
    } finally {
      this.store.isSaving.set(false);
    }
  }

  /**
   * Puts a merged text into the tab before it is written; the text it
   * replaces goes into the history. False when the tab holds another text by
   * now: the answer was about the earlier one, so nothing is written.
   */
  private takeAnswer(doc: OpenDoc, versions: { disk: string; mine: string }, settled: string): boolean {
    if (settled === versions.disk || settled === versions.mine) {
      return true;
    }
    if (this.store.docFor(doc.key)?.bufferContent !== versions.mine) {
      return false;
    }
    this.diskSync.captureHistory(doc, versions.mine, 'conflict');
    this.store.patch(doc.key, { bufferContent: settled });
    return true;
  }

  /**
   * Takes over the text as written (a frontmatter bump, a hook's rewrite) --
   * into the buffer only while that still holds what was sent.
   */
  private adoptWritten(key: string, sent: string, written: GuardedAnswer): void {
    const buffer = this.store.docFor(key)?.bufferContent ?? written.content;
    this.store.patch(key, {
      savedContent: written.content,
      bufferContent: buffer === sent ? written.content : buffer,
      modifiedMs: written.modifiedMs,
      existsOnDisk: true,
      diskChanged: false,
    });
  }

  /**
   * Commits an untitled ("scratch") buffer into the ACTIVE vault's hidden
   * `.drafts/` folder as the next `unnamed-N.md`, with no dialog (bug-5).
   * The tab is re-keyed to the real file (the pane placement moves with it
   * -- from the vault-less scratch namespace into the vault's) and marked
   * clean/on-disk, so the session snapshot then restores the real file on
   * the next start. An empty buffer saves nothing -- there is nothing worth
   * keeping. Errors land in `error` and the tab stays a scratch one.
   */
  async saveDraft(key: string): Promise<void> {
    const doc = this.store.docFor(key);
    if (!this.api?.saveDraftNote || !doc || doc.kind !== 'text' || doc.bufferContent.trim() === '') {
      return;
    }
    this.store.isSaving.set(true);
    this.store.error.set(null);
    const sent = doc.bufferContent;
    try {
      const result = await this.waits.during(doc.name, this.api.saveDraftNote({ body: sent, eol: doc.eol }));
      // The draft materializes in the ACTIVE vault; re-key the tab there.
      const nextKey = docKey(this.vault.activeVaultId(), result.path);
      this.store.retarget(doc.key, nextKey);
      this.adoptWritten(nextKey, sent, result);
      this.store.patch(nextKey, { askOnSave: false });
      // No vault.refresh(): `.drafts/` is a dot-folder, the file tree (and
      // the plugins' indexes) never list it.
    } catch (err) {
      this.store.fail(err);
    } finally {
      this.store.isSaving.set(false);
    }
  }

  /**
   * "Save as…": writes the buffer to `target` in `vaultId`; the tab itself
   * is untouched (the caller swaps it for the new file). A note already there
   * keeps its text as a version, and one that is not as its open tab shows it
   * is asked about. False when nothing was written -- a failure is in `error`.
   */
  async writeCopy(doc: OpenDoc, target: string, vaultId: string | null): Promise<boolean> {
    const api = this.api;
    if (!api) {
      return false;
    }
    this.store.isSaving.set(true);
    try {
      const there = this.store.docFor(docKey(vaultId, target)) ?? (await this.readTarget(api, target, vaultId));
      const outcome = await writeSettled(
        { body: doc.bufferContent, baseModifiedMs: there.modifiedMs, origin: 'save-as' },
        there.savedContent,
        (attempt) => this.waits.during(target, api.saveNote({ path: target, vaultId: vaultId ?? undefined, eol: doc.eol, ...attempt })),
        this.ask(target),
      );
      return outcome.kind === 'written';
    } catch (err) {
      this.store.fail(err);
      return false;
    } finally {
      this.store.isSaving.set(false);
    }
  }

  /** The state of a target no tab shows; a path without a file is one that must stay free until the write. */
  private async readTarget(api: DreyApi, target: string, vaultId: string | null): Promise<Pick<OpenDoc, 'savedContent' | 'modifiedMs'>> {
    const file = await api.readVaultFileIfPresent(target, vaultId ?? undefined);
    return file === null ? { savedContent: '', modifiedMs: 0 } : { savedContent: splitEol(file.content).text, modifiedMs: file.modifiedMs };
  }
}
