import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  effect,
  inject,
  viewChild,
} from '@angular/core';
import { ConfirmDialogService } from '../services/confirm-dialog.service';
import { ModalFocusDirective } from '../services/modal-focus.directive';
import { OverlayGuardDirective } from '../services/overlay-guard.directive';

/**
 * The generic confirm/message dialog (`ConfirmDialogService`'s UI,
 * view-only and always mounted -- `@if (current())` gates the backdrop +
 * dialog, the same pattern as the Exit prompt). It replaced the renderer's
 * native `confirm()`/`alert()`, which break Windows keyboard focus after
 * being dismissed (electron#41602: no caret, typing dead until an
 * Alt+Tab round trip).
 */
@Component({
  selector: 'app-confirm-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ModalFocusDirective, OverlayGuardDirective],
  templateUrl: './confirm-dialog.html',
  styleUrl: './confirm-dialog.css',
  host: { '(document:keydown.escape)': 'service.cancel()' },
})
export class ConfirmDialog {
  protected readonly service = inject(ConfirmDialogService);

  /** The confirm/OK button -- focused when a dialog opens, so Enter accepts; one nobody asked for focuses *Cancel*. */
  private readonly confirmButton = viewChild<ElementRef<HTMLButtonElement>>('confirmButton');
  private readonly cancelButton = viewChild<ElementRef<HTMLButtonElement>>('cancelButton');

  constructor() {
    effect(() => {
      if (!this.confirmButton()) {
        return;
      }
      // Once the @if has painted the dialog into the DOM.
      setTimeout(() => (this.service.current()?.unasked ? this.cancelButton() : this.confirmButton())?.nativeElement.focus());
    });
  }
}
