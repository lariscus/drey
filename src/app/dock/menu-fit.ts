import { AfterViewInit, Directive, ElementRef, effect, inject, input } from '@angular/core';

/** Room kept between a menu and the window's edge. */
export const MENU_EDGE_PX = 8;

export interface MenuPoint {
  readonly x: number;
  readonly y: number;
}

export interface MenuSize {
  readonly width: number;
  readonly height: number;
}

export interface MenuPlacement {
  readonly left: number;
  readonly top: number;
  /** Set when the menu is taller than the window: it scrolls inside this height. */
  readonly maxHeight: number | null;
}

/**
 * Where a right-click menu opens (D-138): at the pointer; flipped above it, or to its left,
 * when it does not fit below or to the right; shifted in when neither side has room; capped
 * to the window's height, scrolling inside, when it is taller than the window.
 */
export function placeMenu(point: MenuPoint, size: MenuSize, viewport: MenuSize, edge: number = MENU_EDGE_PX): MenuPlacement {
  const room = viewport.height - 2 * edge;
  const capped = size.height > room;
  const height = capped ? room : size.height;
  let top = point.y;
  if (top + height > viewport.height - edge) {
    const above = point.y - height;
    top = above >= edge ? above : viewport.height - edge - height;
  }
  let left = point.x;
  if (left + size.width > viewport.width - edge) {
    const beside = point.x - size.width;
    left = beside >= edge ? beside : viewport.width - edge - size.width;
  }
  return { left: Math.max(edge, left), top: Math.max(edge, top), maxHeight: capped ? room : null };
}

/**
 * Where a submenu opens: its first row beside the row it belongs to, shifted up just as far as the window's lower
 * edge asks, capped to the window's height when it is taller. `top` is in window coordinates.
 */
export function placeSubmenu(rowTop: number, height: number, viewportHeight: number, edge: number = MENU_EDGE_PX): Pick<MenuPlacement, 'top' | 'maxHeight'> {
  const room = viewportHeight - 2 * edge;
  const lowest = viewportHeight - edge - Math.min(height, room);
  return { top: Math.min(rowTop, lowest), maxHeight: height > room ? room : null };
}

/** Puts a `.ctx-menu` where `placeMenu` says, once it is drawn and its size is known. */
@Directive({ selector: '[appMenuFit]', standalone: true })
export class MenuFitDirective implements AfterViewInit {
  readonly appMenuFit = input.required<MenuPoint>();
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private ready = false;

  constructor() {
    effect(() => {
      this.appMenuFit();
      if (this.ready) {
        this.place();
      }
    });
  }

  ngAfterViewInit(): void {
    this.ready = true;
    this.place();
  }

  private place(): void {
    const el = this.host.nativeElement;
    el.style.maxHeight = '';
    const placed = placeMenu(
      this.appMenuFit(),
      { width: el.offsetWidth, height: el.offsetHeight },
      { width: window.innerWidth, height: window.innerHeight },
    );
    el.style.left = `${placed.left}px`;
    el.style.top = `${placed.top}px`;
    el.style.maxHeight = placed.maxHeight === null ? '' : `${placed.maxHeight}px`;
    el.style.overflowY = placed.maxHeight === null ? '' : 'auto';
  }
}
