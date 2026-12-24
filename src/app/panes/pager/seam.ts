import { ChangeDetectionStrategy, Component, ElementRef, Injector, afterNextRender, inject, input } from '@angular/core';
import { LayoutGestureService } from '../../services/layout-gesture.service';
import { followPointer } from '../../services/pointer-gesture';
import { PaneService } from '../pane.service';
import type { SeamLine } from './seam-line';
import { holdText } from './text-hold';

/** How far an arrow key moves the line. */
const KEY_STEP_PX = 24;

/**
 * The line between two columns or two areas (ADR-0156): dragged with the mouse, made even by a double-click, moved by the
 * arrow keys while it has the keyboard. Texts on the screen stay at their height while it moves.
 */
@Component({
  selector: 'app-seam',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="divider divider-x seam"
      role="separator"
      tabindex="0"
      aria-orientation="vertical"
      [attr.aria-label]="label()"
      [attr.aria-valuenow]="line().value().now"
      [attr.aria-valuemin]="line().value().min"
      [attr.aria-valuemax]="line().value().max"
      (pointerdown)="drag($event)"
      (dblclick)="even()"
      (keydown)="onKey($event)"
      (focus)="onFocus($event)"
    ></div>
  `,
  styleUrls: ['../../dock/divider.css', './seam.css'],
})
export class Seam {
  readonly line = input.required<SeamLine>();
  readonly label = input.required<string>();

  private readonly panes = inject(PaneService);
  private readonly gesture = inject(LayoutGestureService);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  /** What had the keyboard before the line got it. */
  private before: HTMLElement | null = null;

  /** The line follows the mouse; the caret stays where it is. */
  protected drag(event: PointerEvent): void {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    const held = this.line().hold();
    if (held === null) {
      return;
    }
    const from = event.clientX;
    const keep = this.holdTexts();
    this.gesture.set('columns', true);
    followPointer(event, {
      cursor: 'col-resize',
      move: (ev) => {
        held.moveTo(ev.clientX - from);
        keep();
      },
      end: () => {
        held.release();
        this.gesture.set('columns', false);
        keep();
      },
    });
  }

  protected even(): void {
    const keep = this.holdTexts();
    this.line().even();
    keep();
  }

  /** Left and right move the line; Enter and Escape give the keyboard back. */
  protected onKey(event: KeyboardEvent): void {
    if (event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      const keep = this.holdTexts();
      const held = this.line().hold();
      held?.moveTo(event.key === 'ArrowLeft' ? -KEY_STEP_PX : KEY_STEP_PX);
      held?.release();
      keep();
    } else if (event.key === 'Enter' || event.key === 'Escape') {
      this.leave();
    } else {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  }

  protected onFocus(event: FocusEvent): void {
    this.before = event.relatedTarget instanceof HTMLElement ? event.relatedTarget : null;
  }

  private leave(): void {
    const caret = document.querySelector<HTMLElement>(`[data-pane-id="${this.panes.focusedId()}"] .cm-content`);
    (this.before?.isConnected ? this.before : caret)?.focus({ preventScroll: true });
  }

  /** The function handed back puts the texts of all areas where they stand now, as soon as the next width is drawn. */
  private holdTexts(): () => void {
    const keep = holdText(this.host.closest<HTMLElement>('app-area-row, app-pane-pager') ?? this.host);
    return () => void afterNextRender(keep, { injector: this.injector });
  }
}
