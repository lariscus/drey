import { signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { DEFAULT_APP_CONFIG, type AppConfig, type UpdatesConfig } from '../../../../shared/app-config';
import type { UpdateStatus } from '../../../../shared/ipc-api';
import type { OwnVersionsView } from '../../../../shared/own-versions';
import { SettingsService } from '../../services/settings.service';
import { UpdateService } from '../../services/update.service';
import { SettingsUpdates } from './settings-updates';

const STATUS: UpdateStatus = { phase: 'idle', currentVersion: '0.10.0-rc.3', availableVersion: null, channel: 'own', updatesItself: true, ownVersions: true, stopsPlugins: [], progressPercent: null, error: null };
const at = (hour: number, minute: number): string => new Date(new Date().setHours(hour, minute, 0, 0)).toISOString();
const VIEW: OwnVersionsView = {
  folder: 'E:\\versions',
  running: { id: 'c', label: 'Drey 0.10.0-rc.3', plugins: ['Crew 1.1.0-rc.7'], title: 'Comment on a plan', ticket: 'T-0412', since: at(14, 20) },
  runningWorked: false,
  worked: { id: 'b', label: 'Drey 0.10.0-rc.2', plugins: ['Crew 1.1.0-rc.6'], title: 'Faster search', ticket: null, until: at(14, 20) },
  noWayBack: null,
  offered: null,
  heldBack: null,
};

/** The words of an element, a blank between two parts of it. */
function textOf(element: Element): string {
  const words: string[] = [];
  for (const walk = document.createTreeWalker(element, NodeFilter.SHOW_TEXT); walk.nextNode(); ) words.push(walk.currentNode.textContent!.trim());
  return words.filter((word) => word !== '').join(' ');
}

/** Settings, About, Updates with *My versions* (ADR-0165). */
describe('SettingsUpdates', () => {
  let fixture: ComponentFixture<SettingsUpdates>;
  let update: UpdateService;
  const patched: Array<Partial<UpdatesConfig>> = [];
  const draft = signal<AppConfig | null>(null);

  const page = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const rows = (): string[] => Array.from(page().querySelectorAll('.sc-row'), textOf);
  const button = (name: string): HTMLButtonElement | undefined => Array.from(page().querySelectorAll('button')).find((one) => one.textContent?.trim() === name);

  function show(updates: Partial<UpdatesConfig>, status: Partial<UpdateStatus> = {}, view: OwnVersionsView | null = VIEW): void {
    draft.set({ ...DEFAULT_APP_CONFIG, updates: { ...DEFAULT_APP_CONFIG.updates, ...updates } });
    update.status.set({ ...STATUS, ...status });
    update.own.set(view);
    fixture.detectChanges();
  }

  beforeEach(() => {
    delete (window as { dreyApi?: unknown }).dreyApi;
    patched.length = 0;
    const settings = { draft, patchUpdates: (patch: Partial<UpdatesConfig>) => patched.push(patch), flush: () => Promise.resolve() };
    TestBed.configureTestingModule({ imports: [SettingsUpdates], providers: [{ provide: SettingsService, useValue: settings }] });
    update = TestBed.inject(UpdateService);
    fixture = TestBed.createComponent(SettingsUpdates);
  });

  it('has the third choice only where Drey can install an own version', () => {
    const choices = (): string[] => Array.from(page().querySelectorAll('option'), (option) => option.textContent!.trim());
    show({}, { channel: 'stable', ownVersions: false }, null);
    expect(choices()).toEqual(['Stable', 'Development']);
    show({}, { channel: 'stable' }, null);
    expect(choices()).toEqual(['Stable', 'Development', 'My versions']);
    expect(button('Releases page')).toBeDefined();
  });

  it('says what runs, which one worked last, and which ones are kept', () => {
    show({ channel: 'own', ownFolder: 'E:\\versions' });
    expect(rows()).toEqual([
      'Check for updates on start',
      expect.stringContaining('The versions you make on this computer. Drey does not ask GitHub.'),
      'Folder Drey offers only versions that you made with Make a version .',
      'Status Drey 0.10.0-rc.3 runs since 14:20 today. Contains: Comment on a plan (T-0412). Check for updates',
      'Last version that worked Drey 0.10.0-rc.2 with Crew 1.1.0-rc.6, until 14:20 today. Your notes, tickets and chats stay as they are now. Go back…',
      'Drey 0.10.0-rc.3 Comment on a plan (T-0412) Mark as working Running',
      'Drey 0.10.0-rc.2 Faster search Worked',
    ]);
    expect(button('Releases page')).toBeUndefined();
    const [accept, back] = [vi.spyOn(update, 'acceptOwn').mockReturnValue(), vi.spyOn(update, 'goBack').mockReturnValue()];
    button('Mark as working')!.click();
    button('Go back…')!.click();
    expect([accept, back].map(({ mock }) => mock.calls.length)).toEqual([1, 1]);
  });

  it('has no way back while the running version is the one that worked', () => {
    show({ channel: 'own', ownFolder: 'E:\\versions' }, {}, { ...VIEW, runningWorked: true, worked: null });
    expect(rows()).toContain('Last version that worked Drey 0.10.0-rc.3 with Crew 1.1.0-rc.7, the one that runs.');
    expect([button('Go back…'), button('Mark as working')]).toEqual([undefined, undefined]);
  });

  it('says why there is no way back, instead of a button that leads nowhere', () => {
    show({ channel: 'own', ownFolder: 'E:\\versions' }, {}, { ...VIEW, noWayBack: 'You cannot go back.' });
    expect(rows()).toContain('Last version that worked Drey 0.10.0-rc.2 with Crew 1.1.0-rc.6, until 14:20 today. You cannot go back.');
    expect(button('Go back…')).toBeUndefined();
  });

  it('installs what was found after Later, and says what is held back', () => {
    show({ channel: 'own', ownFolder: 'E:\\versions' }, { phase: 'downloaded', availableVersion: 'Drey 0.10.0-rc.4' }, { ...VIEW, heldBack: { label: 'Drey 0.10.0-rc.5', plugins: ['Crew'], needsDrey: false } });
    expect(rows().join('\n')).toContain('Drey 0.10.0-rc.4 is ready to install. Drey 0.10.0-rc.5 is not offered: Crew does not run with it.');
    const install = vi.spyOn(update, 'install').mockReturnValue();
    button('Install and restart')!.click();
    expect(install).toHaveBeenCalledOnce();
  });

  it('stores the typed folder and asks for one while there is none', () => {
    show({ channel: 'own' });
    expect(rows().join('\n')).toContain('Choose the folder with your versions.');
    expect(button('Check for updates')!.disabled).toBe(true);
    const field = page().querySelector<HTMLInputElement>('#updates-folder')!;
    field.value = ' E:\\mine ';
    field.dispatchEvent(new Event('change'));
    expect(patched).toEqual([{ ownFolder: 'E:\\mine' }]);
  });
});
