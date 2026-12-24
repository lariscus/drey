import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { visibleLine, visibleText } from '../../../shared/visible-text';
import { DiffView } from '../diff-view';
import { ConfirmationService } from '../llm';
import { ModalFocusDirective } from '../services/modal-focus.directive';
import { OverlayGuardDirective } from '../services/overlay-guard.directive';

/**
 * The one confirmation dialog shared by the Actions system and chat
 * Ask-mode edits. Two previews, chosen by
 * `request.previewStyle`: `'localized'` shows an inline line-level diff
 * (long unchanged runs collapsed); `'document'` shows before / after side
 * by side. The "don't ask again for this action" checkbox flips the
 * originating trigger's `confirm` toggle -- same state as Settings.
 *
 * View-only: the state and the "don't ask again" wiring live in
 * `ConfirmationService` / `SettingsService`; the diff itself is the shared
 * `DiffView`.
 */
@Component({
  selector: 'app-confirmation-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ModalFocusDirective, OverlayGuardDirective, DiffView],
  templateUrl: './confirmation-dialog.html',
  styleUrl: './confirmation-dialog.css',
  host: { '(document:keydown.escape)': 'onCancel()' },
})
export class ConfirmationDialog {
  protected readonly confirmation = inject(ConfirmationService);
  protected readonly pending = this.confirmation.pending;
  /** The request with characters that make a text look like another one written out: paths and texts come from files and models. */
  protected readonly shown = computed(() => {
    const request = this.pending();
    if (request === null) {
      return null;
    }
    const { title, summary, reason, before, after } = request;
    return { ...request, title: visibleLine(title), summary: visibleLine(summary ?? ''), reason: visibleLine(reason ?? ''), before: visibleText(before), after: visibleText(after) };
  });

  protected onConfirm(): void {
    this.confirmation.confirm();
  }

  protected onCancel(): void {
    if (this.pending()) {
      this.confirmation.cancel();
    }
  }
}
