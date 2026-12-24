import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { WorkspaceState, WorkspaceView } from '../../../shared/ipc-api';
import { WorkspaceService } from './workspace.service';
import { WorkspaceStatesService } from './workspace-states.service';
import { WorkspaceSwitcher } from './workspace-switcher';

function view(id: string, name: string, active: boolean, color = ''): WorkspaceView {
  return {
    id,
    name,
    color,
    icon: '',
    mainFolder: `E:/Notes/${name}`,
    definitionIn: 'main',
    definitionFile: `E:/Notes/${name}/.drey/workspace.md`,
    ticketStore: `E:/Notes/${name}/.drey/tickets`,
    active,
    exists: true,
    purpose: '',
    sources: [{ name, kind: 'main', path: `E:/Notes/${name}`, written: '.', exists: true, located: false, vaultId: `v${id}` }],
    noteFolders: {},
    problems: [],
  };
}

const STATE: WorkspaceState = {
  enabled: true,
  workspaces: [view('drey', 'Drey', true, '#8ecbef'), view('lariscus', 'Lariscus', false, '#93c47f')],
  activeId: 'drey',
  newWorkspacesIn: 'C:/Users/me/Drey',
};

describe('WorkspaceSwitcher', () => {
  let fixture: ComponentFixture<WorkspaceSwitcher>;
  let ws: WorkspaceService;
  const root = (): HTMLElement => fixture.nativeElement as HTMLElement;

  beforeEach(async () => {
    localStorage.clear();
    delete (window as { dreyApi?: unknown }).dreyApi;
    await TestBed.configureTestingModule({ imports: [WorkspaceSwitcher] }).compileComponents();
    ws = TestBed.inject(WorkspaceService);
    ws.state.set(STATE);
    fixture = TestBed.createComponent(WorkspaceSwitcher);
    fixture.detectChanges();
  });

  it('shows the open workspace as its initial in its colour and its name, the whole name and the folder in the tooltip', () => {
    const button = root().querySelector<HTMLButtonElement>('[data-project-switcher]');
    expect(button?.title).toBe('Drey · E:/Notes/Drey');
    expect(button?.querySelector('.project-name')?.textContent).toBe('Drey');
    expect(button?.querySelector('.ws-initial')?.textContent?.trim()).toBe('D');
    const tile = button?.querySelector<HTMLElement>('app-workspace-tile');
    expect(tile?.style.getPropertyValue('--workspace-color')).toBe('#8ecbef');
    expect(tile?.classList.contains('filled')).toBe(true);
  });

  it('says in the list what runs and what waits, and nothing where no plugin reports', () => {
    TestBed.inject(WorkspaceStatesService).report('p', { lariscus: { waiting: '1 question', running: '' } });
    root().querySelector<HTMLButtonElement>('[data-project-switcher]')?.click();
    fixture.detectChanges();
    const states = Array.from(root().querySelectorAll('.ws-row')).map((row) => row.querySelector('.ws-state')?.textContent?.trim() ?? null);
    expect(states).toEqual([null, 'Waiting for you']);
  });

  it('goes up and to the left as far as it needs to stay in the window', () => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ left: 900, right: window.innerWidth + 30, top: 0, bottom: window.innerHeight + 30 } as DOMRect);
    root().querySelector<HTMLButtonElement>('[data-project-switcher]')?.click();
    fixture.detectChanges();
    TestBed.tick();
    fixture.detectChanges();
    vi.restoreAllMocks();
    expect(root().querySelector<HTMLElement>('.ws-menu')?.style.top).toBe(`${window.innerHeight + 30 + 4 - 38}px`);
    expect(root().querySelector<HTMLElement>('.ws-menu')?.style.left).toBe(`${900 - 38}px`);
  });

  it('asks the shell for Settings on *Manage workspaces…*', () => {
    root().querySelector<HTMLButtonElement>('[data-project-switcher]')?.click();
    fixture.detectChanges();
    Array.from(root().querySelectorAll<HTMLButtonElement>('.ctx-menu > button')).find((b) => b.textContent?.includes('Manage'))?.click();
    expect(ws.managing()).toBe(true);
  });

  it('lists every workspace with a check on the active one, then New and Manage', () => {
    root().querySelector<HTMLButtonElement>('[data-project-switcher]')?.click();
    fixture.detectChanges();
    const rows = Array.from(root().querySelectorAll<HTMLElement>('.ws-row'));
    expect(rows.map((r) => r.querySelector('.ws-name')?.textContent)).toEqual(['Drey', 'Lariscus']);
    expect(rows[0].getAttribute('aria-checked')).toBe('true');
    const tail = Array.from(root().querySelectorAll<HTMLElement>('.ctx-menu > button:not(.ws-row)')).map((b) => b.textContent?.trim());
    expect(tail).toEqual(['New workspace…', 'Manage workspaces…']);
  });

  it('draws a workspace’s own icon in place of its initial, and its About’s first line (req-508b)', () => {
    ws.state.set({
      ...STATE,
      workspaces: [{ ...view('drey', 'Drey', true), icon: '🦉', purpose: '\nA note app.\nMore.' }, view('lariscus', 'Lariscus', false)],
    });
    fixture.detectChanges();
    const button = root().querySelector<HTMLButtonElement>('[data-project-switcher]');
    expect(button?.querySelector('.ws-icon')?.textContent?.trim()).toBe('🦉');
    expect(button?.querySelector('.ws-initial')).toBeNull();
    button?.click();
    fixture.detectChanges();
    const rows = Array.from(root().querySelectorAll<HTMLElement>('.ws-row'));
    expect(rows[0].querySelector('.ws-path')?.textContent).toBe('A note app.');
    expect(rows[1].querySelector('.ws-path')).toBeNull();
  });

  it('switches on a click and opens the New workspace dialog from the list', () => {
    const switchTo = vi.spyOn(ws, 'switchTo').mockResolvedValue(undefined);
    root().querySelector<HTMLButtonElement>('[data-project-switcher]')?.click();
    fixture.detectChanges();
    root().querySelector<HTMLButtonElement>('[data-workspace="lariscus"]')?.click();
    expect(switchTo).toHaveBeenCalledWith('lariscus');
    root().querySelector<HTMLButtonElement>('[data-project-switcher]')?.click();
    fixture.detectChanges();
    Array.from(root().querySelectorAll<HTMLButtonElement>('.ctx-menu > button')).find((b) => b.textContent?.includes('New workspace'))?.click();
    expect(ws.creating()).toBe(true);
  });

  it('closes on Escape and on Tab, and returns focus to the button (D-239)', () => {
    const button = root().querySelector<HTMLButtonElement>('[data-project-switcher]');
    for (const key of ['Escape', 'Tab']) {
      button?.click();
      fixture.detectChanges();
      expect(root().querySelector('.ws-menu'), key).not.toBeNull();
      document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
      fixture.detectChanges();
      expect(root().querySelector('.ws-menu'), key).toBeNull();
      expect(document.activeElement).toBe(button);
    }
  });

  it('closes on an outside click, whether it arrives as pointerdown or as a bare click (D-239)', () => {
    for (const type of ['pointerdown', 'click']) {
      root().querySelector<HTMLButtonElement>('[data-project-switcher]')?.click();
      fixture.detectChanges();
      root().querySelector('.ctx-backdrop')?.dispatchEvent(new MouseEvent(type, { bubbles: true }));
      fixture.detectChanges();
      expect(root().querySelector('.ws-menu'), type).toBeNull();
    }
  });

  it('stays in its place, greyed, and says why when nothing is open', () => {
    const button = (): HTMLButtonElement => root().querySelector<HTMLButtonElement>('[data-project-switcher]')!;
    ws.state.set({ enabled: true, workspaces: [view('drey', 'Drey', false)], activeId: null, newWorkspacesIn: '' });
    fixture.detectChanges();
    expect(button().textContent?.trim()).toBe('No workspace');
    expect(button().classList.contains('missing')).toBe(true);
    expect(button().title).toBe('No workspace is open.');
    expect(button().getAttribute('aria-label')).toBe('No workspace is open.');
    button().click();
    fixture.detectChanges();
    expect(root().querySelectorAll('.ws-row')).toHaveLength(1);

    ws.state.set({ enabled: false, workspaces: [], activeId: null, newWorkspacesIn: '', listUnread: true });
    fixture.detectChanges();
    expect(button().title).toContain('cannot be read');
  });

  it('keeps the name of a workspace whose folder is not there, greyed with the reason, in the button and the list', () => {
    ws.state.set({ ...STATE, workspaces: [{ ...view('drey', 'Drey', true), exists: false }, view('lariscus', 'Lariscus', false)] });
    fixture.detectChanges();
    const button = root().querySelector<HTMLButtonElement>('[data-project-switcher]')!;
    expect(button.querySelector('.project-name')?.textContent).toBe('Drey');
    expect(button.classList.contains('missing')).toBe(true);
    expect(button.title).toContain('not on this device: E:/Notes/Drey');
    expect(button.getAttribute('aria-label')).toBe(button.title);
    button.click();
    fixture.detectChanges();
    const titles = [...root().querySelectorAll<HTMLElement>('.ws-row')].map((row) => row.title);
    expect(titles).toEqual(['The main folder is not on this device: E:/Notes/Drey', '']);
  });
});
