import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ActionReply } from '../../shared/service-window/contract';
import type { ServicePartView } from '../../shared/plugin-api/service-view';
import { PartLooks } from './part-looks';
import { TrayController } from './tray-controller';

/** The tray (req-165, board 8a's inset) over a mocked Electron: the icon follows the setting, the menu the service, the picture its state (req-276). */
const trays: Array<{ menu: Array<Record<string, unknown>>; destroyed: boolean; tooltip: string; image: unknown; handlers: Record<string, () => void> }> = [];

vi.mock('electron', () => {
  class Tray {
    readonly entry = { menu: [] as Array<Record<string, unknown>>, destroyed: false, tooltip: '', image: null as unknown, handlers: {} as Record<string, () => void> };
    constructor(image: unknown) {
      this.entry.image = image;
      trays.push(this.entry);
    }
    on(event: string, handler: () => void): void {
      this.entry.handlers[event] = handler;
    }
    setImage(image: unknown): void {
      this.entry.image = image;
    }
    setToolTip(text: string): void {
      this.entry.tooltip = text;
    }
    setContextMenu(menu: Array<Record<string, unknown>>): void {
      this.entry.menu = menu;
    }
    destroy(): void {
      this.entry.destroyed = true;
    }
  }
  return {
    Tray,
    Menu: { buildFromTemplate: (template: unknown) => template },
  };
});


/** A part with a component, a choice and an entry that asks. */
const view: ServicePartView = {
  rows: { sync: { label: 'Folder sync', detail: '', actions: [], settings: null } },
  menu: [
    { id: 'when', label: 'When: Never', enabled: true, choices: [{ id: 'when:night', label: 'At night', checked: false }, { id: 'when:never', label: 'Never', checked: true }] },
    { id: 'end', label: 'End it…', enabled: true, confirm: { message: 'End 1 sync?', button: 'End' } },
    { id: 'now', label: 'Sync now', enabled: false },
  ],
};

describe('TrayController', () => {
  const calls = {
    locked: vi.fn(async () => true),
    status: vi.fn(async () => ({ settings: { enabled: true, autostart: true } }) as Record<string, unknown> | null),
    runs: vi.fn(async () => [{ part: 'notes', info: { state: 'running' } }, { part: 'notes', info: { state: 'done' } }]),
    views: vi.fn(async () => ({ notes: view })),
    choose: vi.fn(async (): Promise<ActionReply> => ({ ok: true })),
    setAutostart: vi.fn(async () => ({ ok: true as const })),
    shutdown: vi.fn(async () => ({ ok: true as const })),
  };
  const confirmations = { entry: vi.fn(async () => true), quitService: vi.fn(async () => false), refused: vi.fn(async () => undefined) };
  const openWindow = vi.fn();
  const notices = { look: vi.fn() };
  const pictures = { tray: (status: string) => `tray:${status}`, menuDot: (status: string) => `dot:${status}` };
  const make = () =>
    new TrayController({ calls: calls as never, looks: new PartLooks(), notices, confirmations: confirmations as never, drey: { open: vi.fn() } as never, pictures: pictures as never, openWindow });

  beforeEach(() => {
    trays.length = 0;
    vi.clearAllMocks();
  });

  it('shows and drops the icon with the setting; a click opens the window', () => {
    const tray = make();
    tray.setVisible(true);
    expect(tray.visible).toBe(true);
    trays[0]!.handlers['click']!();
    expect(openWindow).toHaveBeenCalled();
    tray.setVisible(false);
    expect(trays[0]!.destroyed).toBe(true);
  });

  it("the menu as board 8a draws it, from the service's state", async () => {
    const tray = make();
    tray.setVisible(true);
    await tray.refresh();
    const menu = trays[0]!.menu;
    expect(menu.map((item) => item['label'] ?? item['type'])).toEqual([
      'Drey Service · running',
      'Open Drey Service…',
      'Open Drey',
      'When: Never',
      'End it…',
      'Sync now',
      'separator',
      'Start with Windows',
      'Quit service',
    ]);
    expect(menu.slice(3, 6).map((item) => item['enabled'])).toEqual([true, true, false]);
    expect(menu[7]).toMatchObject({ type: 'checkbox', checked: true });
    expect(trays[0]!.tooltip).toBe('Drey Service · running');
  });

  it('what a part put in goes to the part, asked first where it wants that; quit asks while sessions live and does nothing on cancel', async () => {
    const tray = make();
    tray.setVisible(true);
    await tray.refresh();
    const menu = trays[0]!.menu as Array<{ click?: () => void; submenu?: Array<Record<string, unknown> & { click: () => void }> }>;
    expect(menu[3]!.submenu).toMatchObject([{ label: 'At night', type: 'radio', checked: false }, { label: 'Never', checked: true }]);
    menu[3]!.submenu![0]!.click();
    menu[4]!.click!();
    menu[8]!.click!();
    await vi.waitFor(() => expect(calls.choose.mock.calls).toEqual([['notes', 'when:night', false], ['notes', 'end', true]]));
    expect(confirmations.entry.mock.calls).toEqual([[{ message: 'End 1 sync?', button: 'End' }]]);
    expect(confirmations.quitService).toHaveBeenCalledWith(1);
    expect(calls.shutdown).not.toHaveBeenCalled();
    confirmations.entry.mockResolvedValueOnce(false);
    menu[4]!.click!();
    await tray.refresh();
    expect(calls.choose).toHaveBeenCalledTimes(2);
  });

  it('says it when a part, or the service, refuses what was chosen', async () => {
    const tray = make();
    tray.setVisible(true);
    await tray.refresh();
    calls.choose.mockResolvedValueOnce({ ok: false, error: 'notes: busy' });
    (trays[0]!.menu[4] as { click(): void }).click();
    await vi.waitFor(() => expect(confirmations.refused.mock.calls).toEqual([['notes: busy']]));
  });

  it('never asks the service twice at a time; who asks meanwhile gets a look of his own after it', async () => {
    const tray = make();
    let answer = (): void => undefined;
    calls.views.mockReturnValueOnce(new Promise((resolve) => (answer = () => resolve({ notes: view }))));
    const both = [tray.refresh(), tray.refresh(), tray.refresh()];
    await Promise.resolve();
    expect(calls.views).toHaveBeenCalledTimes(1);
    answer();
    await Promise.all(both);
    expect(calls.views).toHaveBeenCalledTimes(2);
  });

  it('with the service gone: stopped (grey), entries off', async () => {
    calls.locked.mockResolvedValueOnce(false);
    calls.status.mockResolvedValueOnce(null);
    const tray = make();
    tray.setVisible(true);
    await tray.refresh();
    expect(trays[0]!.menu[0]!['label']).toBe('Drey Service · stopped');
    expect(trays[0]!.menu.at(-1)!['enabled']).toBe(false);
    expect(trays[0]!.image).toBe('tray:stopped');
    expect(tray.status).toBe('stopped');
  });

  it('the picture, the header dot and the tooltip follow the state (req-276)', async () => {
    const tray = make();
    tray.setVisible(true);
    expect(trays[0]!.image).toBe('tray:stopped');
    await tray.refresh();
    expect(tray.status).toBe('running');
    expect(trays[0]!.image).toBe('tray:running');
    expect(trays[0]!.menu[0]).toMatchObject({ label: 'Drey Service · running', icon: 'dot:running' });
    expect(trays[0]!.tooltip).toBe('Drey Service · running');

    calls.views.mockResolvedValueOnce({ notes: { ...view, waiting: 1 } });
    await tray.refresh();
    expect([trays[0]!.image, trays[0]!.tooltip]).toEqual(['tray:needs-you', 'Drey Service · needs you']);

    calls.status.mockResolvedValueOnce({ components: { sync: { state: 'failed' } } });
    await tray.refresh();
    expect(trays[0]!.image).toBe('tray:problem');
    expect(tray.windowStatus).toEqual({ status: 'problem', description: trays[0]!.tooltip });
    expect(trays[0]!.tooltip).toBe('Drey Service · problem\nFolder sync failed');

    calls.status.mockResolvedValueOnce(null);
    await tray.refresh();
    expect(tray.status).toBe('problem');
    expect(trays[0]!.tooltip).toBe('Drey Service · problem\nThe service does not answer');
    expect(trays[0]!.menu.at(-1)!['enabled']).toBe(false);
  });
});
