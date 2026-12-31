import { ComponentFixture, TestBed } from '@angular/core/testing';
import { DockService } from './dock.service';
import { DockStrip } from './dock-strip';
import { WidgetRegistryService } from './widget-registry.service';

/** A closed-by-default left panel, the stand-in for the removed Open windows panel (req-479). */
function registerStub(): void {
  const registry = TestBed.inject(WidgetRegistryService);
  if (registry.descriptor('stub') === undefined) {
    registry.registerPluginWidget({
      id: 'stub',
      title: 'Stub',
      defaultDock: 'left',
      defaultOpen: false,
      defaultFlex: 150,
      order: 50,
      status: () => '0',
      mount: () => () => undefined,
    });
  }
}

describe('DockStrip', () => {
  let fixture: ComponentFixture<DockStrip>;
  let dock: DockService;

  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({ imports: [DockStrip] }).compileComponents();
    dock = (registerStub(), TestBed.inject(DockService));
    dock.keepIcon('stub');
    fixture = TestBed.createComponent(DockStrip);
    fixture.componentRef.setInput('side', 'left');
    fixture.detectChanges();
  });

  function buttons(): HTMLButtonElement[] {
    return Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('button'));
  }

  it('shows one toggle per panel of its dock, in dock order', () => {
    expect(buttons().map((b) => b.dataset['widget'])).toEqual(['calendar', 'files', 'stub']);
    expect(buttons().map((b) => b.getAttribute('aria-label'))).toEqual([
      'Hide Calendar',
      'Hide Files',
      'Show Stub',
    ]);
    // Board 7p: Calendar and Files open, Stub a strip icon.
    expect(buttons().map((b) => b.getAttribute('aria-pressed'))).toEqual(['true', 'true', 'false']);
  });

  it('a press without movement toggles the panel and the button follows', () => {
    buttons()[1].dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true }));
    window.dispatchEvent(new MouseEvent('mouseup'));
    fixture.detectChanges();
    expect(dock.closed('files')).toBe(true);
    expect(buttons()[1].getAttribute('aria-pressed')).toBe('false');
    expect(buttons()[1].getAttribute('aria-label')).toBe('Show Files');
  });

  it('a keyboard activation toggles; a mouse click alone does not toggle twice', () => {
    buttons()[1].dispatchEvent(new MouseEvent('click', { detail: 0, bubbles: true }));
    expect(dock.closed('files')).toBe(true);
    buttons()[1].dispatchEvent(new MouseEvent('click', { detail: 1, bubbles: true }));
    expect(dock.closed('files')).toBe(true);
  });

  it('carries the status of a closed panel in its tooltip', () => {
    expect(dock.closed('stub')).toBe(true); // closed by default (board 7p)
    fixture.detectChanges();
    expect(buttons()[2].title).toBe('Stub · 0');
  });

  it('falls back to the first letter for a plugin widget without an icon', () => {
    TestBed.inject(WidgetRegistryService).registerPluginWidget({
      id: 'spec',
      title: 'Spec panel',
      defaultDock: 'left',
      defaultOpen: false,
      defaultFlex: 100,
      mount: () => () => undefined,
    });
    TestBed.tick();
    dock.keepIcon('spec');
    fixture.detectChanges();
    const button = buttons().find((b) => b.dataset['widget'] === 'spec')!;
    expect(button.textContent?.trim()).toBe('S');
    expect(button.querySelector('svg')).toBeNull();
    expect(button.getAttribute('aria-pressed')).toBe('false');
  });

  it('draws the orange LED on a closed panel that needs a look, and only while it is closed (SDK 1.67)', () => {
    let news = true;
    TestBed.inject(WidgetRegistryService).registerPluginWidget({
      id: 'news',
      title: 'News panel',
      icon: 'sparkles',
      defaultDock: 'left',
      defaultOpen: false,
      defaultFlex: 100,
      attention: () => news,
      mount: () => () => undefined,
    });
    TestBed.tick();
    dock.keepIcon('news');
    fixture.detectChanges();
    const find = (): HTMLButtonElement => buttons().find((b) => b.dataset['widget'] === 'news')!;
    expect(find().querySelector('.strip-led')).not.toBeNull();
    expect(find().getAttribute('aria-label')).toBe('Show News panel · has news');
    expect(find().title).toBe('News panel · has news');
    // Open: the panel shows its own marks, the icon carries none.
    dock.toggle('news');
    fixture.detectChanges();
    expect(find().querySelector('.strip-led')).toBeNull();
    // Closed again but nothing to look at: no LED.
    dock.toggle('news');
    news = false;
    TestBed.inject(WidgetRegistryService).bumpStatusTick();
    fixture.detectChanges();
    expect(find().querySelector('.strip-led')).toBeNull();
    expect(find().getAttribute('aria-label')).toBe('Show News panel');
  });

  describe('the ⋯ after the icons', () => {
    let news = false;

    beforeEach(() => {
      news = false;
      TestBed.inject(WidgetRegistryService).registerPluginWidget({
        id: 'news',
        title: 'News panel',
        icon: 'sparkles',
        defaultDock: 'left',
        defaultOpen: false,
        defaultFlex: 100,
        attention: () => news,
        mount: () => () => undefined,
      });
      TestBed.tick();
      fixture.detectChanges();
    });

    const host = (): HTMLElement => fixture.nativeElement as HTMLElement;
    const more = (): HTMLButtonElement | null => host().querySelector('.icon-btn.more');
    const icons = (): (string | undefined)[] => [...host().querySelectorAll<HTMLElement>('app-scroll-strip [data-widget]')].map((b) => b.dataset['widget']);
    const rows = (): HTMLButtonElement[] => [...host().querySelectorAll<HTMLButtonElement>('.ctx-menu button')];
    const click = (el: HTMLElement | null): void => {
      el!.click();
      fixture.detectChanges();
    };
    const rightClick = (el: HTMLElement): void => {
      el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
      fixture.detectChanges();
    };

    it('lists the panels without an icon and shows one, whose icon stays until it is closed', () => {
      expect(icons()).toEqual(['calendar', 'files', 'stub']);
      click(more());
      expect(rows().map((row) => row.textContent?.trim())).toEqual(['News panel']);
      expect(document.activeElement).toBe(rows()[0]);
      click(rows()[0]);
      expect([rows().length, dock.closed('news'), icons(), more()]).toEqual([0, false, ['calendar', 'files', 'stub', 'news'], null]);
      dock.toggle('news');
      fixture.detectChanges();
      expect([icons(), more() === null]).toEqual([['calendar', 'files', 'stub'], false]);
    });

    it('carries the dot of a panel behind it that has news, and names that panel in the menu', () => {
      expect(more()?.querySelector('.strip-led')).toBeNull();
      news = true;
      TestBed.inject(WidgetRegistryService).bumpStatusTick();
      fixture.detectChanges();
      expect(more()?.querySelector('.strip-led')).not.toBeNull();
      expect(more()?.title).toBe('More panels · has news');
      click(more());
      expect(rows()[0].textContent?.trim()).toBe('News panel · has news');
    });

    it('the menu of an icon lays its panel behind, the menu of a row brings the icon back, and Escape leaves both', () => {
      rightClick(buttons()[0]);
      expect(rows().map((row) => row.textContent)).toEqual(['Move behind ⋯ in this view']);
      rows()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      fixture.detectChanges();
      expect(rows()).toEqual([]);
      rightClick(buttons()[0]);
      click(rows()[0]);
      expect([icons(), dock.closed('calendar')]).toEqual([['files', 'stub'], true]);

      click(more());
      rightClick(rows()[0]);
      expect(rows().map((row) => row.textContent)).toEqual(['Keep icon in this view']);
      click(rows()[0]);
      expect([icons(), dock.closed('calendar')]).toEqual([['calendar', 'files', 'stub'], true]);
    });
  });

  it('keeps the row on one line however many icons it holds (E12-18)', () => {
    expect(getComputedStyle(fixture.nativeElement as HTMLElement).flexWrap).toBe('nowrap');
  });

  it('marks the drop slot while a panel drag targets this dock', () => {
    dock.dragging.set('stub');
    dock.dropDock.set('left');
    dock.dropIndex.set(1);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelectorAll('.drop-mark').length).toBe(1);
    expect(host.querySelector('.scroller')?.children[1].classList.contains('drop-mark')).toBe(true);

    dock.dropDock.set('right');
    fixture.detectChanges();
    expect(host.querySelectorAll('.drop-mark').length).toBe(0);
  });
});
