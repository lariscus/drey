import { TestBed } from '@angular/core/testing';
import { normalizeAppConfig, type AppConfig } from '../../../shared/app-config';
import { withConfigChange, type ConfigChange } from '../../../shared/config/config-change';
import type { DreyApi } from '../../../shared/ipc-api';
import { SettingsService } from '../services/settings.service';
import { VaultService } from '../vault';
import { SettingsAssistant } from './settings-assistant';
import { SettingsCategoryRegistry } from './settings-registry.service';

/** Settings, Pia, switched off: what is left of the page, and of its place in the list. */
it('has her switch, the way to her chats, her memory and the other programs, and none of her parts', async () => {
  let disk: AppConfig = normalizeAppConfig({ plugins: { disabled: ['assistant'] }, mcp: { enabled: true } });
  const revealVaultPath = vi.fn(() => Promise.resolve());
  window.dreyApi = {
    getConfig: () => Promise.resolve(structuredClone(disk)),
    changeConfig: (change: ConfigChange) => Promise.resolve(structuredClone((disk = normalizeAppConfig(withConfigChange(disk, change))))),
    listMemory: () => Promise.resolve([]),
    waitingMemory: () => Promise.resolve([]),
    revealVaultPath,
  } as unknown as DreyApi;
  const settings = TestBed.inject(SettingsService);
  await settings.load();
  settings.openScreen();
  TestBed.inject(VaultService).activeVaultId.set('v1');
  const fixture = TestBed.createComponent(SettingsAssistant);
  await fixture.whenStable();
  const root = fixture.nativeElement as HTMLElement;
  const press = (action: string): void => root.querySelector<HTMLButtonElement>(`[data-action="${action}"]`)!.click();
  expect([...root.querySelectorAll('.sc-name')].map((one) => one.textContent)).toEqual(['Pia', 'Chats', 'Memory', 'MCP server']);
  expect(root.textContent).toContain('Off. She calls no model and does nothing in the background.');
  expect(root.textContent).toContain('On. Your notes and tickets, with your rules.');
  expect(TestBed.inject(SettingsCategoryRegistry).categoryFor('assistant')).toMatchObject({ sections: undefined, entries: [{ key: 'assistant.on' }] });
  press('open-chats');
  expect(revealVaultPath).toHaveBeenCalledWith('chats', 'v1');
  press('open-mcp');
  expect(settings.openCategory()).toBe('mcp');
  root.querySelector<HTMLInputElement>('#pia-on')!.click();
  await settings.flush();
  expect(disk.plugins.disabled).toEqual([]);
  expect(TestBed.inject(SettingsCategoryRegistry).categoryFor('assistant')?.sections?.map(({ id }) => id)).toContain('memory');
  delete (window as { dreyApi?: unknown }).dreyApi;
});
