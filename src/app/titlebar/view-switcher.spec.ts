import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { DreyApi } from '../../../shared/ipc-api';
import { DockService } from '../dock';
import { ViewService } from '../views';
import { ViewSwitcher } from './view-switcher';

describe('ViewSwitcher', () => {
  let fixture: ComponentFixture<ViewSwitcher>;
  let views: ViewService;
  let dock: DockService;

  const root = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const q = <T extends HTMLElement>(sel: string): T | null => root().querySelector<T>(sel);
  const segs = (): HTMLButtonElement[] => Array.from(root().querySelectorAll<HTMLButtonElement>('.vs-seg[role="tab"]'));
  const seg = (label: string): HTMLButtonElement => segs().find((b) => b.textContent?.includes(label)) as HTMLButtonElement;
  const rows = (): HTMLButtonElement[] => Array.from(root().querySelectorAll<HTMLButtonElement>('.ctx-menu button'));
  const rowByLabel = (label: string): HTMLButtonElement =>
    rows().find((b) => b.textContent?.includes(label)) as HTMLButtonElement;
  const rightClick = (el: HTMLElement): void => {
    el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 200, clientY: 20 }));
    fixture.detectChanges();
  };
  const key = (target: HTMLElement, k: string): void => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
    fixture.detectChanges();
  };

  beforeEach(async () => {
    localStorage.clear();
    window.dreyApi = {} as unknown as DreyApi;
    await TestBed.configureTestingModule({ imports: [ViewSwitcher] }).compileComponents();
    views = TestBed.inject(ViewService);
    dock = TestBed.inject(DockService);
    views.saveCurrentAs('Review');
    views.switchTo('notes');
    fixture = TestBed.createComponent(ViewSwitcher);
    fixture.detectChanges();
    document.body.appendChild(root());
  });

  afterEach(() => {
    root().remove();
    delete (window as { dreyApi?: unknown }).dreyApi;
    localStorage.clear();
  });

  it('draws every view as a segment, the active one marked, and a chevron at the end (board Titlebar F)', () => {
    expect(segs().map((b) => b.textContent?.trim())).toEqual(['Notes', 'Review']);
    expect(segs().map((b) => b.getAttribute('aria-selected'))).toEqual(['true', 'false']);
    expect(q('.vs-seg-group')?.getAttribute('role')).toBe('tablist');
    expect(q('.vs-menu-btn')?.getAttribute('aria-label')).toBe('Views');
    expect(q('.vs-add, .vs-more')).toBeNull();
  });

  it('one click switches the view and never saves it (D-6)', () => {
    dock.setDockWidth('left', 333);
    seg('Review').click();
    fixture.detectChanges();
    expect(views.active().label).toBe('Review');
    expect(seg('Review').classList.contains('on')).toBe(true);
    views.switchTo('notes');
    expect(views.modified()).toBe(true);
  });

  it('draws no dot for an unsaved layout; the tooltip says it (req-436)', () => {
    dock.setDockWidth('left', 333);
    fixture.detectChanges();
    expect(root().querySelectorAll('.vs-dot, .vs-unsaved').length).toBe(0);
    expect(seg('Notes').title).toContain('Notes · unsaved changes');
  });

  it('shows the needs-you dot on its own segment', () => {
    views.registerPreset('acme', { id: 'acme.work', label: 'Work' });
    views.setBadge('acme', 'acme.work', true);
    fixture.detectChanges();
    expect(seg('Work').querySelector('.vs-dot')?.getAttribute('aria-label')).toBe('Something needs you in Work');
    views.setBadge('acme', 'acme.work', false);
    fixture.detectChanges();
    expect(root().querySelectorAll('.vs-dot').length).toBe(0);
  });

  const chevron = (): HTMLButtonElement => q<HTMLButtonElement>('.vs-menu-btn')!;
  const open = (): void => {
    chevron().click();
    fixture.detectChanges();
  };
  const texts = (): string[] => rows().map((b) => b.textContent?.replace(/\s+/g, ' ').trim() ?? '');

  describe('the views menu (chevron, right-click, menu bar)', () => {
    it('lists the views, then New view / Save / Reset / Rename, then Delete — no header, no note, no Manage', () => {
      open();
      expect(texts()).toEqual([
        'Notes',
        'Review',
        'New view from this layout',
        'Save changes to Notes',
        'Reset Notes to saved',
        'Rename Notes…',
        'Delete Notes…',
      ]);
      expect(q('.ctx-menu .menu-head, .ctx-menu .menu-foot, .ctx-menu .vs-key')).toBeNull();
      expect(rows().filter((b) => b.getAttribute('role') === 'menuitemradio').map((b) => b.getAttribute('aria-checked'))).toEqual(['true', 'false']);
      expect(q('.ctx-menu .danger')?.textContent).toContain('Delete Notes…');
    });

    it('a right-click opens the same menu for that view', () => {
      rightClick(seg('Review'));
      expect(texts().slice(2)).toEqual(['New view from this layout', 'Save changes to Review', 'Reset Review to saved', 'Rename Review…', 'Delete Review…']);
      expect(rowByLabel('Rename Review…').disabled).toBe(false);
      expect(rowByLabel('Save changes to Review').disabled).toBe(true);
    });

    it('the menu bar asks for it through the view service', () => {
      views.requestMenu();
      fixture.detectChanges();
      expect(q('.ctx-menu')).not.toBeNull();
    });

    it('Notes cannot be renamed or deleted; Save and Reset wait for a change', () => {
      open();
      expect(rowByLabel('Rename Notes…').disabled).toBe(true);
      expect(rowByLabel('Delete Notes…').disabled).toBe(true);
      expect(rowByLabel('Save changes to Notes').disabled).toBe(true);
      expect(rowByLabel('Reset Notes to saved').disabled).toBe(true);
    });

    it('Save changes keeps the layout once it changed', () => {
      dock.setDockWidth('left', 333);
      fixture.detectChanges();
      open();
      expect(rowByLabel('Save changes to Notes').disabled).toBe(false);
      rowByLabel('Save changes to Notes').click();
      fixture.detectChanges();
      expect(views.modified()).toBe(false);
      expect(q('.ctx-menu')).toBeNull();
    });

    it('picking a view switches to it; the needs-you dot sits beside a flagged view', () => {
      views.registerPreset('acme', { id: 'acme.work', label: 'Work' });
      views.setBadge('acme', 'acme.work', true);
      fixture.detectChanges();
      open();
      expect(rowByLabel('Work').querySelector('.vs-dot')).not.toBeNull();
      rowByLabel('Review').click();
      fixture.detectChanges();
      expect(views.active().label).toBe('Review');
      expect(q('.ctx-menu')).toBeNull();
    });

    it('New view from this layout asks for a name inline and saves the current layout', () => {
      open();
      rowByLabel('New view from this layout').click();
      fixture.detectChanges();
      expect(views.prompt()?.mode).toBe('new');
      const input = q<HTMLInputElement>('.name-input')!;
      input.value = 'Planning';
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      fixture.detectChanges();
      expect(views.views().map((v) => v.label)).toContain('Planning');
    });

    it('Rename opens the name field for that view', async () => {
      rightClick(seg('Review'));
      rowByLabel('Rename Review…').click();
      fixture.detectChanges();
      expect(views.prompt()?.mode).toBe('rename');
      views.cancelPrompt();
      await Promise.resolve();
    });

    it('Escape closes the menu', () => {
      open();
      key(document.activeElement as HTMLElement, 'Escape');
      expect(q('.ctx-menu')).toBeNull();
    });
  });

  it('a narrow bar shows fewer segments, the active one always, and the menu lists every view', () => {
    for (const label of ['Planning', 'Archive', 'Reading']) {
      views.saveCurrentAs(label);
    }
    views.switchTo('notes');
    (fixture.componentInstance as unknown as { available: { set(v: number): void } }).available.set(220);
    fixture.detectChanges();
    expect(segs().length).toBeLessThan(views.views().length);
    expect(seg('Notes')).toBeDefined();
    chevron().click();
    fixture.detectChanges();
    expect(rows().filter((b) => b.getAttribute('role') === 'menuitemradio').length).toBe(views.views().length);
  });

  it('ArrowRight moves focus to the next segment', () => {
    seg('Notes').focus();
    key(seg('Notes'), 'ArrowRight');
    expect(document.activeElement).toBe(seg('Review'));
  });
});
