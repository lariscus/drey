import { ChangeDetectionStrategy, Component, ElementRef, effect, inject, input, output } from '@angular/core';
import { createIconElement } from '../icons/icon';
import { createStateElement, type StateKind } from './state-dom';

/**
 * `<app-state kind="empty" text="…" actionLabel="…" (action)="…" />` — the one
 * empty / loading / failed look (req-413). It draws `createStateElement`, the
 * same element `api.ui.state` hands to plugin panels.
 */
@Component({
  selector: 'app-state',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: '',
  styles: ':host { display: block; }',
})
export class State {
  readonly kind = input.required<StateKind>();
  readonly text = input<string>();
  readonly actionLabel = input<string>();
  readonly actionIcon = input<string>();
  readonly action = output<void>();

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  constructor() {
    effect(() => {
      const text = this.text();
      const label = this.actionLabel();
      const icon = this.actionIcon();
      const element = createStateElement(
        {
          kind: this.kind(),
          ...(text !== undefined ? { text } : {}),
          ...(label !== undefined
            ? { action: { label, ...(icon !== undefined ? { icon } : {}), run: () => this.action.emit() } }
            : {}),
        },
        (name) => createIconElement(name),
      );
      this.host.nativeElement.replaceChildren(element);
    });
  }
}
