// i18n: catalog
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { isPlantUmlPath } from '../../../shared/plantuml-source';
import { lineDiff, type DiffRow } from '../../../shared/text-diff';
import { DiagramPreview } from './diagram-preview';
import { diagramDiff, type DiagramDiff } from './diagram-diff';
import { I18nPipe, I18nService } from '../i18n';
import { Icon } from '../icons/icon';
import { commentAge } from './comment-format';
import { DiagramChangesService } from './diagram-changes.service';

/**
 * A diagram Pia changed, in its own tab (req-832; the concept of req-776 D5, board J): a diagram cannot carry marks
 * — she writes a `.drawio` or `.puml` file live and a record keeps the version before (ADR-0124) — so while the
 * change waits, the tab shows a row and the diagram with what changed in colour: added and changed parts in the
 * success colour, removed ones in the danger colour, faint, as the lines of a diff; nothing is labelled (the owner's
 * word of 2026-12-11). *Before* shows the earlier version in its place while it is on; ✓ *Keep* settles the change
 * and the tab is the diagram's editor again; ✗ *Restore* writes the earlier version back — only while the file is
 * unchanged since her write, else it opens the compare (`DiagramChangesService`). It took the place of the Comments
 * panel's *Before / After* card.
 *
 * The pane shows it in place of the tab's own view while the active tab's diagram has an open change.
 */
@Component({
  selector: 'app-diagram-change',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DiagramPreview, I18nPipe, Icon],
  templateUrl: './diagram-change.html',
  styleUrl: './diagram-change.css',
})
export class DiagramChange {
  protected readonly diagrams = inject(DiagramChangesService);
  private readonly i18n = inject(I18nService);

  /** The open change the row stands for: the oldest — the version before it is the one *Restore* brings back. */
  protected readonly change = computed(() => this.diagrams.cards()[0] ?? null);
  protected readonly path = computed(() => this.diagrams.target()?.path ?? '');
  protected readonly plantUml = computed(() => isPlantUmlPath(this.path()));
  protected readonly before = signal(false);
  /** The diagram the row looks at changed: *Before* is off again. */
  private readonly shownFor = signal<string | null>(null);

  /** draw.io: the parts, each with what the change did to it. */
  protected readonly diff = computed<DiagramDiff | null>(() => {
    const change = this.change();
    return change === null || this.plantUml() ? null : diagramDiff(change.record.x_drey_previous ?? '', change.current);
  });

  /** PlantUML, or a diagram the sketch cannot read: its lines, each with what the change did to it. */
  protected readonly lines = computed<DiffRow[]>(() => {
    const change = this.change();
    return change === null || this.diff() !== null ? [] : lineDiff(change.record.x_drey_previous ?? '', change.current);
  });

  protected readonly previous = computed(() => this.change()?.record.x_drey_previous ?? '');

  /** The row's words: who changed the diagram, and when. */
  protected readonly who = computed(() => {
    const change = this.change();
    return change === null ? '' : this.i18n.t('comments.diagram.row', { author: change.record.author });
  });

  protected readonly when = computed(() => {
    const change = this.change();
    const age = change === null ? null : commentAge(change.record.timestamp, Date.now());
    if (age === null) {
      return '';
    }
    switch (age.kind) {
      case 'now':
        return this.i18n.t('comments.time.now');
      case 'minutes':
        return this.i18n.t('comments.time.minutes', { count: age.count });
      case 'hours':
        return this.i18n.t('comments.time.hours', { count: age.count });
      case 'days':
        return this.i18n.t('comments.time.days', { count: age.count });
      default:
        return this.i18n.formatDate(age.date);
    }
  });

  protected toggleBefore(): void {
    const id = this.change()?.record.id ?? null;
    if (this.shownFor() !== id) {
      this.shownFor.set(id);
      this.before.set(true);
      return;
    }
    this.before.update((on) => !on);
  }

  /** *Before* is on for the change the row shows now — a settled one takes it with it. */
  protected beforeOn(): boolean {
    return this.before() && this.shownFor() === (this.change()?.record.id ?? null);
  }

  protected keep(): void {
    const change = this.change();
    if (change !== null) {
      void this.diagrams.accept(change.record.id);
    }
  }

  protected restore(): void {
    const change = this.change();
    if (change !== null) {
      void this.diagrams.reject(change.record.id);
    }
  }
}
