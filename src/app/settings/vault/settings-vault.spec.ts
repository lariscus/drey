import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { DEFAULT_APP_CONFIG, type AppConfig } from '../../../../shared/app-config';
import type { WorkspaceState, WorkspaceView } from '../../../../shared/ipc-api';
import type { PiaAccess } from '../../../../packages/workspace/src/pia-access';
import { SettingsService } from '../../services/settings.service';
import { WorkspaceService } from '../../workspace';
import { SettingsVault } from './settings-vault';
import { WorkspaceSettingsNav } from './workspace-settings-nav';

function view(id: string, name: string, active: boolean, extra: Partial<WorkspaceView> = {}): WorkspaceView {
  return {
    id,
    name,
    color: '',
    icon: '',
    mainFolder: `E:/Notes/${name}`,
    definitionIn: 'main',
    definitionFile: `E:/Notes/${name}/.drey/workspace.md`,
    ticketStore: `E:/Notes/${name}/.drey/tickets`,
    active,
    exists: true,
    purpose: '',
    sources: [
      { name, kind: 'main', path: `E:/Notes/${name}`, written: '.', exists: true, located: false, vaultId: `v-${id}` },
      { name: `${id}-repo`, kind: 'repository', path: `E:/projects/${id}`, written: '', exists: true, located: true, vaultId: `v-${id}-repo` },
    ],
    noteFolders: {},
    problems: [],
    ...extra,
  };
}

const STATE: WorkspaceState = {
  enabled: true,
  workspaces: [view('drey', 'Drey', true, { noteFolders: { templates: 'tpl' } }), view('lariscus', 'Lariscus', false, { noteFolders: { daily: 'journal' } })],
  activeId: 'drey',
  newWorkspacesIn: 'C:/Users/me/Drey',
  deviceNoteFolders: { daily: 'daily', templates: 'templates', prompts: 'prompts' },
};

/** The Settings service as the page uses it: the draft and the few mutators. */
function fakeSettings(): { service: unknown; patches: unknown[]; adopted: { n: number } } {
  const config: AppConfig = structuredClone(DEFAULT_APP_CONFIG);
  const draft = signal<AppConfig | null>(config);
  const patches: unknown[] = [];
  const adopted = { n: 0 };
  const service = { config: () => null,
    draft,
    patchVault: (patch: Partial<AppConfig['vault']>) => {
      patches.push(patch);
      draft.update((c) => (c === null ? c : { ...c, vault: { ...c.vault, ...patch } }));
    },
    patchTemplates: () => undefined,
    adoptNoteFolders: async () => {
      adopted.n++;
    },
  };
  return { service, patches, adopted };
}

describe('Settings → Workspace, list and drill-down (req-602)', () => {
  let fixture: ComponentFixture<SettingsVault>;
  let ws: WorkspaceService;
  let nav: WorkspaceSettingsNav;
  let fake: ReturnType<typeof fakeSettings>;
  const root = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const heads = (): string[] => [...root().querySelectorAll('.sc-head')].map((h) => h.textContent?.trim() ?? '');
  const field = (id: string): HTMLInputElement => root().querySelector<HTMLInputElement>(`#${id}`)!;

  beforeEach(async () => {
    delete (window as { dreyApi?: unknown }).dreyApi;
    fake = fakeSettings();
    await TestBed.configureTestingModule({
      imports: [SettingsVault],
      providers: [{ provide: SettingsService, useValue: fake.service }],
    }).compileComponents();
    ws = TestBed.inject(WorkspaceService);
    ws.state.set(STATE);
    nav = TestBed.inject(WorkspaceSettingsNav);
    nav.back();
    fixture = TestBed.createComponent(SettingsVault);
    fixture.detectChanges();
  });

  it('opens on General and the list: every workspace a link, the active one marked', () => {
    expect([...root().querySelectorAll('.ws-part')].map((p) => p.textContent?.trim())).toEqual(['General', 'Workspaces']);
    expect(heads()).toEqual(['External changes', 'Links', 'History']);
    expect(root().querySelector('[data-setting-key="workspace.newIn"]')?.textContent).toContain('C:/Users/me/Drey');
    const rows = [...root().querySelectorAll<HTMLButtonElement>('button[data-workspace]')];
    expect(rows.map((r) => r.querySelector('.sc-name')?.textContent)).toEqual(['Drey', 'Lariscus']);
    expect(rows[0].textContent).toContain('Active');
    expect(rows[1].textContent).not.toContain('Active');
    // The link fallbacks are on each workspace's page now (4A).
    expect(root().querySelector('[id^="vault-fallback-"]')).toBeNull();
  });

  it('chooses, changes and lets go of the notes folder, and opens its page without *Open*', async () => {
    const row = (): Element => root().querySelector('[data-setting-key="workspace.notesFolder"]')!;
    const press = (action: string): void => row().querySelector<HTMLButtonElement>(`[data-action="${action}"]`)!.click();
    const choose = vi.spyOn(ws, 'chooseNotesFolder').mockResolvedValue();
    press('notes-choose');
    expect(choose).toHaveBeenCalledOnce();
    ws.state.set({ ...STATE, notes: view('mine', 'Mine', false, { notes: 'only' }) });
    fixture.detectChanges();
    expect(row().textContent).toContain('E:/Notes/Mine');
    expect([...root().querySelectorAll('button[data-workspace]')].map((b) => b.getAttribute('data-workspace'))).toEqual(['drey', 'lariscus']);
    press('notes-change');
    expect(choose).toHaveBeenCalledTimes(2);
    const set = vi.spyOn(ws, 'setNotesFolder').mockResolvedValue(null);
    press('notes-remove');
    expect(set).toHaveBeenCalledWith(null);
    press('notes-options');
    fixture.detectChanges();
    expect(root().querySelector('[data-workspace-page="mine"]')).not.toBeNull();
    expect(root().querySelector('[data-action="open"]')).toBeNull();
  });

  it('opens the active workspace on its page and comes back with the arrow', () => {
    root().querySelector<HTMLButtonElement>('button[data-workspace="drey"]')!.click();
    fixture.detectChanges();
    expect(root().querySelector('[data-workspace-page="drey"]')?.textContent).toContain('Drey');
    // Pia's access (req-814) stands right after Folders.
    expect(heads()).toEqual(['Folders', 'Pia access', 'Text from others', 'Repository tools', 'Notes in the main folder', 'Links', 'Workspace file']);
    expect(field('templates-dir').value).toBe('tpl');
    expect(field('ws-daily').value).toBe('daily');
    expect(root().querySelector('[data-action="open"]')).toBeNull();
    expect(root().querySelector('[data-action="forget"]')).toBeNull();
    root().querySelector<HTMLButtonElement>('[data-action="back"]')!.click();
    fixture.detectChanges();
    expect(root().querySelector('[data-workspace-page]')).toBeNull();
    expect(root().querySelectorAll('button[data-workspace]').length).toBe(2);
  });

  it('sets up an inactive workspace on its own page: its folders, its sources, Open and Remove from list', async () => {
    const update = vi.spyOn(ws, 'update').mockResolvedValue();
    const switchTo = vi.spyOn(ws, 'switchTo').mockResolvedValue();
    nav.open('lariscus');
    fixture.detectChanges();
    // A key the definition leaves out shows this device's value.
    expect(field('templates-dir').value).toBe('templates');
    expect(field('ws-daily').value).toBe('journal');
    const prompts = field('prompts-dir');
    prompts.value = 'asks';
    prompts.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    expect(update).toHaveBeenCalledWith('lariscus', { promptsFolder: 'asks' });
    // req-676: the deny list's added patterns, one per line.
    const deny = root().querySelector<HTMLTextAreaElement>('#ws-deny')!;
    expect(deny.value).toBe('');
    deny.value = '*.sql\nprivate/';
    deny.dispatchEvent(new Event('change'));
    expect(update).toHaveBeenCalledWith('lariscus', { deny: ['*.sql', 'private/'] });
    // Only the active workspace's folders are laid over the config.
    expect(fake.adopted.n).toBe(0);

    const fallback = field('vault-fallback-v-lariscus-repo');
    fallback.checked = true;
    fallback.dispatchEvent(new Event('change'));
    expect(fake.patches).toEqual([{ linkFallbackVaults: ['v-lariscus-repo'] }]);
    expect(root().querySelector('#vault-fallback-v-drey')).toBeNull();

    expect(root().querySelector('[data-action="forget"]')).toBeNull();
    root().querySelector<HTMLButtonElement>('[data-action="open"]')!.click();
    expect(switchTo).toHaveBeenCalledWith('lariscus');
  });

  it('writes the active workspace\'s note folder and reads it back into the config', async () => {
    vi.spyOn(ws, 'update').mockResolvedValue();
    nav.open('drey');
    fixture.detectChanges();
    const daily = field('ws-daily');
    daily.value = 'days';
    daily.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    expect(fake.adopted.n).toBe(1);
  });

  it("writes Pia's access as one rule change per click: two removals in a row, Add folder… under each list, a source's root, and a folder inside the workspace or not (req-814; the lists since req-820)", async () => {
    const update = vi.spyOn(ws, 'update').mockResolvedValue();
    const pick = vi.spyOn(ws, 'pickFolder').mockResolvedValue(null);
    const held = { default: 'ask' as const, sources: { main: 'open' as const }, folders: { 'main/Journal': 'none' as const } };
    ws.state.set({ ...STATE, workspaces: [{ ...STATE.workspaces[0], pia: held }, STATE.workspaces[1]] });
    nav.open('drey');
    fixture.detectChanges();
    const card = (): HTMLElement => root().querySelector<HTMLElement>('[data-settings-section="pia-access"]')!;
    const add = (list: string): void => {
      card().querySelector<HTMLButtonElement>(`[data-action="add-folder"][data-list="${list}"]`)!.click();
    };
    const entries = (list: string): string[] => [...card().querySelectorAll<HTMLElement>(`[data-pia-entry][data-pia-list="${list}"]`)].map((row) => row.dataset['piaEntry'] ?? '');
    const hold = (pia: PiaAccess): void => {
      ws.state.set({ ...STATE, workspaces: [{ ...STATE.workspaces[0], pia }, STATE.workspaces[1]] });
      fixture.detectChanges();
    };

    // The second shape: no select; the main folder is released, one folder excluded.
    expect(card().querySelector('select')).toBeNull();
    expect(entries('allow')).toEqual(['main']);
    expect(entries('deny')).toEqual(['main/Journal']);

    // Two removals in a row, the second before the first write is back: each is sent as its own change, and the
    // card shows only what the workspace holds, no copy of its own.
    card().querySelector<HTMLButtonElement>('[data-pia-entry="main"] [data-action="remove"]')!.click();
    fixture.detectChanges();
    expect(entries('allow')).toEqual(['main']);
    card().querySelector<HTMLButtonElement>('[data-pia-entry="main/Journal"] [data-action="remove"]')!.click();
    await fixture.whenStable();
    expect(update.mock.calls).toEqual([
      ['drey', { piaChange: { op: 'remove', list: 'sources', key: 'main' } }],
      ['drey', { piaChange: { op: 'remove', list: 'folders', key: 'main/Journal' } }],
    ]);

    // The page goes on from the right the workspace now holds.
    hold({ default: 'ask' });
    expect(entries('allow')).toEqual([]);
    expect(entries('deny')).toEqual([]);

    // *Add folder…* under Excluded: a folder inside the main folder goes on that list, as excluded.
    pick.mockResolvedValue('E:\\Notes\\Drey\\Journal');
    add('deny');
    await fixture.whenStable();
    const excluded = { default: 'ask' as const, folders: { 'main/Journal': 'none' as const } };
    expect(update).toHaveBeenLastCalledWith('drey', { piaChange: { op: 'set', list: 'folders', key: 'main/Journal', state: 'none' } });
    expect(root().querySelector('[data-error="pia-folder"]')).toBeNull();
    hold(excluded);
    expect(entries('deny')).toEqual(['main/Journal']);

    // *Add folder…* under Released with the main folder's own root: the source itself goes on the list (req-820).
    pick.mockResolvedValue('E:\\Notes\\Drey');
    add('allow');
    await fixture.whenStable();
    expect(update).toHaveBeenLastCalledWith('drey', { piaChange: { op: 'set', list: 'sources', key: 'main', state: 'open' } });
    expect(root().querySelector('[data-error="pia-folder"]')).toBeNull();

    // *Add folder…* under Private.
    pick.mockResolvedValue('E:/Notes/Drey/Money');
    add('local');
    await fixture.whenStable();
    expect(update).toHaveBeenLastCalledWith('drey', { piaChange: { op: 'set', list: 'folders', key: 'main/Money', state: 'local' } });

    // A folder outside the workspace is not placed; the card says so and nothing is written.
    const before = update.mock.calls.length;
    pick.mockResolvedValue('E:/Notes/DreyOther/private');
    add('allow');
    await fixture.whenStable();
    expect(update.mock.calls.length).toBe(before);
    expect(root().querySelector('[data-error="pia-folder"]')?.textContent).toContain('This folder is not inside a folder of this workspace.');

    // A cancelled picker places nothing and says nothing.
    pick.mockResolvedValue(null);
    add('deny');
    await fixture.whenStable();
    expect(update.mock.calls.length).toBe(before);
    expect(root().querySelector('[data-error="pia-folder"]')).toBeNull();

    // A file whose default is not *ask*: the card says what the rest is, and its way back leaves through the page's write.
    hold({ default: 'none', sources: { main: 'open' }, folders: { 'main/Journal': 'ask' } });
    expect(card().querySelector('[data-pia-entry="main/Journal"]')).toBeNull();
    card().querySelector<HTMLButtonElement>('[data-action="default-reset"]')!.click();
    await fixture.whenStable();
    expect(update).toHaveBeenLastCalledWith('drey', { piaChange: { op: 'default', state: 'ask' } });
  });

  it('greys a workspace whose main folder is not on this device and says so', () => {
    ws.state.set({ ...STATE, workspaces: [STATE.workspaces[0], view('private', 'Private', false, { exists: false })] });
    nav.open('private');
    fixture.detectChanges();
    expect(root().querySelector('[data-warning="missing"]')?.textContent).toContain('E:/Notes/Private');
    expect(field('ws-name').disabled).toBe(true);
    expect(root().querySelector<HTMLButtonElement>('[data-action="open"]')!.disabled).toBe(true);
  });

  it('falls back to the list when the open workspace is forgotten', () => {
    nav.open('lariscus');
    fixture.detectChanges();
    ws.state.set({ ...STATE, workspaces: [STATE.workspaces[0]] });
    fixture.detectChanges();
    expect(root().querySelector('[data-workspace-page]')).toBeNull();
  });

  it('lists every workspace with an icon-only Remove from list that asks the service (req-771)', () => {
    const forget = vi.spyOn(ws, 'forget').mockResolvedValue();
    const buttons = [...root().querySelectorAll<HTMLButtonElement>('button[data-remove]')];
    expect(buttons.map((b) => b.dataset['remove'])).toEqual(['drey', 'lariscus']);
    expect(buttons[0].title).toBe('Remove from list');
    expect(buttons[0].getAttribute('aria-label')).toBe('Remove from list');
    expect(buttons[0].textContent?.trim()).toBe('');
    buttons[1].click();
    expect(forget).toHaveBeenCalledWith('lariscus');
  });

  it('Add workspace…: a listed workspace is marked, a folder without one offers New workspace here (req-771)', async () => {
    const add = vi.spyOn(ws, 'addWorkspace');
    add.mockResolvedValueOnce({ kind: 'listed', id: 'lariscus' });
    root().querySelector<HTMLButtonElement>('[data-action="add"]')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(root().querySelector('.ws-item.shown [data-workspace="lariscus"]')).not.toBeNull();

    add.mockResolvedValueOnce({ kind: 'no_workspace', folder: 'E:/Elsewhere' });
    root().querySelector<HTMLButtonElement>('[data-action="add"]')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(root().querySelector('.ws-item.shown')).toBeNull();
    expect(root().querySelector('[data-warning="no-workspace"]')?.textContent).toContain('does not contain a workspace');
    root().querySelector<HTMLButtonElement>('[data-action="new-here"]')!.click();
    expect(ws.creating()).toBe(true);
    expect(ws.creatingFolder()).toBe('E:/Elsewhere');
  });

  it('keeps the device page without workspaces: note folders, link fallbacks, New workspace', () => {
    ws.state.set({ enabled: false, workspaces: [], activeId: null, newWorkspacesIn: '' });
    fixture.detectChanges();
    expect(heads()).toEqual(['External changes', 'Links', 'History', 'Note folders']);
    expect(root().querySelector('[data-setting-key="workspace.newIn"]')).toBeNull();
    expect(root().querySelector('[data-setting-key="workspace.new"]')?.textContent).toContain('New workspace');
  });
});

describe('WorkspaceSettingsNav.reveal (req-602)', () => {
  it('opens the active workspace for its sections, the list for the device ones', () => {
    TestBed.configureTestingModule({});
    const ws = TestBed.inject(WorkspaceService);
    const nav = TestBed.inject(WorkspaceSettingsNav);
    ws.state.set(STATE);
    nav.reveal('notes');
    expect(nav.openId()).toBe('drey');
    nav.reveal('crew-workspace');
    expect(nav.openId()).toBe('drey');
    nav.reveal('history');
    expect(nav.openId()).toBeNull();
    nav.open('lariscus');
    nav.reveal(null);
    expect(nav.openId()).toBeNull();
    ws.state.set({ enabled: false, workspaces: [], activeId: null, newWorkspacesIn: '' });
    nav.reveal('notes');
    expect(nav.openId()).toBeNull();
  });
});

describe('Settings → Workspace stays put when another workspace is removed (D-175)', () => {
  it('keeps the list page and the other rows when a workspace leaves the list', async () => {
    delete (window as { dreyApi?: unknown }).dreyApi;
    const fake = fakeSettings();
    await TestBed.configureTestingModule({ imports: [SettingsVault], providers: [{ provide: SettingsService, useValue: fake.service }] }).compileComponents();
    const ws = TestBed.inject(WorkspaceService);
    ws.state.set(STATE);
    TestBed.inject(WorkspaceSettingsNav).back();
    const fixture = TestBed.createComponent(SettingsVault);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const row = root.querySelector('[data-workspace="drey"]');
    ws.state.set({ ...STATE, workspaces: [STATE.workspaces[0]] });
    fixture.detectChanges();
    expect(root.querySelector('[data-workspace="drey"]')).toBe(row);
    expect(root.querySelector('[data-workspace="lariscus"]')).toBeNull();
    expect(root.querySelector('.ws-part[data-part="workspaces"]')).not.toBeNull();
  });
});
