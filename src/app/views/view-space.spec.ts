// @vitest-environment jsdom
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import type { LogEntry } from '../../../shared/ipc-api';
import type { ViewSpaceSize } from '../../../shared/plugin-api/renderer';
import { LogService } from '../services/log.service';
import { PluginViewRegistry, type ViewSpaceMounter } from './plugin-views';
import { ViewService } from './view.service';
import { ViewSpace } from './view-space';

describe('the whole space (SDK 1.124, req-745): the host mounts a plugin view, reports its size and disposes it', () => {
  let fixture: ComponentFixture<ViewSpace>;
  let registry: PluginViewRegistry;
  let views: ViewService;
  const logged: string[] = [];

  const host = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const body = (id: string): HTMLElement | null => host().querySelector<HTMLElement>(`[data-view="${id}"]`);
  const sized = (width: number, height: number): void => {
    Object.defineProperty(host(), 'clientWidth', { configurable: true, get: () => width });
    Object.defineProperty(host(), 'clientHeight', { configurable: true, get: () => height });
  };
  const space = (id: string, mount: ViewSpaceMounter): (() => void) =>
    registry.add({ id, pluginId: 'acme', label: id, icon: 'kanban', place: { kind: 'space', mount } });
  const show = (id: string): void => {
    views.switchTo(id);
    fixture.detectChanges();
    TestBed.tick();
  };

  beforeEach(async () => {
    localStorage.clear();
    logged.length = 0;
    await TestBed.configureTestingModule({ imports: [ViewSpace] }).compileComponents();
    vi.spyOn(TestBed.inject(LogService), 'record').mockImplementation((level: LogEntry['level'], message: string) => {
      logged.push(`${level} ${message}`);
    });
    registry = TestBed.inject(PluginViewRegistry);
    views = TestBed.inject(ViewService);
    fixture = TestBed.createComponent(ViewSpace);
    sized(1316, 800);
    fixture.detectChanges();
  });

  afterEach(() => localStorage.clear());

  it('stays hidden, and mounts nothing, until a view in the whole space shows', () => {
    const mount = vi.fn<ViewSpaceMounter>();
    space('acme.board', mount);
    TestBed.tick();
    expect(host().hidden).toBe(true);
    expect(mount).not.toHaveBeenCalled();
  });

  it('mounts the view the first time it shows, into an element of its own, with the size it measures', () => {
    const sizes: ViewSpaceSize[] = [];
    space('acme.board', (el, size) => {
      sizes.push(size);
      el.textContent = 'board';
    });
    show('acme.board');

    expect(host().hidden).toBe(false);
    expect(body('acme.board')?.textContent).toBe('board');
    expect(sizes).toEqual([{ width: 1316, height: 800 }]);
  });

  it('reports every new size to the view that shows, and none to one that is hidden', () => {
    const resize = vi.fn();
    space('acme.board', () => ({ resize, dispose: () => undefined }));
    show('acme.board');
    sized(1600, 900);
    fixture.componentInstance.remeasure();
    expect(resize).toHaveBeenLastCalledWith({ width: 1600, height: 900 });

    show('notes');
    resize.mockClear();
    fixture.componentInstance.remeasure();
    expect(resize).not.toHaveBeenCalled();
  });

  it('keeps a view mounted, hidden, while another shows, and does not mount it twice', () => {
    const board = vi.fn<ViewSpaceMounter>();
    const map = vi.fn<ViewSpaceMounter>();
    space('acme.board', board);
    space('acme.map', map);
    show('acme.board');
    show('acme.map');
    expect([body('acme.board')?.hidden, body('acme.map')?.hidden]).toEqual([true, false]);

    show('notes');
    expect(host().hidden).toBe(true);
    show('acme.board');
    expect(board).toHaveBeenCalledTimes(1);
    expect(map).toHaveBeenCalledTimes(1);
    expect(body('acme.board')?.hidden).toBe(false);
  });

  it('disposes a view with its registration, mounted or hidden -- a returned function or a returned object', () => {
    const disposeBoard = vi.fn();
    const disposeMap = vi.fn();
    const removeBoard = space('acme.board', () => disposeBoard);
    const removeMap = space('acme.map', () => ({ dispose: disposeMap }));
    show('acme.board');
    show('acme.map');

    removeBoard();
    TestBed.tick();
    expect(disposeBoard).toHaveBeenCalledTimes(1);
    expect(body('acme.board')).toBeNull();

    removeMap();
    TestBed.tick();
    expect(disposeMap).toHaveBeenCalledTimes(1);
    expect(body('acme.map')).toBeNull();
  });

  it('disposes every mounted view with the shell', () => {
    const dispose = vi.fn();
    space('acme.board', () => dispose);
    show('acme.board');
    fixture.destroy();
    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it("a plugin's mount that throws costs a log line, never the shell", () => {
    space('acme.board', () => {
      throw new Error('boom');
    });
    show('acme.board');
    expect(logged).toEqual(['error view "acme.board" of plugin "acme": boom']);
    expect(host().hidden).toBe(false);
  });
});
