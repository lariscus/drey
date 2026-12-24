import { Injectable, computed, inject, signal } from '@angular/core';
import { ExitConfirmRequest, ExitDecision } from '../../../shared/ipc-api';
import { i18n } from '../../../shared/i18n';
import { SessionService } from '../session';
import { VaultService } from '../vault';
import { EditorService } from './editor.service';
import { holdsUnsavedText, type OpenDoc } from './open-doc';
import { LogService } from './log.service';
import { UnsavedTabsService } from './unsaved-tabs.service';
import { WriteWaits, type Waited, type WaitQuestion } from './write-waits.service';

const SLOW: WaitQuestion = { title: 'exit.slow.title', message: 'exit.slow', go: 'exit.slow.go' };

/**
 * The renderer side of the save-before-exit prompt (bug-5), started once
 * from `App` next to `McpBridgeService`.
 *
 * Main intercepts every window close, pushes an `exit:confirm-request`, and
 * waits (no timeout -- see `ExitBridge`) for this service's decision:
 * - Tabs that save by themselves write what waits first; one that cannot
 *   counts as a dirty document below. A note whose comments cannot be written counts too; those are kept.
 * - **No dirty text documents** -> the request is answered `'discard'`
 *   (proceed) immediately, without showing anything. A clean exit costs one
 *   IPC round trip and zero UI.
 * - **Dirty documents** -> the exit dialog shows ("Save all" / "Exit
 *   without saving" / "Cancel").
 *   - *Save all* runs `saveAll({ drafts: true, runOnSaveActions: false })`:
 *     real files write straight through; untitled scratch tabs commit into
 *     the vault's hidden `.drafts/` folder as `unnamed-N.md` (the
 *     Notepad++ model -- never a Save-As dialog on exit; a later explicit
 *     "Save as…" away from `.drafts/` moves the file out). On-save Actions
 *     are suppressed: an LLM round trip must not block shutdown. If a
 *     file is *still* dirty afterwards (a failed write, a cancelled
 *     conflict), the answer is `'cancel'` and the app stays open with the
 *     error visible. An untitled tab that could not become a draft (no
 *     active vault) stays in the session backups and blocks nothing.
 *   - *Exit without saving* flushes the session backups first (ADR-0043
 *     already keeps the buffers restorable) and answers `'discard'`; when
 *     they could not be written it says so and the app stays open.
 *   - *Cancel* answers `'cancel'`; nothing changes.
 * - A write that takes long (a drive that is gone) is named, and Drey can be closed without it ({@link WriteWaits}).
 */
@Injectable({ providedIn: 'root' })
export class ExitConfirmService {
  private readonly editor = inject(EditorService);
  private readonly vault = inject(VaultService);
  private readonly session = inject(SessionService);
  private readonly log = inject(LogService);
  private readonly unsavedTabs = inject(UnsavedTabsService);
  private readonly waits = inject(WriteWaits);

  private readonly _pending = signal<number | null>(null);
  /** The `ExitConfirmRequest.id` whose dialog is showing, if any; it gives way to the question about a slow write. */
  readonly pending = computed(() => (this.waits.asking() ? null : this._pending()));

  /** True while "Save all" is running -- the button disables, cancel is ignored. */
  readonly busy = signal(false);

  /** Text documents with unsaved text; an untitled tab of nothing but blanks has none. */
  private readonly dirtyDocs = computed(() => this.editor.openDocs().filter(holdsUnsavedText));

  /**
   * The dirty documents the exit PROMPT may talk about: the user's own
   * notes. Auto-saved files (chat notes, `.drafts/`) and untitled scratch
   * tabs ("temp files") are committed silently instead — they never raise
   * the dialog, and a chat note is auto-saved away long before exit
   * anyway (ADR-0048).
   */
  private readonly promptableDocs = computed(() =>
    this.dirtyDocs().filter((d) => !this.vault.isAutoSave(d.path, d.vaultId) && !d.askOnSave),
  );

  /** Tabs that save by themselves (a diagram) and could not: no backup holds their changes. */
  readonly unwritten = signal(0);

  /** Notes whose comments could not be written; they are kept for the next start. */
  readonly keptComments = signal(0);

  /** How many documents the exit prompt would talk about (0 -> no dialog). */
  readonly dirtyCount = computed(() => this.promptableDocs().length + this.unwritten() + this.keptComments());

  private started = false;

  private get api() {
    return typeof window !== 'undefined' ? window.dreyApi : undefined;
  }

  /** Idempotent; called once from `App`'s constructor. */
  start(): void {
    if (this.started || typeof window === 'undefined') {
      return;
    }
    this.started = true;
    this.api?.onExitConfirmRequest?.((request) => this.handle(request));
    this.api?.onSessionStoreNow?.(() => this.storeNow());
  }

  /** Windows ends the session: what would be stored in a moment is stored now. There may be no time for an answer. */
  private storeNow(): void {
    if (this.session.isStoredForGood()) {
      return;
    }
    void this.session.flushNow();
    void this.unsavedTabs.flush();
  }

  private handle(request: ExitConfirmRequest): void {
    if (this._pending() !== null) {
      // A second close request while the dialog is up; main ignores those
      // too -- this is just belt and braces.
      void this.api?.resolveExitConfirm(request.id, 'cancel');
      return;
    }
    if (this.unsavedTabs.any && !this.session.isStoredForGood()) {
      void this.settleThenDecide(request);
      return;
    }
    this.unwritten.set(0);
    this.keptComments.set(0);
    this.decide(request);
  }

  private async settleThenDecide(request: ExitConfirmRequest): Promise<void> {
    const [waited] = await Promise.all([this.unsavedTabs.settled(SLOW), this.flushTabs()]);
    if (waited === 'stay') {
      await this.api?.resolveExitConfirm(request.id, 'cancel');
      return;
    }
    this.decide(request);
  }

  private async flushTabs(): Promise<void> {
    const left = await this.unsavedTabs.flush();
    this.keptComments.set(this.unsavedTabs.kept());
    this.unwritten.set(left - this.unsavedTabs.kept());
  }

  private decide(request: ExitConfirmRequest): void {
    if (this.session.isStoredForGood() || (this.dirtyDocs().length === 0 && this.unwritten() + this.keptComments() === 0)) {
      void this.api?.resolveExitConfirm(request.id, 'discard');
      return;
    }
    if (this.dirtyCount() === 0) {
      // Only temp files are dirty (scratch tabs, drafts, a chat note in
      // its auto-save window): commit them the way "Save all" would, but
      // without asking -- that is the whole point of temp files.
      void this.commitTempThenProceed(request.id);
      return;
    }
    this.log.record('info', `exit prompt: ${this.dirtyCount()} dirty document(s)`);
    this._pending.set(request.id);
  }

  /** Silent "Save all" for the temp-only exit; answers 'cancel' when a write fails. */
  private async commitTempThenProceed(requestId: number): Promise<void> {
    const waited = await this.saveAll();
    if (waited === 'stay' || (waited === 'done' && this.unsavedFiles().length > 0)) {
      this.log.record('warn', `exit temp-commit left ${this.unsavedFiles().length} document(s) dirty`);
      await this.api?.resolveExitConfirm(requestId, 'cancel');
      return;
    }
    await this.leave(requestId, 'discard');
  }

  /** Saves every tab; a failure is told by `save()` through `editor.error`. */
  private saveAll(): Promise<Waited> {
    return this.waits.orAsk(this.editor.saveAll({ runOnSaveActions: false, drafts: true }), SLOW);
  }

  /** What only a save keeps out of the way of an exit: an untitled tab's text stays in the session. */
  private unsavedFiles(): OpenDoc[] {
    return this.dirtyDocs().filter((doc) => doc.askOnSave !== true);
  }

  /** Answers `decision` once the unsaved text left is kept for the next start; when it cannot be, the app stays open. */
  private async leave(requestId: number, decision: ExitDecision): Promise<void> {
    if (!(await this.session.flushNow()) && this.dirtyDocs().length > 0) {
      this.log.record('error', 'exit: the session backups could not be written');
      this.editor.error.set(i18n.t('session.not_kept'));
      await this.api?.resolveExitConfirm(requestId, 'cancel');
      return;
    }
    await this.api?.resolveExitConfirm(requestId, decision);
  }

  /** The dialog's buttons. Resolves the pending request and closes it. */
  async choose(decision: Exclude<ExitDecision, 'cancel'> | 'cancel'): Promise<void> {
    const id = this._pending();
    if (id === null || this.busy()) {
      return;
    }
    if (decision === 'cancel') {
      this._pending.set(null);
      await this.api?.resolveExitConfirm(id, 'cancel');
      return;
    }
    if (decision === 'save') {
      this.busy.set(true);
      try {
        const waited = await this.saveAll();
        if (waited === 'done' && this.unwritten() + this.keptComments() > 0) {
          await this.flushTabs();
        }
        const remaining = this.unsavedFiles().length + this.unwritten() + this.keptComments();
        if (waited === 'stay' || (waited === 'done' && remaining > 0)) {
          // A save failed (see editor.error) -- keep the app open rather
          // than exit with the user's text uncommitted.
          this.log.record('warn', `exit save all left ${remaining} document(s) dirty`);
          this._pending.set(null);
          await this.api?.resolveExitConfirm(id, 'cancel');
          return;
        }
      } finally {
        this.busy.set(false);
      }
    }
    this._pending.set(null);
    await this.leave(id, decision);
  }

  /** Escape-key / backdrop affordance -- same as the Cancel button. */
  cancel(): void {
    void this.choose('cancel');
  }
}
