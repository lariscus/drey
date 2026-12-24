import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  effect,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { Icon } from '../icons/icon';

/** The fade where a row is cut, about one and a half characters of the chrome type. */
const FADE_PX = 11;
/** How much of the visible row one click on an arrow scrolls. */
const STEP = 0.66;

/**
 * A row that scrolls sideways when its content no longer fits (req-497, board *Tab overflow*): the
 * tab row and the dock's icon strips. Everything fits: no arrows. It overflows: both ‹ › show in
 * slots of 24 px of their own and stay put while the row scrolls, flat — white while they can be
 * pressed, grey and dead (`disabled`) at the end they cannot go to. Content cut by an arrow fades
 * out over about 1.5 characters; at an end, where nothing is cut, it does not. The wheel scrolls
 * the row, and `revealKey` brings the element `revealSelector` names into view whenever it changes
 * (the tab that became active).
 */
@Component({
  selector: 'app-scroll-strip',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  template: `
    @if (overflowing()) {
      <button
        type="button"
        class="sa left"
        [disabled]="!canLeft()"
        [attr.aria-disabled]="!canLeft()"
        [attr.aria-label]="leftLabel()"
        [title]="leftLabel()"
        (mousedown)="$event.stopPropagation()"
        (click)="step(-1)"
      >
        <app-icon name="chevron-left" />
      </button>
    }
    <div
      #scroller
      class="scroller"
      [class.over]="overflowing()"
      [class.cut-left]="overflowing() && canLeft()"
      [class.cut-right]="overflowing() && canRight()"
      (scroll)="measure()"
      (wheel)="onWheel($event)"
    >
      <ng-content />
    </div>
    @if (overflowing()) {
      <button
        type="button"
        class="sa right"
        [disabled]="!canRight()"
        [attr.aria-disabled]="!canRight()"
        [attr.aria-label]="rightLabel()"
        [title]="rightLabel()"
        (mousedown)="$event.stopPropagation()"
        (click)="step(1)"
      >
        <app-icon name="chevron-right" />
      </button>
    }
  `,
  styleUrl: './scroll-strip.css',
})
export class ScrollStrip {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly scroller = viewChild.required<ElementRef<HTMLElement>>('scroller');

  /** The arrows' names, already translated. */
  readonly leftLabel = input.required<string>();
  readonly rightLabel = input.required<string>();
  /** Changes whenever `revealSelector`'s element should be brought into view. */
  readonly revealKey = input<unknown>(null);
  readonly revealSelector = input<string>('');

  protected readonly overflowing = signal(false);
  protected readonly canLeft = signal(false);
  protected readonly canRight = signal(false);

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const el = this.scroller().nativeElement;
      this.measure();
      if (typeof ResizeObserver !== 'undefined') {
        const resize = new ResizeObserver(() => this.measure());
        resize.observe(this.host.nativeElement);
        resize.observe(el);
        destroyRef.onDestroy(() => resize.disconnect());
      }
      if (typeof MutationObserver !== 'undefined') {
        const mutate = new MutationObserver(() => this.measure());
        mutate.observe(el, { childList: true, subtree: true, characterData: true });
        destroyRef.onDestroy(() => mutate.disconnect());
      }
    });
    effect(() => {
      this.revealKey();
      const selector = this.revealSelector();
      if (selector !== '') {
        // After the row has drawn the new state.
        setTimeout(() => this.reveal(selector));
      }
    });
  }

  /** Reads the row's geometry into the three signals. */
  measure(): void {
    const el = this.scroller().nativeElement;
    // Content wider than the whole strip: the row's own box shrinks by the arrows once they show, so
    // the test is against the host, which does not move.
    const over = el.scrollWidth > this.host.nativeElement.clientWidth + 1;
    this.overflowing.set(over);
    this.canLeft.set(over && el.scrollLeft > 1);
    this.canRight.set(over && el.scrollLeft + el.clientWidth < el.scrollWidth - 1);
  }

  protected step(direction: -1 | 1): void {
    const el = this.scroller().nativeElement;
    const reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollBy({ left: direction * el.clientWidth * STEP, behavior: reduced ? 'auto' : 'smooth' });
  }

  protected onWheel(event: WheelEvent): void {
    if (!this.overflowing() || event.deltaX !== 0 || event.deltaY === 0) {
      return;
    }
    event.preventDefault();
    this.scroller().nativeElement.scrollLeft += event.deltaY;
  }

  /** Scrolls the least that shows the element whole, clear of the fades. */
  private reveal(selector: string): void {
    const el = this.scroller().nativeElement;
    const target = el.querySelector<HTMLElement>(selector);
    if (target === null || !this.overflowing()) {
      return;
    }
    const left = target.offsetLeft;
    const right = left + target.offsetWidth;
    if (left < el.scrollLeft + FADE_PX) {
      el.scrollLeft = Math.max(0, left - FADE_PX);
    } else if (right > el.scrollLeft + el.clientWidth - FADE_PX) {
      el.scrollLeft = right - el.clientWidth + FADE_PX;
    }
    this.measure();
  }
}
