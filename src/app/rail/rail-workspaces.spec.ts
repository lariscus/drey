import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { WorkspaceView } from '../../../shared/ipc-api';
import { ViewService } from '../views';
import { WorkspaceService, WorkspaceStatesService } from '../workspace';
import { Rail } from './rail';
import { RailService } from './rail.service';
import { RAIL_ITEM_PITCH } from './rail-layout';
import { workspaceListHeight } from './rail-workspaces-layout';

const NAMES = ['Drey', 'Kitchen planner', 'Travel blog', 'Garden', 'Recipes', 'Home lab', 'Photo archive'];

describe('the workspaces in the rail', () => {
  let fixture: ComponentFixture<Rail>;
  let ws: WorkspaceService;
  let states: WorkspaceStatesService;
  const root = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const tiles = (): HTMLButtonElement[] => Array.from(root().querySelectorAll<HTMLButtonElement>('[data-workspace]'));
  const arrow = (dir: 'up' | 'down'): HTMLButtonElement | null => root().querySelector(`[data-scroll="${dir}"]`);
  const markOn = (el: Element | null | undefined): string | null => el?.querySelector('app-workspace-mark')?.getAttribute('data-mark') ?? null;

  function show(count: number, active = 1): void {
    const workspaces = NAMES.slice(0, count).map((name, i) => ({ id: `w${i}`, name, color: '', icon: '', active: i === active, exists: true, sources: [], purpose: '' }) as unknown as WorkspaceView);
    ws.state.set({ enabled: true, workspaces, activeId: `w${active}`, newWorkspacesIn: '' });
    fixture.detectChanges();
  }
  function size(px: number): void {
    Object.defineProperty(root().querySelector('.body'), 'clientHeight', { configurable: true, get: () => px });
    fixture.componentInstance.remeasure();
    fixture.detectChanges();
  }

  beforeEach(async () => {
    localStorage.clear();
    sessionStorage.clear();
    delete (window as { dreyApi?: unknown }).dreyApi;
    await TestBed.configureTestingModule({ imports: [Rail] }).compileComponents();
    ws = TestBed.inject(WorkspaceService);
    states = TestBed.inject(WorkspaceStatesService);
    fixture = TestBed.createComponent(Rail);
    fixture.detectChanges();
  });

  it('shows one tile per workspace, the open one filled, and switches on a click', () => {
    expect(root().querySelector('app-rail-workspaces')).toBeNull();
    show(5);
    expect(tiles().map((tile) => tile.textContent?.trim())).toEqual(['D', 'K', 'T', 'G', 'R']);
    expect(tiles().map((tile) => tile.getAttribute('aria-current'))).toEqual([null, 'true', null, null, null]);
    expect(tiles()[1]!.querySelector('app-workspace-tile')?.classList.contains('filled')).toBe(true);
    const switched = vi.spyOn(ws, 'switchTo').mockResolvedValue(undefined);
    tiles()[2]!.click();
    expect(switched).toHaveBeenCalledWith('w2');
  });

  it('draws no mark by itself, and what a plugin reports as a mark and in words', () => {
    show(3);
    expect(tiles().map(markOn)).toEqual([null, null, null]);
    expect(tiles()[2]!.getAttribute('aria-label')).toBe('Travel blog');
    states.report('p', { w0: { running: '' }, w2: { waiting: '1 question', running: '' } });
    fixture.detectChanges();
    expect(tiles().map(markOn)).toEqual(['running', null, 'waiting']);
    expect(tiles()[2]!.getAttribute('aria-label')).toBe('Travel blog, Waiting for you: 1 question, Running');
    expect(tiles()[2]!.title).toBe('Travel blog');
    expect(tiles()[2]!.getAttribute('data-tooltip-waiting')).toBe('Waiting for you: 1 question');
  });

  it('says of a greyed tile why it is greyed', () => {
    show(2);
    ws.state.update((state) => ({ ...state, workspaces: state.workspaces.map((view) => (view.id === 'w0' ? { ...view, exists: false, mainFolder: 'E:/Drey' } : view)) }));
    fixture.detectChanges();
    const why = 'Workspace: Drey. Its main folder is not on this device: E:/Drey';
    expect(tiles().map((tile) => tile.title)).toEqual([why, 'Kitchen planner']);
    expect(tiles()[0]!.getAttribute('aria-label')).toBe(why);
  });

  it('shrinks before an action folds, keeps the arrows’ room, and moves by whole tiles', () => {
    TestBed.inject(RailService).register('p', { id: 'new', icon: 'file-text', label: 'New', opens: { kind: 'command', commandId: 'p.new' } });
    show(7);
    expect(root().querySelectorAll('app-rail-workspaces > .arrow')).toHaveLength(2);
    expect(arrow('down')).toBeNull();
    // The plus, one action, room for three.
    size(RAIL_ITEM_PITCH + 32 + workspaceListHeight(3));
    expect(root().querySelectorAll('[data-rail-item]')).toHaveLength(1);
    expect(root().querySelector('.rb.more')).toBeNull();
    expect(root().querySelector<HTMLElement>('.tiles')?.style.height).toBe('104px');
    expect(root().querySelectorAll('app-rail-workspaces > .arrow')).toHaveLength(2);
    expect(arrow('up')?.disabled).toBe(true);
    arrow('down')?.click();
    fixture.detectChanges();
    expect(arrow('up')?.disabled).toBe(false);
    for (let i = 0; i < 3; i++) {
      root().querySelector('.tiles')?.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, cancelable: true }));
      fixture.detectChanges();
    }
    expect(arrow('down')?.disabled).toBe(true);
  });

  it('puts the mark of a hidden workspace on the arrow that leads to it', () => {
    show(7, 0);
    size(workspaceListHeight(3));
    states.report('p', { w5: { running: '' } });
    fixture.detectChanges();
    expect(markOn(arrow('down'))).toBe('running');
    states.report('p', { w5: { running: '' }, w6: { waiting: '' } });
    fixture.detectChanges();
    expect(markOn(arrow('down'))).toBe('waiting');
    expect(markOn(arrow('up'))).toBeNull();
    tiles()[6]!.dispatchEvent(new FocusEvent('focus'));
    fixture.detectChanges();
    expect(markOn(arrow('down'))).toBeNull();
    expect(arrow('down')?.disabled).toBe(true);
  });

  it('has the open workspace in view', () => {
    show(7, 6);
    size(workspaceListHeight(2));
    expect(arrow('down')?.disabled).toBe(true);
  });

  it('stands between the actions and the view switchers', () => {
    TestBed.inject(RailService).register('p', { id: 'v', icon: 'kanban', label: 'Board', opens: { kind: 'view', viewId: TestBed.inject(ViewService).activeId() } });
    show(2);
    const order = Array.from(root().querySelectorAll('.body > *')).map((el) => el.className || el.tagName.toLowerCase());
    expect(order).toEqual(['items', 'app-rail-workspaces', 'spacer', 'views']);
  });
});
