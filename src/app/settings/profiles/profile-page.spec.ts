import { Component, computed, inject, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DEFAULT_APP_CONFIG } from '../../../../shared/config/defaults';
import { FIRST_PROFILE, type AppConfig, type ProfilesConfig } from '../../../../shared/app-config';
import { SettingsService } from '../../services/settings.service';
import { ProfilePage } from './profile-page';
import { PiaProfiles } from './profile-settings.service';
import { SettingsProfiles } from './settings-profiles';

@Component({ imports: [ProfilePage, SettingsProfiles], template: `@if (profiles.page(); as row) { <app-profile-page [row]="row" /> } @else { <app-settings-profiles /> }` })
class Screen {
  protected readonly profiles = inject(PiaProfiles);
}

describe('Settings, Assistant, Profiles', () => {
  afterEach(() => void delete (window as { dreyApi?: unknown }).dreyApi);

  async function draw(noEffort: string | null = null) {
    const config = signal<AppConfig>(structuredClone({ ...DEFAULT_APP_CONFIG, llm: { ...DEFAULT_APP_CONFIG.llm, provider: 'anthropic', model: 'sonnet' } }));
    const settings = {
      draft: config,
      models: signal(['sonnet', 'haiku']),
      refreshModels: async () => undefined,
      patchProfiles: (change: (profiles: ProfilesConfig) => void) =>
        config.update((now) => {
          const next = structuredClone(now);
          change(next.profiles);
          return next;
        }),
    };
    (window as { dreyApi?: unknown }).dreyApi = {
      profileParts: async () => ({ plugins: [{ id: 'demo', name: 'Demo', description: 'Does a thing' }], models: [{ id: 'plugin:crew/opus', name: 'Opus 5.5', cannot: {} }] }),
      profileNoEffort: async () => noEffort,
      listAgentPlugins: async () => [],
    };
    TestBed.configureTestingModule({ providers: [{ provide: SettingsService, useValue: settings }] });
    const fixture = TestBed.createComponent(Screen);
    const root = fixture.nativeElement as HTMLElement;
    const settle = async (): Promise<void> => {
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    const press = async (selector: string): Promise<void> => {
      root.querySelector<HTMLElement>(selector)!.click();
      await settle();
    };
    const set = async (selector: string, value: string, kind = 'change'): Promise<void> => {
      const field = root.querySelector<HTMLInputElement>(selector)!;
      field.value = value;
      field.dispatchEvent(new Event(kind));
      await settle();
    };
    await settle();
    const profiles = computed(() => config().profiles);
    const made = () => Object.entries(profiles().all).find(([id]) => id !== FIRST_PROFILE);
    return { root, press, set, config, profiles, made, text: () => root.textContent!.replace(/\s+/g, ' ') };
  }

  it('the first one is there with what was set before, and cannot be deleted', async () => {
    const { root, press, text } = await draw();
    expect(text()).toContain('Pia Default');
    expect(text()).toContain('sonnet · Medium');
    await press('[data-profile="pia"]');
    const gone = root.querySelector<HTMLButtonElement>('[data-action="delete"]')!;
    expect([gone.disabled, gone.title]).toEqual([true, 'The default profile cannot be deleted. Make another one the default first.']);
    expect(root.querySelector<HTMLInputElement>('[data-use="demo"]')!.checked).toBe(true);
  });

  it('a new one may do little, and keeps every change', async () => {
    const { root, press, set, made } = await draw();
    await press('[data-action="new-profile"]');
    expect([root.querySelector<HTMLInputElement>('#profile-web')!.checked, root.querySelector<HTMLInputElement>('[data-use="demo"]')!.checked]).toEqual([false, false]);
    await set('#profile-name', '  Proofreader ');
    await set('#profile-name', '   ');
    await set('#profile-model', 'haiku');
    await press('[data-effort="low"]');
    await set('#profile-instructions', 'Correct the spelling.', 'input');
    await set('#profile-notes', 'auto');
    await press('[data-use="demo"]');
    expect(made()![1]).toEqual({ name: 'Proofreader', model: { provider: 'anthropic', baseUrl: DEFAULT_APP_CONFIG.llm.baseUrl, model: 'haiku' }, effort: 'low', instructions: 'Correct the spelling.', rights: { notes: 'auto', web: false, uses: { demo: true }, othersToo: false } });
    await set('#profile-model', 'plugin:crew/opus');
    expect(made()![1].model).toEqual({ source: 'crew', model: 'opus', name: 'Opus 5.5' });
  });

  it('the default passes on; a deleted one leaves the list', async () => {
    const { press, profiles, made, text } = await draw();
    await press('[data-action="new-profile"]');
    await press('[data-action="make-default"]');
    expect(profiles().default).toBe(made()![0]);
    await press('[data-action="back"]');
    await press('[data-profile="pia"]');
    await press('[data-action="delete"]');
    expect(Object.keys(profiles().all)).toEqual([profiles().default]);
    expect(text()).not.toContain('Pia');
  });

  it('a model that takes no effort greys the levels and says why; one of another provider says that too', async () => {
    const { root, press, set, config, text } = await draw('This model has no levels.');
    await press('[data-action="new-profile"]');
    expect(root.querySelector<HTMLButtonElement>('[data-effort="low"]')!.disabled).toBe(true);
    expect(text()).toContain('This model has no levels.');
    await set('#profile-model', 'haiku');
    config.update((now) => ({ ...now, llm: { ...now.llm, provider: 'lmstudio' } }));
    TestBed.tick();
    expect(text()).toContain('another provider is connected');
  });
});
