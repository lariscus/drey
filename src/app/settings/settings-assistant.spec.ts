import { TestBed } from '@angular/core/testing';
import { normalizeAppConfig, type AppConfig } from '../../../shared/app-config';
import { withConfigChange, type ConfigChange } from '../../../shared/config/config-change';
import type { SkillUsers } from '../../../shared/ipc/skills';
import { SkillListService, SkillRemover } from '../skill-list';
import type { DreyApi } from '../../../shared/ipc-api';
import { SettingsService } from '../services/settings.service';
import { VaultService } from '../vault';
import { SettingsAssistant } from './settings-assistant';
import { SettingsCategoryRegistry } from './settings-registry.service';

/** Settings, Pia, switched off: what is left of the page, and of its place in the list. */
it('has her switch, the way to her chats, her memory and the other programs, and none of her parts', async () => {
  let disk: AppConfig = normalizeAppConfig({ plugins: { disabled: ['assistant'] }, mcp: { enabled: true } });
  let users: SkillUsers | null = null;
  const revealVaultPath = vi.fn(() => Promise.resolve());
  window.dreyApi = {
    getConfig: () => Promise.resolve(structuredClone(disk)),
    changeConfig: (change: ConfigChange) => Promise.resolve(structuredClone((disk = normalizeAppConfig(withConfigChange(disk, change))))),
    listMemory: () => Promise.resolve([]),
    waitingMemory: () => Promise.resolve([]),
    revealVaultPath,
    listSkills: () => Promise.resolve([]),
    skillUsers: () => Promise.resolve(users),
  } as unknown as DreyApi;
  TestBed.configureTestingModule({ providers: [{ provide: SkillRemover, useValue: {} }] });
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
  // Agents of a plugin have his skills: then the list stays, for them alone (ADR-0235).
  expect(root.querySelector('app-settings-skills')).toBeNull();
  users = {};
  await TestBed.inject(SkillListService).load();
  await fixture.whenStable();
  expect(root.querySelector('app-settings-skills')).not.toBeNull();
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
