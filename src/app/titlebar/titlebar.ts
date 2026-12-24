import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, inject } from '@angular/core';
import { DockService, type DockSide } from '../dock';
import { DocHistoryService } from '../services/doc-history.service';
import { I18nService } from '../i18n';
import { KeybindingService } from '../keybindings';
import { Icon } from '../icons/icon';
import { ViewService } from '../views';
import { ViewSwitcher } from './view-switcher';
import { MenuButton } from './menu-button';
import { MenuService } from './menu.service';
import { WindowChromeService } from './window-chrome.service';

/**
 * Below this width the title bar is "compact" (rule 3): back and
 * forward move into the menu. The inactive views fold into the chevron
 * earlier, by the view switcher's own measurement.
 */
export const COMPACT_TITLEBAR_WIDTH = 760;

/**
 * The custom title bar (the window is frameless): the
 * menu button, back and forward, the views as segments in the centre between
 * two drag areas, the left / bottom / right dock toggles and the window
 * controls. No logo. The bar itself is a drag region; interactive children
 * opt out with `no-drag`. On macOS the controls are hidden — the system
 * traffic lights sit there.
 */
@Component({
  selector: 'app-titlebar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, MenuButton, NgTemplateOutlet, ViewSwitcher],
  templateUrl: './titlebar.html',
  styleUrl: './titlebar.css',
})
export class Titlebar {
  protected readonly chrome = inject(WindowChromeService);
  protected readonly dock = inject(DockService);
  protected readonly history = inject(DocHistoryService);
  protected readonly keys = inject(KeybindingService);
  protected readonly menu = inject(MenuService);
  protected readonly i18n = inject(I18nService);
  protected readonly views = inject(ViewService);

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const destroy = inject(DestroyRef);
    afterNextRender(() => {
      const measure = (): void => this.menu.compact.set(host.clientWidth > 0 && host.clientWidth < COMPACT_TITLEBAR_WIDTH);
      measure();
      if (typeof ResizeObserver !== 'undefined') {
        const observer = new ResizeObserver(measure);
        observer.observe(host);
        destroy.onDestroy(() => observer.disconnect());
      }
    });
  }

  /**
   * An empty dock has nothing to fold; its toggle is disabled. The toggles follow a plugin view's declaration
   * (SDK 1.124, req-745): a region it leaves out holds no panel, and while a view in the whole space is open
   * all three are disabled -- no dock is drawn.
   */
  protected hasPanels(side: DockSide): boolean {
    if (this.views.wholeSpace()) {
      return false;
    }
    switch (side) {
      case 'left':
        return this.dock.hasLeft();
      case 'right':
        return this.dock.hasRight();
      case 'bottom':
        return this.dock.hasBottom();
    }
  }

  /** An open dock is drawn in full ink, a folded one dimmed (board *Titlebar* F). */
  protected isOn(side: DockSide): boolean {
    return side === 'bottom' ? this.dock.bottomOpen() : !this.dock.sideFolded(side);
  }

  protected toggle(side: DockSide): void {
    if (side === 'bottom') {
      this.dock.toggleBottom();
    } else {
      this.dock.toggleSide(side);
    }
  }

  protected toggleLabel(side: DockSide): string {
    return `${this.isOn(side) ? 'Hide' : 'Show'} ${side} dock`;
  }

  /**
   * The toggle's tooltip (req-742): a dock the window folded says why it is folded, so the
   * dimmed toggle does not read as one he has to hunt for. The label stays the action alone.
   */
  protected toggleTitle(side: DockSide): string {
    const label = this.toggleLabel(side);
    return (side === 'left' || side === 'right') && this.dock.windowFolded(side)
      ? `${label} — ${this.i18n.t('dock.toggle.window_folded')}`
      : label;
  }
}
