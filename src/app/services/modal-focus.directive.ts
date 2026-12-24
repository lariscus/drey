import { Directive, ElementRef, OnDestroy, inject } from '@angular/core';
import { holdModalFocus } from '@cards/modal-focus';

/**
 * Put `appModalFocus` on the `role="dialog"` element of every modal dialog. The element is `@if`-gated, so its
 * lifetime is "the dialog is open": Tab stays inside it and focus goes back when it closes (`libs/cards/src/modal-focus.ts`).
 */
@Directive({ selector: '[appModalFocus]' })
export class ModalFocusDirective implements OnDestroy {
  private readonly release = holdModalFocus(inject<ElementRef<HTMLElement>>(ElementRef).nativeElement);

  ngOnDestroy(): void {
    this.release();
  }
}
