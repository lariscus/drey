import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { normalizeAppConfig, type AppConfig } from '../../../../shared/app-config';
import { withConfigChange, type ConfigChange } from '../../../../shared/config/config-change';
import type { DreyApi } from '../../../../shared/ipc-api';
import { I18nService } from '../../i18n';
import { CommentAuthorService } from '../../services/comment-author.service';
import { SettingsService } from '../../services/settings.service';
import { SettingsPiaCard } from './settings-pia-card';

describe('Settings, Pia, her card', () => {
  let fixture: ComponentFixture<SettingsPiaCard>;
  let settings: SettingsService;
  let disk: AppConfig;
  const root = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const input = (): HTMLInputElement => root().querySelector<HTMLInputElement>('#assistant-name')!;

  beforeEach(async () => {
    localStorage.clear();
    disk = normalizeAppConfig({ assistant: { name: 'Fennek' } });
    window.dreyApi = {
      getConfig: () => Promise.resolve(structuredClone(disk)),
      reviewAuthor: () => Promise.resolve('max'),
      changeConfig: (change: ConfigChange) => {
        disk = normalizeAppConfig(withConfigChange(disk, change));
        return Promise.resolve(structuredClone(disk));
      },
    } as unknown as DreyApi;
    settings = TestBed.inject(SettingsService);
    await settings.load();
    settings.openScreen();
    await TestBed.inject(CommentAuthorService).ready;
    fixture = TestBed.createComponent(SettingsPiaCard);
    fixture.detectChanges();
  });

  afterEach(async () => {
    fixture.destroy();
    await settings.flush();
    delete (window as { dreyApi?: unknown }).dreyApi;
  });

  function type(text: string): void {
    input().value = text;
    input().dispatchEvent(new Event('change'));
    fixture.detectChanges();
  }

  it('has her switch and *Speaks by herself*', async () => {
    const press = (id: string): void => root().querySelector<HTMLInputElement>(id)!.click();
    press('#pia-speaks-up');
    press('#pia-on');
    await settings.flush();
    expect([disk.assistant.speaksUp, disk.plugins.disabled]).toEqual([false, ['assistant']]);
  });

  it('stores a name when the field is left', async () => {
    expect(input().value).toBe('Fennek');
    type(' Juno ');
    await settings.flush();
    expect(disk.assistant.name).toBe('Juno');
  });

  it('keeps a text that cannot be a name in the field, says why, and stores nothing', async () => {
    type('User');
    expect(root().querySelector('.status-error')?.textContent).toContain('marks your own messages');
    type('Max');
    expect([input().value, root().querySelector('.status-error')?.textContent]).toEqual(['Max', 'This is your own name on comments. Choose another name.']);
    type('a: b');
    expect([input().value, root().querySelector('.status-error')?.textContent]).toEqual(['a: b', 'Use up to 24 letters, digits, spaces or hyphens.']);
    await settings.flush();
    expect(disk.assistant.name).toBe('Fennek');
    type('');
    await settings.flush();
    expect([disk.assistant.name, root().querySelector('.status-error')]).toEqual(['', null]);
  });

  it('is greyed with the reason while a plugin’s name is in force', () => {
    const ends: (() => void)[] = [];
    TestBed.inject(I18nService).pluginFacade('other', (letGo) => ends.push(letGo)).setNames({ pia: 'Mara' });
    fixture.detectChanges();
    expect([input().disabled, input().value, input().title]).toEqual([true, 'Mara', 'A plugin has set the name Mara.']);
    ends.forEach((end) => end());
    fixture.detectChanges();
    expect([input().disabled, input().value]).toEqual([false, 'Fennek']);
  });
});
