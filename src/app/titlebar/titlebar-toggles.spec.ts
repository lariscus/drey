// @vitest-environment jsdom
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Titlebar } from './titlebar';
import { LayoutResolver, PluginViewRegistry, ViewService } from '../views';
import { WidgetRegistryService } from '../dock';

/**
 * The dock toggles follow a view's declaration (SDK 1.124, req-745): a region a plugin view leaves out holds
 * no panel and its toggle is disabled; while a view in the whole space is open all three are disabled.
 */
describe('the title bar\'s dock toggles and the plugin views', () => {
  let fixture: ComponentFixture<Titlebar>;
  let views: ViewService;
  let registry: PluginViewRegistry;

  const toggle = (side: string): HTMLButtonElement =>
    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(`[data-dock-toggle="${side}"]`) as HTMLButtonElement;
  const disabled = (): boolean[] => ['left', 'bottom', 'right'].map((side) => toggle(side).disabled);
  const show = (id: string): void => {
    views.switchTo(id);
    fixture.detectChanges();
  };

  beforeEach(async () => {
    localStorage.clear();
    delete (window as { dreyApi?: unknown }).dreyApi;
    await TestBed.configureTestingModule({ imports: [Titlebar] }).compileComponents();
    views = TestBed.inject(ViewService);
    registry = TestBed.inject(PluginViewRegistry);
    // Since req-832 the right dock holds no core panel: every resident of the frame's right list is a plugin
    // panel (ADR-0044), so a stand-in for Outline gives it one, as the plugins do in the app.
    TestBed.inject(WidgetRegistryService).registerPluginWidget({
      id: 'outline',
      title: 'Outline',
      defaultDock: 'right',
      defaultOpen: false,
      defaultFlex: 300,
      order: 15,
      mount: () => () => undefined,
    });
    fixture = TestBed.createComponent(Titlebar);
    fixture.detectChanges();
  });

  afterEach(() => localStorage.clear());

  it('in Notes the side docks have panels and the empty bottom dock has none', () => {
    expect(disabled()).toEqual([false, true, false]);
  });

  it('a plugin view on the frame: a toggle works for each region it declares, and is disabled for one it leaves out', () => {
    const layout = { left: { size: 320, panels: ['files'] }, bottom: { size: 200, panels: ['calendar'] } };
    registry.add({
      id: 'acme.review',
      pluginId: 'acme',
      label: 'Review',
      icon: 'eye',
      place: { kind: 'frame', layout, opener: () => undefined, files: () => Promise.resolve(true) },
    });
    TestBed.inject(LayoutResolver).confine('acme.review', views.sourceOf('acme.review'));
    show('acme.review');
    expect(disabled()).toEqual([false, false, true]);

    show('notes');
    expect(disabled()).toEqual([false, true, false]);
  });

  it('a plugin view in the whole space: all three toggles are disabled while it is open', () => {
    registry.add({ id: 'acme.board', pluginId: 'acme', label: 'Board', icon: 'kanban', place: { kind: 'space', mount: () => undefined } });
    show('acme.board');
    expect(disabled()).toEqual([true, true, true]);

    show('notes');
    expect(disabled()).toEqual([false, true, false]);
  });
});
