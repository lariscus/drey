import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MenuButton } from './menu-button';
import { MenuService } from './menu.service';
import { menuIdForAccessKey } from './menu-access';

describe('MenuButton', () => {
  let fixture: ComponentFixture<MenuButton>;
  let menu: MenuService;

  const root = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const key = (type: 'keydown' | 'keyup', k: string, init: KeyboardEventInit = {}): void => {
    window.dispatchEvent(new KeyboardEvent(type, { key: k, bubbles: true, cancelable: true, ...init }));
    fixture.detectChanges();
  };
  const labels = (): string[] =>
    Array.from(root().querySelectorAll<HTMLElement>('.mb-list > .menu-label .label')).map((el) => el.textContent?.trim() ?? '');

  beforeEach(async () => {
    localStorage.clear();
    // No preload: every service falls back to its no-API path.
    delete (window as { dreyApi?: unknown }).dreyApi;
    await TestBed.configureTestingModule({ imports: [MenuButton] }).compileComponents();
    menu = TestBed.inject(MenuService);
    fixture = TestBed.createComponent(MenuButton);
    fixture.detectChanges();
  });

  afterEach(() => menu.close());

  it('opens the list of the five menus from the button', () => {
    root().querySelector<HTMLButtonElement>('.mb-btn')?.click();
    fixture.detectChanges();
    expect(labels()).toEqual(['File', 'Edit', 'Selection', 'View', 'Help']);
    expect(root().querySelector('.menu-label.cursor')?.getAttribute('data-menu')).toBe('file');
  });

  it('opens the list on Alt pressed and released alone, and closes on Escape', () => {
    key('keydown', 'Alt', { altKey: true });
    key('keyup', 'Alt');
    expect(menu.rootOpen()).toBe(true);
    key('keydown', 'Escape');
    expect(menu.rootOpen()).toBe(false);
  });

  it('does not open on Alt used as a modifier of another key', () => {
    key('keydown', 'Alt', { altKey: true });
    key('keydown', 'ArrowLeft', { altKey: true });
    key('keyup', 'Alt');
    expect(menu.rootOpen()).toBe(false);
  });

  it('opens a submenu directly on Alt+V', () => {
    key('keydown', 'Alt', { altKey: true });
    key('keydown', 'v', { altKey: true });
    expect(menu.open()).toBe('view');
    expect(root().querySelector('.mb-sub')?.getAttribute('aria-label')).toBe('View');
  });

  it('keeps a submenu that is taller than the room below its row inside the window', () => {
    const height = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get: () => window.innerHeight - 20 });
    try {
      key('keydown', 'Alt', { altKey: true });
      key('keydown', 'v', { altKey: true });
      TestBed.tick();
      const sub = root().querySelector<HTMLElement>('.mb-sub')!;
      const list = root().querySelector<HTMLElement>('.mb-list')!;
      const listTop = root().getBoundingClientRect().top + list.offsetTop;
      expect(listTop + parseFloat(sub.style.top)).toBe(12);
    } finally {
      Object.defineProperty(HTMLElement.prototype, 'offsetHeight', height!);
    }
  });

  it('starts with Go back and Go forward in a narrow title bar', () => {
    menu.compact.set(true);
    root().querySelector<HTMLButtonElement>('.mb-btn')?.click();
    fixture.detectChanges();
    const first = root().querySelector('.mb-list > .row .label')?.textContent?.trim();
    expect(first).toBe('Go back');
  });
});

describe('menuIdForAccessKey', () => {
  const menus = [
    { id: 'file', label: 'File' },
    { id: 'help', label: 'Help' },
  ];

  it('maps a letter to the menu it opens, case-insensitively', () => {
    expect(menuIdForAccessKey('H', menus)).toBe('help');
    expect(menuIdForAccessKey('x', menus)).toBeNull();
    expect(menuIdForAccessKey('ArrowLeft', menus)).toBeNull();
  });
});
