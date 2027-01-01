import { Injectable, inject } from '@angular/core';
import { ConflictService, mergeTyped } from '../conflict';
import { OUTSIDE_VAULTS_HISTORY_ID } from '../../../shared/external-open';
import type { VaultChangedPush, VaultFileContent } from '../../../shared/ipc-api';
import { VaultService } from '../vault';
import { refreshChangedAssets, refreshVaultAssets } from '@markdown-surface/vault-image';
import { isGone } from './doc-gone';
import { OpenDoc, docKey, isDirty, splitEol } from './open-doc';
import { OpenDocsStore } from './open-docs.store';

/**
 * Keeps open tabs in step with files that changed underneath them
 * (ADR-0045, ADR-0060): the renderer half of the external-change round,
 * the "Changed on disk" settlement, and the history records of text only a
 * tab still holds.
 */
@Injectable({ providedIn: 'root' })
export class DocDiskSyncService {
  private readonly store = inject(OpenDocsStore);
  private readonly conflicts = inject(ConflictService);
  private readonly vault = inject(VaultService);

  private get api() {
    return typeof window !== 'undefined' ? window.dreyApi : undefined;
  }

  constructor() {
    // External-change auto-reload (ADR-0045): the `vault:changed` push
    // carries the changed `.md` paths (scoped to one vault since ADR-0051);
    // clean tabs among them re-read from disk here. Lives for the app's
    // lifetime -- no teardown.
    if (typeof window !== 'undefined' && typeof window.dreyApi?.onVaultChanged === 'function') {
      window.dreyApi.onVaultChanged((push) => {
        if (typeof document !== 'undefined') {
          if (push.paths !== undefined) {
            refreshChangedAssets(push.vaultId, push.paths, document);
          } else if (push.vaultId !== undefined) {
            refreshVaultAssets(push.vaultId, document);
          }
        }
        this.followMoves(push);
        const movedTo = push.moved?.map((move) => move.to) ?? [];
        void this.reloadFromVaultChange(push.vaultId, movedTo.length > 0 ? [...(push.paths ?? []), ...movedTo] : push.paths);
      });
    }
    // D-308: files outside every vault a plugin reported (a ticket the engine rewrote in a
    // checkout that is no vault, req-725) — their external tabs follow the same way.
    if (typeof window !== 'undefined' && typeof window.dreyApi?.onExternalFilesChanged === 'function') {
      window.dreyApi.onExternalFilesChanged((push) => void this.reloadFromExternalChange(push.changedPaths, push.deletedPaths));
    }
  }

  /**
   * A tab of a file that was moved behind the editor's back goes along,
   * unsaved text included: its next save must not write the old file anew.
   * A place another tab already shows is left to that tab.
   */
  private followMoves(push: VaultChangedPush): void {
    for (const { from, to } of push.moved ?? []) {
      const target = docKey(push.vaultId ?? null, to);
      if (!this.store.has(target)) {
        this.store.retarget(docKey(push.vaultId ?? null, from), target);
      }
    }
  }

  /**
   * Re-reads every open **clean** text tab whose file is in `paths` from
   * disk -- the renderer half of the watcher round (ADR-0045, req-14).
   * `vaultId` scopes the round to one vault's tabs (ADR-0051); when absent
   * the paths are matched against every vault's tabs (a push from an older
   * main). A dirty tab keeps its buffer and is marked `diskChanged`
   * instead -- the conflict is the user's to settle (ADR-0060). A file
   * that no longer exists flips its tab to draft semantics
   * (`existsOnDisk: false`) -- the tab stays open and the next edit + save
   * resurrects the file. A **clean draft** (a daily note opened from the
   * template, nothing typed) whose file now exists adopts it (req-680: Pia's
   * journal created the note), so the owner's next save is no conflict with
   * the template. `paths === undefined` (a large batch, a git command that
   * stopped half-way, the refresh) looks at every open tab of the vault and at
   * the external ones; a tab counts as gone then only when its file is missing (`isGone`).
   */
  async reloadFromVaultChange(
    vaultId: string | undefined,
    paths: readonly string[] | undefined,
  ): Promise<void> {
    if (paths?.length === 0 || typeof this.api?.readVaultFile !== 'function') {
      return;
    }
    const changed = paths === undefined ? null : new Set(paths);
    // Chat notes follow the disk EVEN when the tab is dirty: the chat
    // engine appends every turn to the file (the note is the source of
    // truth, ADR-0048), so the tab is a view of it, not an independent
    // buffer. Text typed there and not saved yet stays in the tab's new
    // text (`mergeTyped`), and its auto-save writes it. Every other
    // dirty tab keeps its buffer and is only MARKED (`diskChanged`): which
    // version survives is the user's call (ADR-0060).
    const targets = this.store
      .docs()
      .filter(
        (d) =>
          d.kind === 'text' &&
          (d.existsOnDisk || !isDirty(d)) &&
          (d.external === true ? changed === null : (vaultId === undefined || d.vaultId === vaultId) && changed?.has(d.path) !== false),
      );
    for (const doc of targets) {
      const chat = doc.external !== true && this.vault.isChatNote(doc.path, doc.vaultId);
      await this.follow(doc.key, { always: chat, named: changed !== null });
    }
  }

  /**
   * The same round for external tabs (D-308): every open external text tab whose absolute path
   * is among the reported ones re-reads its file — a clean tab reloads, a dirty one is marked `diskChanged`
   * (ADR-0060). A deleted file is read too: the read fails and the clean tab turns into a draft, as a vault tab.
   */
  async reloadFromExternalChange(changedPaths: readonly string[], deletedPaths: readonly string[] = []): Promise<void> {
    if (typeof this.api?.readExternalFile !== 'function') {
      return;
    }
    const reported = new Set([...changedPaths, ...deletedPaths].map(externalPathKey));
    const targets = this.store
      .docs()
      .filter((d) => d.kind === 'text' && d.external === true && (d.existsOnDisk || !isDirty(d)) && reported.has(externalPathKey(d.path)));
    for (const doc of targets) {
      await this.follow(doc.key);
    }
  }

  /**
   * One tab re-reads its file: it follows (takes the disk text) or, holding unsaved text, is only marked.
   * Which of the two is decided after the read, so text typed while it ran is kept. `always`: the tab is a
   * view of its file and follows even then, keeping what was typed in it. `named`: the round named this file.
   */
  private async follow(key: string, { always = false, named = true } = {}): Promise<void> {
    const asked = this.store.docFor(key);
    if (asked === null) {
      return;
    }
    const follows = (doc: OpenDoc): boolean => always || !isDirty(doc);
    try {
      const { content, modifiedMs, title, otherEncoding } = await this.readDisk(asked);
      const doc = this.store.docFor(key);
      if (doc === null || (doc.modifiedMs !== asked.modifiedMs && modifiedMs < doc.modifiedMs)) {
        return; // Closed meanwhile, or saved meanwhile: what was read is older than what the tab holds.
      }
      const { text, eol } = splitEol(content);
      if (!follows(doc)) {
        if (text !== doc.savedContent) {
          this.store.patch(key, { diskChanged: true });
        }
        return;
      }
      if (!named && doc.existsOnDisk && text === doc.savedContent && modifiedMs === doc.modifiedMs && doc.diskChanged !== true) {
        return; // Nothing happened to this file.
      }
      if (doc.existsOnDisk && text !== doc.savedContent && doc.otherEncoding !== true) {
        // The tab is the last place that still knows the previous text.
        this.captureHistory(doc, doc.savedContent, 'external');
      }
      this.store.patch(key, {
        ...(title === undefined ? {} : { name: title }),
        savedContent: text,
        bufferContent: isDirty(doc) ? mergeTyped(doc.savedContent, text, doc.bufferContent) : text,
        eol,
        modifiedMs,
        existsOnDisk: true,
        diskChanged: false,
        otherEncoding: otherEncoding === true,
      });
    } catch (error) {
      const gone = await isGone(asked, error, { named, vault: this.vault });
      const doc = this.store.docFor(key);
      if (gone && doc !== null && follows(doc) && doc.modifiedMs === asked.modifiedMs) {
        this.store.patch(key, { existsOnDisk: false });
      }
    }
  }

  /**
   * The meta bar's "Changed on disk" button: settles a marked tab without
   * saving, through the same merge dialog. A result that is exactly the
   * disk version reloads the tab (the buffer goes into the history); any
   * other result becomes the buffer on top of the disk state, both
   * versions recorded, and the next save writes it. When the tab's text
   * changed while the dialog was open, its answer was about another text:
   * the tab stays as it is, still marked.
   */
  async resolveDiskChange(key: string): Promise<void> {
    const asked = this.store.docFor(key);
    if (!this.api || asked === null || asked.kind !== 'text') {
      return;
    }
    let disk: { content: string; modifiedMs: number };
    try {
      disk = await this.readDisk(asked);
    } catch {
      // Gone again: nothing to compare with; a save recreates the file.
      this.store.patch(key, { diskChanged: false });
      return;
    }
    const doc = this.store.docFor(key);
    if (doc === null) {
      return;
    }
    const normalized = splitEol(disk.content).text;
    let buffer = doc.bufferContent;
    if (normalized !== doc.savedContent) {
      const merged = await this.conflicts.ask({
        path: doc.path,
        base: doc.savedContent,
        disk: normalized,
        mine: buffer,
        saving: false,
      });
      if (merged === null || this.store.docFor(key)?.bufferContent !== buffer) {
        return;
      }
      if (merged === normalized) {
        await this.adoptDisk(key, buffer);
        return;
      }
      // The next save overwrites the disk version; a plain save's history
      // record is throttled, so keep it now. A merge also replaces the
      // buffer as it was.
      this.captureHistory(doc, normalized, 'conflict');
      if (merged !== buffer) {
        this.captureHistory(doc, buffer, 'conflict');
        buffer = merged;
      }
    }
    // The tab now knowingly sits on top of the disk state.
    this.store.patch(key, {
      savedContent: normalized,
      bufferContent: buffer,
      modifiedMs: disk.modifiedMs,
      diskChanged: false,
    });
  }

  /**
   * Replaces a tab's buffer with the file on disk; the buffer goes into the
   * history. `given` is the text the user gave up for it: a tab that holds
   * another text by now keeps it and is marked instead.
   */
  async adoptDisk(key: string, given: string): Promise<void> {
    const asked = this.store.docFor(key);
    if (!this.api || asked === null) {
      return;
    }
    try {
      const { content, modifiedMs, otherEncoding } = await this.readDisk(asked);
      const doc = this.store.docFor(key);
      if (doc === null) {
        return;
      }
      if (doc.bufferContent !== given) {
        this.store.patch(key, { diskChanged: true });
        return;
      }
      this.captureHistory(doc, given, 'conflict');
      const { text, eol } = splitEol(content);
      this.store.patch(key, {
        savedContent: text,
        bufferContent: text,
        eol,
        modifiedMs,
        existsOnDisk: true,
        diskChanged: false,
        otherEncoding: otherEncoding === true,
      });
    } catch (err) {
      this.store.fail(err);
    }
  }

  /** The file under a tab as it is on disk: a vault file, or an external tab's file by its absolute path (req-725). */
  private readDisk(doc: OpenDoc): Promise<VaultFileContent> {
    if (!this.api) {
      return Promise.reject(new Error('no bridge'));
    }
    return doc.external === true ? this.api.readExternalFile(doc.path) : this.api.readVaultFile(doc.path, doc.vaultId ?? undefined);
  }

  /** Best-effort history record of text only this tab still holds (ADR-0060); a tab that was never saved has none. */
  captureHistory(doc: OpenDoc, content: string, origin: string): void {
    const place = historyPlaceOf(doc);
    if (place === null || typeof this.api?.captureNoteHistory !== 'function') {
      return;
    }
    void this.api.captureNoteHistory(doc.path, content, origin, place).catch(() => undefined);
  }
}

/** The history a document's versions lie in: its vault's, or the one of the files outside every vault. */
export function historyPlaceOf(doc: Pick<OpenDoc, 'vaultId' | 'external'>): string | null {
  return doc.external === true ? OUTSIDE_VAULTS_HISTORY_ID : doc.vaultId;
}

/** An absolute path as the external round compares it: forward slashes, a Windows drive path without case. */
export function externalPathKey(absolutePath: string): string {
  const slashed = absolutePath.replace(/\\/g, '/');
  return /^[a-z]:\//i.test(slashed) ? slashed.toLowerCase() : slashed;
}
