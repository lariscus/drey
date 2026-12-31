import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { createPlaceMap, type PlaceMapHost } from '@markdown-surface/place-map/place-map';
// eslint-disable-next-line drey/module-barrel -- as in the service
import { WorkspaceService } from '../workspace/workspace.service';
import { PlaceMapService } from './place-map.service';
import { SettingsService } from './settings.service';

const SOURCE = 'Senso-ji | 35.7148, 139.7967 | Day 1\nno place';
const NOTE = { path: 'tokyo.md', vaultId: 'v' };

/** The service over a read point that knows one private folder, and blocks drawn with it. */
function setUp(always: boolean) {
  const marks = signal({});
  const closed = new Set(['private/tokyo.md']);
  (window as unknown as { dreyApi: unknown }).dreyApi = { isOpenToModels: async (path: string) => !closed.has(path), openExternal: async () => undefined };
  vi.stubGlobal('ResizeObserver', class {
    constructor(private readonly told: () => void) {}
    observe(node: HTMLElement): void {
      Object.defineProperties(node, { clientWidth: { value: 600 }, clientHeight: { value: 380 } });
      this.told();
    }
  });
  TestBed.configureTestingModule({
    providers: [
      { provide: SettingsService, useValue: { config: signal({ editor: { alwaysShowMaps: always } }), alwaysShowMapsNow: async () => undefined } },
      { provide: WorkspaceService, useValue: { state: marks } },
    ],
  });
  const maps = TestBed.inject(PlaceMapService);
  const drawn = async (host: PlaceMapHost): Promise<HTMLElement> => {
    const block = createPlaceMap(SOURCE, host);
    await settle();
    return block;
  };
  return { maps, drawn, closed, marks };
}

const settle = async (): Promise<void> => {
  TestBed.tick();
  await new Promise((done) => setTimeout(done));
};
const pictures = (block: HTMLElement): number => block.querySelectorAll('img').length;
const button = (block: HTMLElement, at: number): HTMLButtonElement => block.querySelectorAll<HTMLButtonElement>('.map-ask button')[at]!;

describe('which maps may load', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('loads nothing before the press, and then the maps of that note only', async () => {
    const { maps, drawn } = setUp(false);
    const [first, second, other] = [await drawn(maps.forNote(NOTE, '')), await drawn(maps.forNote(NOTE, '')), await drawn(maps.forNote({ ...NOTE, path: 'kyoto.md' }, ''))];
    expect([first, second, other].map(pictures)).toEqual([0, 0, 0]);
    expect(first.textContent).toContain('Senso-ji');
    button(first, 0).click();
    expect(pictures(first)).toBeGreaterThan(0);
    expect(pictures(second)).toBeGreaterThan(0);
    expect(pictures(other)).toBe(0);
  });

  it('loads by itself where maps are always shown, except in a private note, a chat, an answer and a note without a file', async () => {
    const { maps, drawn } = setUp(true);
    expect(pictures(await drawn(maps.forNote(NOTE, '')))).toBeGreaterThan(0);
    const shut = [
      maps.forNote({ ...NOTE, path: 'private/tokyo.md' }, ''),
      maps.forNote({ ...NOTE, path: null }, ''),
      maps.forNote({ ...NOTE, path: 'chats/one.md' }, '---\nkind: chat\n---\n'),
      maps.forAnswer(SOURCE),
    ];
    for (const host of shut) {
      const block = await drawn(host);
      expect(pictures(block)).toBe(0);
      expect(button(block, 1).getAttribute('aria-disabled')).toBe('true');
      button(block, 0).click();
      expect(pictures(block)).toBeGreaterThan(0);
    }
  });

  it('takes a map back when its folder is marked private', async () => {
    const { maps, drawn, closed, marks } = setUp(true);
    const block = await drawn(maps.forNote(NOTE, ''));
    closed.add('tokyo.md');
    marks.set({});
    await settle();
    expect(pictures(block)).toBe(0);
  });
});
