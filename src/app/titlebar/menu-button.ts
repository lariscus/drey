import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterRenderEffect, computed, inject, signal, viewChild } from '@angular/core';
import { Icon } from '../icons/icon';
import { placeSubmenu } from '../dock';
import { I18nPipe } from '../i18n';
import { OverlayGuardDirective } from '../services/overlay-guard.directive';
import { MenuService, type MenuDef, type MenuId, type MenuItem } from './menu.service';
import { accessKeyOf, menuIdForAccessKey, splitAccessKey } from './menu-access';
import { insideTerminal } from '../../../shared/terminal/keys';

/**
 * The title bar's menu button (req-493): one icon that opens
 * File / Edit / Selection / View / Help as a list, each row's submenu beside
 * it. The Windows menu-bar convention stays: Alt alone opens the list with
 * File highlighted, Alt+F / E / S / V / H open that submenu directly (the
 * access letters are underlined while Alt is held), the arrows walk the list
 * and its submenu, Enter runs, Escape closes. In a narrow title bar the list
 * starts with Go back and Go forward.
 */
@Component({
  selector: 'app-menu-button',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, I18nPipe, OverlayGuardDirective],
  templateUrl: './menu-button.html',
  styleUrl: './menu-button.css',
})
export class MenuButton {
  protected readonly menu = inject(MenuService);

  /** Alt is held: the access letters show. */
  protected readonly altHeld = signal(false);
  /** The highlighted row of the list (keyboard), as a menu id. */
  protected readonly cursor = signal<MenuId | null>(null);
  /** The highlighted row of the open submenu (keyboard), or -1. */
  protected readonly subCursor = signal(-1);
  /** The open submenu's top, beside its row of the list. */
  protected readonly subTop = signal(0);

  private readonly list = viewChild<ElementRef<HTMLElement>>('list');
  private readonly sub = viewChild<ElementRef<HTMLElement>>('sub');
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly split = splitAccessKey;
  protected readonly accessKey = accessKeyOf;

  protected readonly current = computed<MenuDef | null>(
    () => this.menu.menus().find((m) => m.id === this.menu.open()) ?? null,
  );

  /** Alt pressed alone, with nothing else between its press and release. */
  private altArmed = false;

  constructor() {
    afterRenderEffect(() => {
      this.current();
      this.subCursor();
      this.fitSub(this.subTop());
    });
    const onKeyDown = (event: KeyboardEvent): void => this.onWindowKeyDown(event);
    const onKeyUp = (event: KeyboardEvent): void => this.onWindowKeyUp(event);
    const onBlur = (): void => {
      this.altArmed = false;
      this.altHeld.set(false);
    };
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('blur', onBlur);
    inject(DestroyRef).onDestroy(() => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('blur', onBlur);
    });
  }

  protected toggleRoot(): void {
    const opening = !this.menu.rootOpen();
    this.menu.toggleRoot();
    this.cursor.set(opening ? 'file' : null);
    this.subCursor.set(-1);
  }

  protected hoverRow(id: MenuId, event: MouseEvent): void {
    this.cursor.set(id);
    this.subCursor.set(-1);
    this.placeSub(event.currentTarget as HTMLElement);
    this.menu.hover(id);
  }

  protected clickRow(id: MenuId, event: MouseEvent): void {
    this.placeSub(event.currentTarget as HTMLElement);
    this.cursor.set(id);
    if (this.menu.open() !== id) {
      this.menu.toggle(id);
    }
  }

  protected run(row: MenuItem): void {
    if (row.run !== undefined) {
      row.run();
      this.menu.close();
    }
  }

  protected close(): void {
    this.menu.close();
    this.cursor.set(null);
    this.subCursor.set(-1);
  }

  private placeSub(row: HTMLElement): void {
    const list = row.closest('.mb-list');
    this.subTop.set(list === null ? 0 : row.getBoundingClientRect().top - list.getBoundingClientRect().top);
  }

  /**
   * Keeps the whole submenu in the window, before it is painted. The View menu is taller than a small window has
   * room below its row: its last rows lay outside, and the page could scroll away under the pointer.
   */
  private fitSub(rowTop: number): void {
    const list = this.list()?.nativeElement;
    const sub = this.sub()?.nativeElement;
    if (list === undefined || sub === undefined) {
      return;
    }
    // From the layout, not from the list's own rectangle: that one still moves while the menu fades in.
    const listTop = this.host.nativeElement.getBoundingClientRect().top + list.offsetTop;
    const scrolled = sub.scrollTop;
    sub.style.maxHeight = '';
    const placed = placeSubmenu(listTop + rowTop, sub.offsetHeight, window.innerHeight);
    sub.style.top = `${placed.top - listTop}px`;
    sub.style.maxHeight = placed.maxHeight === null ? '' : `${placed.maxHeight}px`;
    sub.style.overflowY = placed.maxHeight === null ? '' : 'auto';
    if (placed.maxHeight !== null) {
      sub.scrollTop = scrolled;
      sub.querySelector('.row.cursor')?.scrollIntoView({ block: 'nearest' });
    }
  }

  private onWindowKeyDown(event: KeyboardEvent): void {
    // Programs in a terminal use Alt: it opens no menu there.
    if (insideTerminal(event.target) && !this.menu.rootOpen()) {
      this.altArmed = false;
      return;
    }
    if (event.key === 'Alt') {
      this.altArmed = !event.repeat && !event.ctrlKey && !event.shiftKey && !event.metaKey;
      this.altHeld.set(true);
      return;
    }
    this.altArmed = false;
    if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
      const id = menuIdForAccessKey(event.key, this.menu.menus());
      if (id !== null) {
        event.preventDefault();
        event.stopPropagation();
        this.openSub(id, true);
        return;
      }
    }
    if (this.menu.rootOpen()) {
      this.onMenuKey(event);
    }
  }

  private onWindowKeyUp(event: KeyboardEvent): void {
    if (event.key !== 'Alt' || insideTerminal(event.target)) {
      return;
    }
    this.altHeld.set(false);
    if (this.altArmed) {
      this.altArmed = false;
      event.preventDefault();
      this.toggleRoot();
    }
  }

  private openSub(id: MenuId, highlightFirst: boolean): void {
    this.cursor.set(id);
    this.subTop.set(this.rowTop(id));
    this.menu.rootOpen.set(true);
    this.menu.open.set(id);
    this.subCursor.set(highlightFirst ? this.nextItem(-1, 1) : -1);
  }

  /** The list's rows are 28 px apart, after the history rows in compact mode. */
  private rowTop(id: MenuId): number {
    const index = this.menu.menus().findIndex((m) => m.id === id);
    const offset = this.menu.compact() ? 2 * 28 + 9 : 0;
    return 4 + offset + Math.max(0, index) * 28;
  }

  private onMenuKey(event: KeyboardEvent): void {
    const menus = this.menu.menus();
    const at = menus.findIndex((m) => m.id === this.cursor());
    const sub = this.current();
    switch (event.key) {
      case 'Escape':
        this.close();
        break;
      case 'ArrowDown':
      case 'ArrowUp': {
        const step = event.key === 'ArrowDown' ? 1 : -1;
        if (sub !== null && this.subCursor() >= 0) {
          this.subCursor.set(this.nextItem(this.subCursor(), step));
        } else {
          const next = menus[(at + step + menus.length) % menus.length];
          this.cursor.set(next.id);
          if (sub !== null) {
            this.openSub(next.id, false);
          }
        }
        break;
      }
      case 'ArrowRight':
        if (this.cursor() !== null) {
          this.openSub(this.cursor() as MenuId, true);
        }
        break;
      case 'ArrowLeft':
        this.menu.open.set(null);
        this.subCursor.set(-1);
        break;
      case 'Enter': {
        const row = sub?.rows[this.subCursor()];
        if (row !== undefined && row.kind === 'item') {
          this.run(row);
        } else if (this.cursor() !== null) {
          this.openSub(this.cursor() as MenuId, true);
        }
        break;
      }
      default: {
        const id = menuIdForAccessKey(event.key, menus);
        if (id === null) {
          return;
        }
        this.openSub(id, true);
      }
    }
    event.preventDefault();
    event.stopPropagation();
  }

  /** The next enabled item of the open submenu from `from`, stepping `step`. */
  private nextItem(from: number, step: number): number {
    const rows = this.current()?.rows ?? this.menu.menus().find((m) => m.id === this.menu.open())?.rows ?? [];
    for (let i = 1; i <= rows.length; i++) {
      const at = (from + step * i + rows.length * 2) % rows.length;
      const row = rows[at];
      if (row !== undefined && row.kind === 'item' && row.run !== undefined) {
        return at;
      }
    }
    return -1;
  }
}
