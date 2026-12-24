import { ChangeDetectionStrategy, Component, ElementRef, Injector, afterNextRender, computed, inject, input } from '@angular/core';
import { LayoutGestureService } from '../../services/layout-gesture.service';
import { followPointer } from '../../services/pointer-gesture';
import { PaneService } from '../pane.service';
import type { SeamAxis } from './area-lines';
import { PagerService } from './pager.service';
import type { SeamLine } from './seam-line';
import { holdText } from './text-hold';

/** How far an arrow key moves the line. */
const KEY_STEP_PX = 24;

/** The keys that move a line back and on. */
const KEYS: Readonly<Record<SeamAxis, readonly string[]>> = { x: ['ArrowLeft', 'ArrowRight'], y: ['ArrowUp', 'ArrowDown'] };

/**
 * The line between two columns or two areas (ADR-0156): dragged with the mouse, made even by a double-click, moved by the
 * arrow keys while it has the keyboard; the keys of the other direction go to a line that moves that way. Texts on the
 * screen stay at their height while a line beside them moves.
 */
@Component({
  selector: 'app-seam',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="divider seam"
      [class.divider-x]="axis() === 'x'"
      [class.divider-y]="axis() === 'y'"
      role="separator"
      tabindex="0"
      [attr.aria-orientation]="axis() === 'x' ? 'vertical' : 'horizontal'"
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
  /** `x`: it stands between two side by side; `y`: it lies between two above each other. */
  readonly axis = input<SeamAxis>('x');
  private readonly keys = computed(() => KEYS[this.axis()]);

  private readonly panes = inject(PaneService);
  private readonly pager = inject(PagerService);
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
    const at = (ev: PointerEvent): number => (this.axis() === 'x' ? ev.clientX : ev.clientY);
    const from = at(event);
    const keep = this.holdTexts();
    this.gesture.set('columns', true);
    followPointer(event, {
      cursor: this.axis() === 'x' ? 'col-resize' : 'row-resize',
      move: (ev) => {
        held.moveTo(at(ev) - from);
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

  /** The arrows along its axis move the line, the others go to a line of theirs; Enter and Escape give the keyboard back. */
  protected onKey(event: KeyboardEvent): void {
    if (event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }
    if (this.keys().includes(event.key)) {
      const keep = this.holdTexts();
      const held = this.line().hold();
      held?.moveTo(event.key === this.keys()[0] ? -KEY_STEP_PX : KEY_STEP_PX);
      held?.release();
      keep();
    } else if (Object.values(KEYS).flat().includes(event.key)) {
      this.pager.lines.ask(this.axis() === 'x' ? 'y' : 'x');
    } else if (event.key === 'Enter' || event.key === 'Escape') {
      this.leave();
    } else {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  }

  protected onFocus(event: FocusEvent): void {
    const from = event.relatedTarget;
    this.before = from instanceof HTMLElement && !from.classList.contains('seam') ? from : null;
  }

  private leave(): void {
    const caret = document.querySelector<HTMLElement>(`[data-pane-id="${this.panes.focusedId()}"] .cm-content`);
    (this.before?.isConnected ? this.before : caret)?.focus({ preventScroll: true });
  }

  /** The function handed back puts the texts of all areas where they stand now, as soon as the next width is drawn. A height wraps no text anew. */
  private holdTexts(): () => void {
    if (this.axis() === 'y') {
      return () => undefined;
    }
    const keep = holdText(this.host.closest<HTMLElement>('app-area-row, app-pane-pager') ?? this.host);
    return () => void afterNextRender(keep, { injector: this.injector });
  }
}
