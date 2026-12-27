import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
// Without the MRSF model (and the yaml library under it): that loads lazily, in its own chunk.
import { canRecordChange, canRestore } from '../../../shared/review';
import { missedDecisions, updateOp } from '../../../shared/review';
import { reviewSidecarPathFor } from '../../../shared/review';
import { comparable } from './diagram-diff';
import { loadCards, openRecords, readDiagram, type DiagramChangeCard, type DiagramTarget } from './diagram-records';
import { DiffDialogService } from '../diff-view';
import { EditorService } from '../services/editor.service';
import { LogService } from '../services/log.service';
import { I18nService } from '../i18n';
import { ToastService } from '../states';

export type { DiagramChangeCard, DiagramTarget } from './diagram-records';

const keyOf = ({ vaultId, path }: DiagramTarget): string => `${vaultId}\n${path}`;

/**
 * Pia's live diagram changes (req-654, ADR-0124): the change records in the
 * active diagram's sidecar, for the Comments panel's *Before / After* cards.
 * Accept keeps the change; reject writes the previous version back — only
 * while the file is unchanged since her write, else the card says so and the
 * previous version opens in the compare dialog instead.
 */
@Injectable({ providedIn: 'root' })
export class DiagramChangesService {
  private readonly editor = inject(EditorService);
  private readonly diff = inject(DiffDialogService);
  private readonly log = inject(LogService);
  private readonly toasts = inject(ToastService);
  private readonly i18n = inject(I18nService);
  private loadedFor: string | null = null;
  private turn = 0;
  /** By diagram: the changes that wait, for the lines in the chat, with how many parts each changed; null while it is read. */
  private readonly waiting = new Map<string, ReadonlyMap<string, number | undefined> | null>();
  private readonly listeners = new Set<() => void>();

  /** The active tab's diagram file: a plugin tab that names its file, or a PlantUML text tab. */
  readonly target = computed<DiagramTarget | null>(() => {
    const key = this.editor.activePath();
    const doc = key === null ? null : this.editor.docFor(key);
    if (doc === null) {
      return null;
    }
    if (doc.file !== undefined) {
      return canRecordChange(doc.file.path) ? doc.file : null;
    }
    return doc.kind === 'text' && doc.vaultId !== null && doc.existsOnDisk && canRecordChange(doc.path) ? { vaultId: doc.vaultId, path: doc.path } : null;
  });

  readonly cards = signal<readonly DiagramChangeCard[]>([]);

  constructor() {
    effect(() => {
      const target = this.target();
      untracked(() => void this.reload(target));
    });
    window.dreyApi?.onReviewChanged?.((event) => {
      void this.lookAgain({ vaultId: event.vaultId, path: event.notePath });
      const target = this.target();
      if (target !== null && event.vaultId === target.vaultId && event.notePath === target.path) {
        void this.reload(target);
      }
    });
    window.dreyApi?.onVaultChanged?.((push) => {
      const target = this.target();
      const touched = push.paths === undefined || push.paths.includes(target?.path ?? '') || push.paths.includes(reviewSidecarPathFor(target?.path ?? ''));
      if (target !== null && (push.vaultId === undefined || push.vaultId === target.vaultId) && touched) {
        void this.reload(target);
      }
    });
  }

  /** ✓ — the change stays. */
  async accept(id: string): Promise<void> {
    const target = this.target();
    const card = this.cards().find((c) => c.record.id === id);
    if (target !== null && card !== undefined) {
      await this.settle(target, card, 'accepted');
    }
  }

  /** ✗ — the previous version comes back, while the file is unchanged since her write. */
  async reject(id: string): Promise<void> {
    const target = this.target();
    const card = this.cards().find((c) => c.record.id === id);
    if (target !== null && card !== undefined) {
      await this.restore(target, card);
    }
  }

  /** The arrow at the line in the chat: ✗ for a drawing that need not be open. */
  async undo(target: DiagramTarget, id: string): Promise<void> {
    const card = (await loadCards(target)).find((c) => c.record.id === id);
    if (card === undefined) {
      this.toasts.show({ text: this.i18n.t('changes.undo.gone'), kind: 'error' });
      await this.lookAgain(target);
      return;
    }
    await this.restore(target, card);
  }

  /** Whether the change of a line in the chat still waits for his decision; `undefined` until its file was read. */
  isOpen(target: DiagramTarget, id: string): boolean | undefined {
    const known = this.waiting.get(keyOf(target));
    if (known === undefined) {
      this.waiting.set(keyOf(target), null);
      void this.lookAgain(target);
    }
    return known?.has(id);
  }

  /** How many parts the change that waits takes back, all together; `undefined`: not known. */
  partsOf(target: DiagramTarget, id: string): number | undefined {
    return this.waiting.get(keyOf(target))?.get(id);
  }

  /** Hears when the answer of {@link isOpen} may be another one. */
  onDecided(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  private async restore(target: DiagramTarget, card: DiagramChangeCard): Promise<void> {
    // The card may be older than the file: what he drew or she wrote since is never replaced.
    const now = await readDiagram(target);
    const previous = card.record.x_drey_previous ?? '';
    if (now?.content === previous) {
      // It is back already: only the decision is missing (it could not be written the last time).
      await this.settle(target, card, 'rejected');
      return;
    }
    if (now === null || !canRestore(card.record, now.content)) {
      await this.reload(this.target());
      await this.compare(target, card);
      return;
    }
    try {
      await now.replace(previous);
    } catch (error) {
      this.log.record('error', `comments: restoring ${target.path} failed: ${String(error)}`);
      this.toasts.show({ text: this.i18n.t('comments.diagram.restore_failed', { path: target.path }), kind: 'error' });
      await this.reload(this.target());
      return;
    }
    await this.settle(target, card, 'rejected');
  }

  /** The previous version beside the file as it is now (the card's way out once he edited the diagram himself). */
  private async compare({ path }: DiagramTarget, card: DiagramChangeCard): Promise<void> {
    const before = await comparable(path, card.record.x_drey_previous ?? '');
    await this.diff.show({ title: path, path, before, after: await comparable(path, card.current) });
  }

  private async settle(target: DiagramTarget, { record }: DiagramChangeCard, outcome: 'accepted' | 'rejected'): Promise<void> {
    try {
      const { missed } = await window.dreyApi.changeReviewSidecar(target.vaultId, target.path, [updateOp(record, { resolved: true, x_drey_outcome: outcome })]);
      if (missedDecisions(missed).length > 0) {
        this.toasts.show({ text: this.i18n.t('comments.changed_meanwhile', { count: 1 }), kind: 'error' });
      }
    } catch (error) {
      this.log.record('error', `comments: writing the change record of ${target.path} failed: ${String(error)}`);
      this.toasts.show({ text: this.i18n.t('comments.diagram.settle_failed', { path: target.path }), kind: 'error' });
    }
    await this.reload(this.target());
    await this.lookAgain(target);
  }

  private async reload(target: DiagramTarget | null): Promise<void> {
    const key = target === null ? null : keyOf(target);
    if (this.loadedFor !== key) {
      this.cards.set([]);
    }
    this.loadedFor = key;
    const turn = ++this.turn;
    const cards = target === null ? [] : await loadCards(target);
    // A later read of the same diagram knows more.
    if (this.turn === turn) {
      this.cards.set(cards);
    }
  }

  /** Reads the decisions of a diagram a line in the chat asked about. */
  private async lookAgain(target: DiagramTarget): Promise<void> {
    if (this.waiting.has(keyOf(target))) {
      const records = await openRecords(target);
      this.waiting.set(keyOf(target), new Map(records?.map(({ id, x_drey_changes }) => [id, x_drey_changes])));
      this.listeners.forEach((listener) => listener());
    }
  }
}
