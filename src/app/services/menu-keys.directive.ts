import { AfterViewInit, Directive, ElementRef, OnDestroy, inject, output } from '@angular/core';

/**
 * Put `(appMenuKeys)` on the `role="menu"` element of a menu a button opens: its first row gets the focus, the arrow
 * keys walk the rows, Escape and Tab ask to close it. The focus goes back to where it was when the menu is gone,
 * unless a row's action or a press took it elsewhere.
 */
@Directive({ selector: '[appMenuKeys]', host: { '(keydown)': 'onKey($event)' } })
export class MenuKeysDirective implements AfterViewInit, OnDestroy {
  /** Escape or Tab: close the menu. */
  readonly appMenuKeys = output<void>();
  private readonly menu = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly before = document.activeElement;

  ngAfterViewInit(): void {
    this.rows()[0]?.focus({ preventScroll: true });
  }

  ngOnDestroy(): void {
    if (this.menu.contains(document.activeElement) && this.before instanceof HTMLElement) {
      this.before.focus({ preventScroll: true });
    }
  }

  protected onKey(event: KeyboardEvent): void {
    if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault();
      event.stopPropagation();
      this.appMenuKeys.emit();
      return;
    }
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (step === 0) {
      return;
    }
    event.preventDefault();
    const rows = this.rows();
    const at = rows.indexOf(document.activeElement as HTMLButtonElement);
    rows[(at + step + rows.length) % rows.length]?.focus();
  }

  private rows(): HTMLButtonElement[] {
    return [...this.menu.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
  }
}
