import { Injectable, computed, inject, signal } from '@angular/core';
import { NoteHistoryEntry } from '../../../shared/ipc-api';
import { isExternalOpenPath } from '../../../shared/external-open';
import { NOTE_FILE } from '../../../shared/wikilinks';
import { i18n, type MessageKey } from '../../../shared/i18n';
import { historyPlaceOf } from '../services/doc-disk-sync.service';
import { EditorService } from '../services/editor.service';
import { VaultService } from '../vault';

/** The document whose history is open. */
export interface HistoryTarget {
  key: string;
  path: string;
  /** Its vault, or the history of the files outside every vault. */
  vaultId: string;
}

const ORIGIN_LABELS: Readonly<Record<string, string>> = {
  save: 'Before a save',
  assistant: 'Before an assistant edit',
  mcp: 'Before an MCP write',
  links: 'Before a link update',
  conflict: 'Not kept in a conflict',
  external: 'Before an external change',
  restore: 'Before a restore',
  app: 'Before an edit from a panel',
};

/** The labels in the catalog; this area's older ones above are not yet there. `device`: a phone's or tablet's save. */
const CATALOG_ORIGINS: Readonly<Record<string, MessageKey | undefined>> = {
  device: 'history.origin.device',
  'save-as': 'history.origin.save_as',
  undo: 'history.origin.undo',
  accept: 'history.origin.accept',
  deleted: 'history.origin.deleted',
  discarded: 'history.origin.discarded',
  found: 'history.origin.found',
  'quick-capture': 'history.origin.quick_capture',
  // Both change many notes after one confirmation: Replace in Search, and a tag that the Tags plugin renames or merges.
  search: 'history.origin.tags',
  tags: 'history.origin.tags',
};

const WORKER_ORIGIN_PREFIX = 'worker:';

/** What a version's `origin` means, in the list's words. */
export function historyOriginLabel(origin: string): string {
  // req-215: a crew worker's write through Drey Service, `worker:<Name>`.
  if (origin.startsWith(WORKER_ORIGIN_PREFIX) && origin.length > WORKER_ORIGIN_PREFIX.length) {
    return i18n.t('history.origin.worker', { name: origin.slice(WORKER_ORIGIN_PREFIX.length) });
  }
  const key = CATALOG_ORIGINS[origin];
  if (key !== undefined) {
    return i18n.t(key);
  }
  return ORIGIN_LABELS[origin] ?? `Before a change by ${origin}`;
}

/**
 * The note-history dialog's state (milestone 60, ADR-0060): the earlier
 * versions main recorded for one open note, the selected one's text, and
 * the restore. Main records (`NoteHistoryStore`, fed by every vault
 * write); this side only reads -- plus one write, the buffer a restore is
 * about to replace.
 *
 * A restore puts the version into the EDITOR, not onto the disk: it is one
 * undo step, and nothing is written until the user saves.
 */
@Injectable({ providedIn: 'root' })
export class HistoryService {
  private readonly editor = inject(EditorService);
  private readonly vault = inject(VaultService);

  readonly target = signal<HistoryTarget | null>(null);
  readonly entries = signal<NoteHistoryEntry[]>([]);
  readonly selectedId = signal<string | null>(null);
  /** The selected version's text (`\n` form); `null` while loading or when it expired. */
  readonly selectedContent = signal<string | null>(null);
  readonly loading = signal(false);

  /** The open note's buffer -- what a version is compared against. */
  readonly current = computed<string>(() => {
    const target = this.target();
    return target === null ? '' : (this.editor.docFor(target.key)?.bufferContent ?? '');
  });

  /** Whether the note's tab takes no text (its file is not UTF-8), so no version can be restored into it. */
  readonly locked = computed<boolean>(() => this.editor.takesNoText(this.target()?.key ?? null));

  private get api() {
    return typeof window !== 'undefined' ? window.dreyApi : undefined;
  }

  /** Whether `key` is a document that has a history at all: a note in a vault, or a file from outside every vault. */
  canShow(key: string | null): boolean {
    const doc = key === null ? null : this.editor.docFor(key);
    if (doc?.external === true) {
      return doc.kind === 'text' && doc.readOnly !== true && isExternalOpenPath(doc.path);
    }
    return (
      doc !== null &&
      doc.kind === 'text' &&
      doc.vaultId !== null &&
      doc.askOnSave !== true &&
      NOTE_FILE.test(doc.path) &&
      !this.vault.isAutoSave(doc.path, doc.vaultId)
    );
  }

  /** Opens the dialog for `key` (default: the focused pane's document). */
  async show(key?: string): Promise<void> {
    const docKey = key ?? this.editor.activePath();
    const doc = docKey === null ? null : this.editor.docFor(docKey);
    const vaultId = doc === null ? null : historyPlaceOf(doc);
    if (doc === null || vaultId === null || !this.canShow(doc.key) || !this.api?.listNoteHistory) {
      return;
    }
    this.entries.set([]);
    this.selectedId.set(null);
    this.selectedContent.set(null);
    this.target.set({ key: doc.key, path: doc.path, vaultId });
    this.loading.set(true);
    try {
      const entries = await this.api.listNoteHistory(doc.path, vaultId);
      if (this.target()?.key !== doc.key) {
        return;
      }
      this.entries.set(entries);
      if (entries.length > 0) {
        await this.select(entries[0].id);
      }
    } finally {
      this.loading.set(false);
    }
  }

  async select(entryId: string): Promise<void> {
    const target = this.target();
    if (target === null || !this.api?.readNoteHistory) {
      return;
    }
    this.selectedId.set(entryId);
    this.selectedContent.set(null);
    const content = await this.api.readNoteHistory(target.path, entryId, target.vaultId);
    if (this.selectedId() === entryId) {
      this.selectedContent.set(content === null ? null : content.replace(/\r\n/g, '\n'));
    }
  }

  /** Puts the selected version into the editor and closes the dialog; a locked tab keeps it open, and the dialog says why. */
  restore(): void {
    const target = this.target();
    const content = this.selectedContent();
    const doc = target === null ? null : this.editor.docFor(target.key);
    if (target === null || content === null || doc === null || this.locked() || content === doc.bufferContent) {
      return;
    }
    // The save that follows is throttled like any other, so the saved text it replaces is kept now; unsaved text is
    // on no disk yet -- keep it findable beyond Ctrl+Z.
    for (const text of new Set([doc.savedContent, doc.bufferContent])) {
      void this.api?.captureNoteHistory(target.path, text, 'restore', target.vaultId).catch(() => undefined);
    }
    this.editor.updateBuffer(target.key, content);
    this.close();
  }

  close(): void {
    this.target.set(null);
    this.entries.set([]);
    this.selectedId.set(null);
    this.selectedContent.set(null);
  }
}
