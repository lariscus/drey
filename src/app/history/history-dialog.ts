import { State } from '../states';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { DiffView } from '../diff-view';
import { I18nPipe, I18nService } from '../i18n';
import { ModalFocusDirective } from '../services/modal-focus.directive';
import { OverlayGuardDirective } from '../services/overlay-guard.directive';
import { HistoryService, historyOriginLabel } from './history.service';

interface EntryView {
  id: string;
  when: string;
  what: string;
}

/**
 * "File history…" (ADR-0060): the recorded earlier versions of the open
 * note on the left, the selected one against the editor's current text on
 * the right, and Restore. View-only; see `HistoryService`.
 */
@Component({
  selector: 'app-history-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ModalFocusDirective, OverlayGuardDirective, DiffView, I18nPipe, State],
  templateUrl: './history-dialog.html',
  styleUrl: './history-dialog.css',
  host: { '(document:keydown.escape)': 'close()' },
})
export class HistoryDialog {
  protected readonly history = inject(HistoryService);
  private readonly i18n = inject(I18nService);

  protected readonly rows = computed<EntryView[]>(() =>
    this.history.entries().map((entry) => ({
      id: entry.id,
      when: this.i18n.formatDateTime(new Date(entry.at)),
      what: historyOriginLabel(entry.origin),
    })),
  );

  protected readonly canRestore = computed<boolean>(() => {
    const content = this.history.selectedContent();
    return !this.history.locked() && content !== null && content !== this.history.current();
  });

  protected close(): void {
    if (this.history.target() !== null) {
      this.history.close();
    }
  }
}
