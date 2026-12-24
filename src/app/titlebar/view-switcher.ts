import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { I18nPipe, I18nService } from '../i18n';
import { Icon } from '../icons/icon';
import { KeybindingService } from '../keybindings';
import { OverlayGuardDirective } from '../services/overlay-guard.directive';
import { ViewService, type ViewDef } from '../views';
import { DRAG_MIN, fitViews } from './view-fit';

/** The one views menu: where it sits and the view its commands act on. */
interface ViewMenu {
  readonly view: ViewDef;
  readonly x: number;
  readonly y: number;
}

/**
 * The title bar's views (ADR-0089; req-434/439, board `titlebar.html` variant F):
 * the saved views as a segmented control in the centre -- one click switches
 * (D-6: switching never changes a view), the orange Needs-you dot on a view
 * that shows such a ticket -- and a chevron at its end. The chevron, a
 * right-click on a view and the menu bar's *Views* open the ONE views menu: the
 * views (the active one checked), then New view from this layout, Save changes,
 * Reset to saved, Rename, and Delete in the danger ink, all acting on the view
 * the menu was opened for. Also hosts the name field of a new or renamed view.
 */
@Component({
  selector: 'app-view-switcher',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, Icon, OverlayGuardDirective],
  templateUrl: './view-switcher.html',
  styleUrl: './view-switcher.css',
  host: { '(document:keydown.escape)': 'onEscape()' },
})
export class ViewSwitcher {
  protected readonly views = inject(ViewService);
  protected readonly keys = inject(KeybindingService);
  private readonly i18n = inject(I18nService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly menu = signal<ViewMenu | null>(null);
  protected readonly rejected = signal(false);
  /** The room the segments have, in px; unknown (everything shown) until measured. */
  protected readonly available = signal(Number.POSITIVE_INFINITY);

  protected readonly shown = computed<readonly ViewDef[]>(() => {
    const all = this.views.views();
    const activeIndex = all.findIndex((v) => v.id === this.views.activeId());
    return fitViews(all.map((v) => v.label), activeIndex, this.available()).map((i) => all[i]);
  });
  private readonly nameInput = viewChild<ElementRef<HTMLInputElement>>('name');
  private readonly menuEl = viewChild<ElementRef<HTMLElement>>('menuEl');
  private readonly menuButton = viewChild<ElementRef<HTMLButtonElement>>('menuButton');

  constructor() {
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(() => this.measure());
      observer.observe(this.host.nativeElement);
    }
    // The menu bar's *Views* asks for the same menu, at the chevron.
    let seen = this.views.menuRequests();
    effect(() => {
      const requested = this.views.menuRequests();
      if (requested !== seen) {
        seen = requested;
        untracked(() => this.openFromButton());
      }
    });
    effect(() => {
      const input = this.nameInput();
      if (input !== undefined) {
        input.nativeElement.focus();
        input.nativeElement.select();
      }
    });
    effect(() => {
      const el = this.menuEl();
      if (el !== undefined && this.menu() !== null) {
        this.items(el.nativeElement)[0]?.focus();
      }
    });
  }

  private measure(): void {
    // Two drag areas of at least DRAG_MIN beside the segments stay free (rule 3).
    const width = this.host.nativeElement.clientWidth;
    this.available.set(width > 0 ? Math.max(0, width - 2 * DRAG_MIN) : Number.POSITIVE_INFINITY);
  }

  protected titleOf(view: ViewDef): string {
    const base = this.isUnsaved(view) ? this.i18n.t('views.unsaved_title', { view: view.label }) : view.label;
    const index = this.views.views().findIndex((v) => v.id === view.id);
    return this.keys.titled(base, `view.switch.${index + 1}`);
  }

  protected isUnsaved(view: ViewDef): boolean {
    return this.views.modified() && view.id === this.views.activeId();
  }

  protected onContextMenu(event: MouseEvent, view: ViewDef): void {
    event.preventDefault();
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    this.menu.set({ view, x: this.clampX(event.clientX), y: rect.bottom + 3 });
  }

  /** The chevron (or the menu bar's *Views*): the menu for the active view, under the chevron. */
  protected openFromButton(): void {
    if (this.menu() !== null) {
      this.closeMenu();
      return;
    }
    const rect = this.menuButton()?.nativeElement.getBoundingClientRect();
    this.menu.set({ view: this.views.active(), x: this.clampX(rect?.left ?? 8), y: (rect?.bottom ?? 36) + 3 });
  }

  protected onSegmentKey(event: KeyboardEvent): void {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') {
      return;
    }
    const segs = Array.from(this.host.nativeElement.querySelectorAll<HTMLButtonElement>('.vs-seg'));
    const at = segs.indexOf(event.target as HTMLButtonElement);
    if (at < 0) {
      return;
    }
    event.preventDefault();
    segs[(at + (event.key === 'ArrowRight' ? 1 : -1) + segs.length) % segs.length]?.focus();
  }

  protected onMenuKey(event: KeyboardEvent): void {
    const el = this.menuEl()?.nativeElement;
    if (el === undefined) {
      return;
    }
    const items = this.items(el);
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    const move = (to: number): void => {
      event.preventDefault();
      items[(to + items.length) % items.length]?.focus();
    };
    switch (event.key) {
      case 'ArrowDown':
        return move(at + 1);
      case 'ArrowUp':
        return move(at < 0 ? items.length - 1 : at - 1);
      case 'Home':
        return move(0);
      case 'End':
        return move(items.length - 1);
      case 'Escape':
        event.preventDefault();
        this.closeMenu();
        return;
      case 'Tab':
        this.closeMenu();
        return;
    }
  }

  private clampX(x: number): number {
    return Math.max(8, Math.min(x, window.innerWidth - 302));
  }

  private items(menu: HTMLElement): HTMLButtonElement[] {
    return Array.from(menu.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
  }

  /** Escape closes the menu wherever the focus is (it is lost when the menu swaps its rows). */
  protected onEscape(): void {
    if (this.menu() !== null) {
      this.closeMenu();
    }
  }

  protected closeMenu(): void {
    this.menu.set(null);
  }

  protected pick(view: ViewDef): void {
    this.closeMenu();
    this.views.switchTo(view.id);
  }

  protected newView(): void {
    this.closeMenu();
    this.views.openSavePrompt();
  }

  protected rename(view: ViewDef): void {
    this.closeMenu();
    this.views.openRenamePrompt(view.id);
  }

  protected save(): void {
    this.closeMenu();
    this.views.saveActive();
  }

  protected reset(): void {
    this.closeMenu();
    void this.views.revertActive();
  }

  protected remove(view: ViewDef): void {
    this.closeMenu();
    void this.views.remove(view.id);
  }

  protected commit(value: string): void {
    this.rejected.set(!this.views.commitPrompt(value));
  }

  protected cancel(): void {
    this.rejected.set(false);
    this.views.cancelPrompt();
  }
}
