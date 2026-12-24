// @vitest-environment jsdom
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { MenuFitDirective, placeMenu, placeSubmenu } from './menu-fit';

const VIEW = { width: 800, height: 600 };
const MENU = { width: 180, height: 260 };

describe('placeMenu', () => {
  it('opens at the pointer when it fits', () => {
    expect(placeMenu({ x: 100, y: 100 }, MENU, VIEW)).toEqual({ left: 100, top: 100, maxHeight: null });
  });

  it('opens upward from a pointer in the lower half', () => {
    const placed = placeMenu({ x: 100, y: 500 }, MENU, VIEW);
    expect(placed.top).toBe(240);
    expect(placed.top + MENU.height).toBeLessThanOrEqual(VIEW.height);
  });

  it('opens to the left of a pointer near the right edge', () => {
    const placed = placeMenu({ x: 780, y: 100 }, MENU, VIEW);
    expect(placed.left).toBe(600);
    expect(placed.left + MENU.width).toBeLessThanOrEqual(VIEW.width);
  });

  it('shifts in when neither side has room', () => {
    const placed = placeMenu({ x: 100, y: 200 }, { width: 180, height: 380 }, VIEW);
    expect(placed.top + 380).toBeLessThanOrEqual(VIEW.height);
    expect(placed.top).toBeGreaterThanOrEqual(0);
  });

  it('caps a menu taller than the window and keeps it inside', () => {
    const placed = placeMenu({ x: 100, y: 300 }, { width: 180, height: 900 }, VIEW);
    expect(placed.maxHeight).toBe(584);
    expect(placed.top).toBe(8);
    expect(placed.top + (placed.maxHeight ?? 0)).toBeLessThanOrEqual(VIEW.height);
  });
});

describe('placeSubmenu', () => {
  it('opens beside its row when it fits', () => {
    expect(placeSubmenu(125, 300, 600)).toEqual({ top: 125, maxHeight: null });
  });

  it('shifts up only as far as the lower edge asks', () => {
    expect(placeSubmenu(125, 500, 600)).toEqual({ top: 92, maxHeight: null });
  });

  it('caps a submenu taller than the window', () => {
    expect(placeSubmenu(125, 900, 600)).toEqual({ top: 8, maxHeight: 584 });
  });
});

@Component({
  imports: [MenuFitDirective],
  template: '<div class="ctx-menu" [appMenuFit]="at()"></div>',
})
class Host {
  at = signal({ x: 100, y: 500 });
}

/** Sizes jsdom does not have; the specs of one worker share the window, so each goes back. */
const undo: (() => void)[] = [];
function size(target: object, name: string, value: number): void {
  const before = Object.getOwnPropertyDescriptor(target, name);
  Object.defineProperty(target, name, { value, configurable: true });
  undo.push(() => (before === undefined ? Reflect.deleteProperty(target, name) : Object.defineProperty(target, name, before)));
}

afterEach(() => {
  undo.splice(0).forEach((back) => back());
});

describe('MenuFitDirective', () => {
  it('places the drawn menu inside the window', () => {
    size(window, 'innerWidth', VIEW.width);
    size(window, 'innerHeight', VIEW.height);
    size(HTMLElement.prototype, 'offsetWidth', MENU.width);
    size(HTMLElement.prototype, 'offsetHeight', MENU.height);
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const el = fixture.nativeElement.querySelector('.ctx-menu') as HTMLElement;
    expect(el.style.top).toBe('240px');
    fixture.componentInstance.at.set({ x: 790, y: 50 });
    fixture.detectChanges();
    TestBed.tick();
    expect(el.style.left).toBe('610px');
    expect(el.style.top).toBe('50px');
  });
});
