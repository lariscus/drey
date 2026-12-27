import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, inject, input, signal, viewChild } from '@angular/core';
import type { MetaBarMenu, MetaBarMenuEntry } from '../../../../shared/plugin-api/renderer';
import { I18nService } from '../../i18n';
import { Icon, isIconName } from '../../icons/icon';
import { OverlayGuardDirective } from '../../services/overlay-guard.directive';

/** How wide the head must be for the button's words beside the bar of a changed note, the one of the proposals, or both; under it, its number alone. */
export const menuWordsPx = (changed: boolean, proposed: boolean): number => (changed && proposed ? 1200 : changed || proposed ? 760 : 0);
/** What a bar in the same head gives up beside the button: the button's own width, and what its long count then lacks. */
export const MENU_SHORT_PX = 100;
const WIDTH = 360;
/** What stays free between the menu and the window's edge. */
const EDGE = 8;

/** A plugin's menu in the head of a document (SDK 1.245): one button with its words, and under it what can be started. */
@Component({
  selector: 'app-meta-bar-menu',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, OverlayGuardDirective],
  templateUrl: './meta-bar-menu.html',
  styleUrl: './meta-bar-menu.css',
  host: { '(document:keydown.escape)': 'close()' },
})
export class MetaBarMenuButton {
  readonly menu = input.required<MetaBarMenu>();
  /** The width of the head from which the button shows its words. */
  readonly wordsFrom = input(0);

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly i18n = inject(I18nService);
  private readonly injector = inject(Injector);
  private readonly head = viewChild.required<ElementRef<HTMLButtonElement>>('head');

  private readonly room = signal(Number.POSITIVE_INFINITY);
  protected readonly count = computed(() => (this.room() < this.wordsFrom() ? this.menu().params?.['count'] : undefined));
  protected readonly at = signal<{ readonly x: number; readonly y: number; readonly width: number } | null>(null);
  protected readonly icon = computed(() => {
    const { icon } = this.menu();
    return icon !== undefined && isIconName(icon) ? icon : null;
  });

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const row = this.host.nativeElement.closest<HTMLElement>('.chrome');
      if (row !== null && typeof ResizeObserver !== 'undefined') {
        const observer = new ResizeObserver(() => this.room.set(row.clientWidth));
        observer.observe(row);
        destroyRef.onDestroy(() => observer.disconnect());
      }
    });
  }

  protected label(key: string): string {
    return this.i18n.lookup(key, this.menu().params);
  }

  protected toggle(): void {
    if (this.at() !== null) {
      this.close();
      return;
    }
    const rect = this.head().nativeElement.getBoundingClientRect();
    const width = Math.min(WIDTH, window.innerWidth - 2 * EDGE);
    this.at.set({ x: Math.max(EDGE, Math.min(rect.left, window.innerWidth - width - EDGE)), y: rect.bottom + 2, width });
    afterNextRender(() => this.rows()[0]?.focus({ preventScroll: true }), { injector: this.injector });
  }

  protected close(): void {
    if (this.at() !== null) {
      this.at.set(null);
      this.head().nativeElement.focus({ preventScroll: true });
    }
  }

  protected run(entry: MetaBarMenuEntry): void {
    if (entry.disabled === undefined) {
      this.close();
      entry.run();
    }
  }

  protected move(event: KeyboardEvent): void {
    const by = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    const rows = this.rows();
    if (by !== 0 && rows.length > 0) {
      event.preventDefault();
      rows[(rows.indexOf(document.activeElement as HTMLElement) + by + rows.length) % rows.length]!.focus();
    }
  }

  private rows(): HTMLElement[] {
    return [...this.host.nativeElement.querySelectorAll<HTMLElement>('[role="menuitem"]')];
  }
}
