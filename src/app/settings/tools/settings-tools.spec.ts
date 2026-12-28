import { withConfigChange, type ConfigChange } from '../../../../shared/config/config-change';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { normalizeAppConfig, type AppConfig } from '../../../../shared/app-config';
import type { BlockedSitesState, DreyApi } from '../../../../shared/ipc-api';
import { SettingsService } from '../../services/settings.service';
import { SettingsTools } from './settings-tools';

describe('Settings, web search: one key per search provider', () => {
  let fixture: ComponentFixture<SettingsTools>;
  let settings: SettingsService;
  let disk: AppConfig;
  let list: BlockedSitesState;
  const openBlockedSites = vi.fn(() => Promise.resolve(true));
  const field = <T extends HTMLElement>(id: string): T => (fixture.nativeElement as HTMLElement).querySelector<T>(`#${id}`)!;

  beforeEach(async () => {
    vi.useFakeTimers();
    disk = normalizeAppConfig({ tools: { webSearch: { enabled: true, provider: 'brave' } } });
    list = { count: 3 };
    window.dreyApi = {
      getBlockedSites: () => Promise.resolve(list),
      openBlockedSites,
      getConfig: () => Promise.resolve(structuredClone(disk)),
      changeConfig: (change: ConfigChange) => {
        disk = normalizeAppConfig(withConfigChange(disk, change));
        return Promise.resolve(structuredClone(disk));
      },
    } as unknown as DreyApi;
    settings = TestBed.inject(SettingsService);
    await settings.load();
    settings.openScreen();
    fixture = TestBed.createComponent(SettingsTools);
    fixture.detectChanges();
  });

  afterEach(async () => {
    fixture.destroy();
    await settings.flush();
    vi.useRealTimers();
    delete (window as { dreyApi?: unknown }).dreyApi;
  });

  function set(id: string, value: string): void {
    const element = field<HTMLInputElement>(id);
    element.value = value;
    element.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  }
  const shownKey = (): string => field<HTMLInputElement>('tools-search-key').value;

  it('says what the list of blocked sites holds, and which line is wrong once he comes back', async () => {
    const row = (): HTMLElement => (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('[data-setting-key="tools.blocked-sites"] .sc-desc')!;
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();
    expect([row().textContent, row().classList.contains('status-error')]).toEqual(['3 sites', false]);
    field('tools-blocked-sites').click();
    expect(openBlockedSites).toHaveBeenCalledOnce();
    list = { fault: 'line', line: 7, text: 'harborbank' };
    window.dispatchEvent(new Event('focus'));
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();
    expect([row().textContent, row().classList.contains('status-error')]).toEqual(['Line 7, "harborbank", is not a site. The Assistant reads no page and no tab.', true]);
  });

  it('switching shows the key of the new provider or an empty field, and back needs no new entry', async () => {
    set('tools-search-key', 'invented-brave-key');
    set('tools-search-provider', 'tavily');
    expect(shownKey()).toBe('');
    set('tools-search-key', 'invented-tavily-key');
    await settings.flush();
    set('tools-search-provider', 'duckduckgo');
    set('tools-search-provider', 'brave');
    expect(shownKey()).toBe('invented-brave-key');
    set('tools-search-key', '');
    await settings.flush();
    expect(disk.tools.webSearch).toMatchObject({ provider: 'brave', apiKeys: { tavily: 'invented-tavily-key' } });
  });

  it('names a tool of a plugin he always allows, and asks about it again once he says so', async () => {
    expect(field('tools-ability-0')).toBeNull();
    settings.patchTools((tools) => void (tools.abilities['demo/demo_look'] = { approval: 'allow', tool: 'Look at the beds', plugin: 'Garden' }));
    fixture.detectChanges();
    const card = field('tools-ability-0').closest('app-set-card')!;
    expect([...card.querySelectorAll('h3, .sc-name, .sc-desc')].map((one) => one.textContent!.trim())).toEqual(['Always allowed', 'Look at the beds', 'Garden']);
    field('tools-ability-0').click();
    fixture.detectChanges();
    expect(field('tools-ability-0')).toBeNull();
    await settings.flush();
    expect(disk.tools.abilities).toEqual({});
  });
});
