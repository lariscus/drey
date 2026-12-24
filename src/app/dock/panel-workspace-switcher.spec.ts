import { TestBed } from '@angular/core/testing';
import type { WorkspaceState, WorkspaceView } from '../../../shared/ipc-api';
import type { PluginWidgetContrib } from '../../../shared/plugin-api/renderer';
import { WorkspaceService } from '../workspace';
import { PanelFrame } from './panel-frame';
import { PanelTab } from './panel-tab';
import { WidgetRegistryService } from './widget-registry.service';

/** A plugin panel that asks for the workspace switcher in its header (SDK 1.226), and one that does not. */

const view = (id: string, active: boolean): WorkspaceView =>
  ({ id, name: id, color: '', icon: '', mainFolder: `E:/${id}`, active, exists: true, purpose: '', definitionIn: 'main', noteFolders: {}, problems: [], sources: [] }) as unknown as WorkspaceView;
const STATE: WorkspaceState = { enabled: true, workspaces: [view('drey', true), view('garden', false)], activeId: 'drey', newWorkspacesIn: '' };

const panel = (id: string, more: Partial<PluginWidgetContrib> = {}): PluginWidgetContrib => ({
  id,
  title: 'Orders',
  defaultDock: 'left',
  defaultOpen: true,
  defaultFlex: 1,
  status: () => '3',
  mount: () => () => undefined,
  ...more,
});

describe('the workspace switcher in the header of a plugin panel', () => {
  beforeEach(() => {
    localStorage.clear();
    delete (window as { dreyApi?: unknown }).dreyApi;
    TestBed.inject(WorkspaceService).state.set(STATE);
    const registry = TestBed.inject(WidgetRegistryService);
    registry.registerPluginWidget(panel('asks', { workspaceSwitcher: true }));
    registry.registerPluginWidget(panel('plain'));
    registry.registerPluginWidget(
      panel('own-title', {
        workspaceSwitcher: true,
        headerTitle: (el) => {
          el.append('Mine');
          return () => el.replaceChildren();
        },
      }),
    );
  });

  function frame(id: string): HTMLElement {
    const fixture = TestBed.createComponent(PanelFrame);
    fixture.componentRef.setInput('panelId', id);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('stands after the title, and switches as in Files', () => {
    const switchTo = vi.spyOn(TestBed.inject(WorkspaceService), 'switchTo').mockResolvedValue(undefined);
    const head = frame('asks').querySelector<HTMLElement>('.head')!;
    expect(head.querySelector('.title')?.textContent).toBe('Orders');
    expect(head.querySelector('.title + app-workspace-switcher .project-name')?.textContent).toBe('drey');

    head.querySelector<HTMLButtonElement>('[data-project-switcher]')!.click();
    TestBed.tick();
    head.querySelector<HTMLButtonElement>('[data-workspace="garden"]')!.click();
    expect(switchTo).toHaveBeenCalledWith('garden');
  });

  it('stands after a title the plugin draws itself', () => {
    expect(frame('own-title').querySelector('.title-slot + app-workspace-switcher')).not.toBeNull();
  });

  it('is not there for a panel that does not ask', () => {
    const head = frame('plain').querySelector<HTMLElement>('.head')!;
    expect(head.querySelector('.title')?.textContent).toBe('Orders');
    expect(head.querySelector('app-workspace-switcher')).toBeNull();
  });

  it('goes along when the panel stands as a tab', () => {
    const fixture = TestBed.createComponent(PanelTab);
    fixture.componentRef.setInput('panelId', 'asks');
    fixture.componentRef.setInput('actions', { back: () => undefined, close: () => undefined });
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('.title + app-workspace-switcher .project-name')?.textContent).toBe('drey');
  });
});
