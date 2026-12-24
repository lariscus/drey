import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
// Without the MRSF model (and the yaml library under it): that loads lazily, in its own chunk.
import { canRecordChange, canRestore, isDiagramChange } from '../../../shared/review';
import type { MrsfComment } from '../../../shared/review';
import { missedDecisions, updateOp } from '../../../shared/review';
import { reviewSidecarPathFor } from '../../../shared/review';
import { DiffDialogService } from '../diff-view';
import { EditorService } from '../services/editor.service';
import { LogService } from '../services/log.service';
import { I18nService } from '../i18n';
import { ToastService } from '../states';

const toLf = (text: string): string => text.replace(/\r\n/g, '\n');

/** The diagram file the active tab shows. */
export interface DiagramTarget {
  readonly vaultId: string;
  readonly path: string;
}

/** One live change of Pia's to the diagram, as its card draws it. */
export interface DiagramChangeCard {
  readonly record: MrsfComment;
  /** The file as it is now — the card's *After*. */
  readonly current: string;
  /** The file still holds what she wrote: reject may restore. */
  readonly restorable: boolean;
}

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
    await this.settle(id, 'accepted');
  }

  /** ✗ — the previous version comes back, while the file is unchanged since her write. */
  async reject(id: string): Promise<void> {
    const target = this.target();
    const card = this.cards().find((c) => c.record.id === id);
    if (target === null || card === undefined) {
      return;
    }
    // The card may be older than the file: what he drew or she wrote since is never replaced.
    const now = await window.dreyApi.readVaultFileIfPresent(target.path, target.vaultId).catch(() => null);
    if (now !== null && toLf(now.content) === toLf(card.record.x_drey_previous ?? '')) {
      // It is back already: only the decision is missing (it could not be written the last time).
      await this.settle(id, 'rejected');
      return;
    }
    if (now === null || !canRestore(card.record, toLf(now.content))) {
      await this.reload(target);
      await this.compare(id);
      return;
    }
    try {
      await window.dreyApi.writeVaultFile(target.path, card.record.x_drey_previous ?? '', target.vaultId, { announce: true, baseModifiedMs: now.modifiedMs });
    } catch (error) {
      this.log.record('error', `comments: restoring ${target.path} failed: ${String(error)}`);
      this.toasts.show({ text: this.i18n.t('comments.diagram.restore_failed', { path: target.path }), kind: 'error' });
      await this.reload(target);
      return;
    }
    await this.settle(id, 'rejected');
  }

  /** The previous version beside the file as it is now (the card's way out once he edited the diagram himself). */
  async compare(id: string): Promise<void> {
    const target = this.target();
    const card = this.cards().find((c) => c.record.id === id);
    if (target !== null && card !== undefined) {
      await this.diff.show({ title: target.path, path: target.path, before: card.record.x_drey_previous ?? '', after: card.current });
    }
  }

  private async settle(id: string, outcome: 'accepted' | 'rejected'): Promise<void> {
    const target = this.target();
    const record = this.cards().find((c) => c.record.id === id)?.record;
    if (target === null || record === undefined) {
      return;
    }
    try {
      const { missed } = await window.dreyApi.changeReviewSidecar(target.vaultId, target.path, [updateOp(record, { resolved: true, x_drey_outcome: outcome })]);
      if (missedDecisions(missed).length > 0) {
        this.toasts.show({ text: this.i18n.t('comments.changed_meanwhile', { count: 1 }), kind: 'error' });
      }
    } catch (error) {
      this.log.record('error', `comments: writing the change record of ${target.path} failed: ${String(error)}`);
      this.toasts.show({ text: this.i18n.t('comments.diagram.settle_failed', { path: target.path }), kind: 'error' });
    }
    await this.reload(target);
  }

  private async reload(target: DiagramTarget | null): Promise<void> {
    const key = target === null ? null : `${target.vaultId}\n${target.path}`;
    this.loadedFor = key;
    if (target === null) {
      this.cards.set([]);
      return;
    }
    const [raw, file] = await Promise.all([
      Promise.resolve()
        .then(() => window.dreyApi.readReviewSidecar(target.vaultId, target.path))
        .catch(() => null),
      Promise.resolve()
        .then(() => window.dreyApi.readVaultFileIfPresent(target.path, target.vaultId))
        .catch(() => null),
    ]);
    if (this.loadedFor !== key) {
      return;
    }
    const { MrsfSidecar } = await import('../../../shared/review');
    if (this.loadedFor !== key) {
      return;
    }
    const read = raw === null ? null : MrsfSidecar.parse(raw);
    const current = toLf(file?.content ?? '');
    const records = (read?.ok === true ? read.sidecar.comments() : []).filter((c) => isDiagramChange(c) && !c.resolved);
    this.cards.set(records.map((record) => ({ record, current, restorable: canRestore(record, current) })));
  }
}
