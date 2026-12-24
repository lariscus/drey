// @vitest-environment jsdom
import { TestBed } from '@angular/core/testing';
import { PanelBodyKeeper } from './panel-body-keeper.service';
import { WidgetRegistryService } from './widget-registry.service';

describe('PanelBodyKeeper: a tab-capable panel body moves, it is not mounted twice (req-853)', () => {
  let mounts: number;
  let disposes: number;
  let unregister: () => void;

  const register = (): void => {
    unregister = TestBed.inject(WidgetRegistryService).registerPluginWidget({
      id: 'find',
      title: 'Search',
      defaultDock: 'left',
      defaultOpen: true,
      defaultFlex: 100,
      tabView: true,
      mount: (el) => {
        mounts += 1;
        el.append(document.createElement('input'));
        return () => {
          disposes += 1;
        };
      },
    });
  };

  beforeEach(() => {
    mounts = 0;
    disposes = 0;
    TestBed.configureTestingModule({});
    register();
  });

  it('mounts once and moves the same element from the dock into the tab and back', () => {
    const keeper = TestBed.inject(PanelBodyKeeper);
    const dock = document.createElement('div');
    const tab = document.createElement('div');
    const letGoDock = keeper.attach('find', dock);
    const body = dock.firstElementChild;
    body!.querySelector('input')!.value = 'shed';

    const letGoTab = keeper.attach('find', tab);
    letGoDock();
    expect(tab.firstElementChild).toBe(body);
    expect(dock.childElementCount).toBe(0);
    expect(tab.querySelector('input')!.value).toBe('shed');

    keeper.attach('find', dock);
    letGoTab();
    expect(dock.firstElementChild).toBe(body);
    expect(mounts).toBe(1);
    expect(disposes).toBe(0);
  });

  it('runs the cleanup when the panel is unregistered, and mounts the new contribution afresh', () => {
    const keeper = TestBed.inject(PanelBodyKeeper);
    const host = document.createElement('div');
    keeper.attach('find', host);
    unregister();
    expect(disposes).toBe(1);
    expect(keeper.holds('find')).toBe(false);
    expect(host.childElementCount).toBe(0);

    register();
    keeper.attach('find', host);
    expect(mounts).toBe(2);
  });
});
