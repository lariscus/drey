import { withConfigChange, type ConfigChange } from '../../../../shared/config/config-change';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { normalizeAppConfig, type AppConfig, type LlmEndpoint } from '../../../../shared/app-config';
import type { DreyApi, LlmConnectionTest, LlmDebugEntry } from '../../../../shared/ipc-api';
import { SettingsService } from '../../services/settings.service';
import { SettingsLlm } from './settings-llm';

/** Invented keys; nothing here reaches a network: `window.dreyApi` is a fake. */
const KEY_A = 'invented-key-for-anthropic';
const KEY_R = 'invented-key-for-openrouter';

interface Probe {
  readonly endpoint: LlmEndpoint | undefined;
  readonly answer: (models: string[]) => void;
}

describe('Settings, model connection: one key per provider and address', () => {
  let fixture: ComponentFixture<SettingsLlm>;
  let settings: SettingsService;
  let disk: AppConfig;
  let lists: Probe[];
  let tests: (LlmEndpoint | undefined)[];
  const root = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const field = <T extends HTMLElement>(id: string): T => root().querySelector<T>(`#${id}`)!;

  beforeEach(async () => {
    vi.useFakeTimers();
    disk = normalizeAppConfig({ llm: { enabled: true, provider: 'lmstudio' } });
    lists = [];
    tests = [];
    window.dreyApi = {
      getConfig: () => Promise.resolve(structuredClone(disk)),
      changeConfig: (change: ConfigChange) => {
        disk = normalizeAppConfig(withConfigChange(disk, change));
        return Promise.resolve(structuredClone(disk));
      },
      listLlmModels: (endpoint?: LlmEndpoint) => new Promise<string[]>((answer) => lists.push({ endpoint, answer })),
      testLlmConnection: (endpoint?: LlmEndpoint): Promise<LlmConnectionTest> => {
        tests.push(endpoint);
        return Promise.resolve({ ok: true, message: 'ok', models: [] });
      },
      getLlmDebugLog: () => Promise.resolve([]),
      onLlmDebugEntry: () => () => undefined,
    } as unknown as DreyApi;
    settings = TestBed.inject(SettingsService);
    await settings.load();
    settings.openScreen();
    fixture = TestBed.createComponent(SettingsLlm);
    fixture.detectChanges();
  });

  afterEach(async () => {
    fixture.destroy();
    await settings.flush();
    vi.useRealTimers();
    delete (window as { dreyApi?: unknown }).dreyApi;
  });

  function choose(provider: string): void {
    const select = field<HTMLSelectElement>('llm-provider');
    select.value = provider;
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  }

  function typeKey(key: string): void {
    const input = field<HTMLInputElement>('llm-api-key');
    input.value = key;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  function typeAddress(address: string): void {
    const input = field<HTMLInputElement>('llm-base-url');
    input.value = address;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  const shownKey = (): string => field<HTMLInputElement>('llm-api-key').value;
  const lastList = (): LlmEndpoint | undefined => lists.at(-1)?.endpoint;

  const offered = (): HTMLOptionElement[] => Array.from(field<HTMLSelectElement>('llm-provider').options);

  it('does not offer a provider this build cannot run', () => {
    expect(offered().map((option) => option.value)).not.toContain('copilot-cli');
  });

  it('keeps a configured one listed, greyed, with the reason', async () => {
    settings.patchLlm({ provider: 'copilot-cli' });
    await settings.flush();
    fixture.detectChanges();
    expect(offered().find((option) => option.value === 'copilot-cli')?.disabled).toBe(true);
    expect(field<HTMLSelectElement>('llm-provider').value).toBe('copilot-cli');
    expect(root().textContent).toContain('Not available in this build yet.');
    expect(field<HTMLInputElement>('llm-model-cli').disabled).toBe(true);
    choose('lmstudio');
    expect(offered().map((option) => option.value)).not.toContain('copilot-cli');
  });

  it('the model list of a new provider is not asked for with the key of the old one', () => {
    choose('anthropic');
    typeKey(KEY_A);
    choose('openrouter');
    expect(lastList()).toMatchObject({ baseUrl: 'https://openrouter.ai/api/v1', apiKey: null });
    expect(shownKey()).toBe('');
  });

  it('each provider keeps its key, across saves too', async () => {
    choose('anthropic');
    typeKey(KEY_A);
    choose('openrouter');
    typeKey(KEY_R);
    await settings.flush();
    choose('anthropic');
    expect(shownKey()).toBe(KEY_A);
    expect(lastList()).toMatchObject({ baseUrl: 'https://api.anthropic.com', apiKey: KEY_A });
    choose('openrouter');
    expect(shownKey()).toBe(KEY_R);
    await settings.testConnection();
    expect(tests).toEqual([expect.objectContaining({ baseUrl: 'https://openrouter.ai/api/v1', apiKey: KEY_R })]);
  });

  it('clearing the field removes the key of that provider only', async () => {
    choose('anthropic');
    typeKey(KEY_A);
    choose('openrouter');
    typeKey(KEY_R);
    typeKey('');
    await settings.flush();
    expect(disk.llm.apiKeys).toEqual({ 'anthropic https://api.anthropic.com': KEY_A });
    expect(root().textContent).toContain('Required');
  });

  it('a late model list or test of the old provider does not show under the new one', async () => {
    choose('anthropic');
    typeKey(KEY_A);
    void settings.refreshModels();
    const late = lists.at(-1)!;
    choose('openrouter');
    late.answer(['model-of-anthropic']);
    await vi.advanceTimersByTimeAsync(0);
    expect(settings.models()).toEqual([]);
    expect(settings.modelsLoading()).toBe(true); // the list of the new provider is still on its way
    lists.at(-1)!.answer(['model-of-openrouter']);
    await vi.advanceTimersByTimeAsync(0);
    expect(settings.models()).toEqual(['model-of-openrouter']);
  });

  it('a save that runs into the switch keeps each key with its provider', async () => {
    choose('anthropic');
    typeKey(KEY_A);
    const saving = settings.flush();
    choose('openrouter');
    typeKey(KEY_R);
    await saving;
    await vi.advanceTimersByTimeAsync(500);
    expect(disk.llm).toMatchObject({ provider: 'openrouter', apiKeys: { 'anthropic https://api.anthropic.com': KEY_A, 'openrouter https://openrouter.ai/api/v1': KEY_R } });
  });

  it('the key of a typed server does not go to the proposed address before the owner asks', () => {
    choose('openai-compat');
    typeKey(KEY_A);
    choose('openrouter');
    const before = lists.length;
    choose('openai-compat');
    expect(shownKey()).toBe(KEY_A);
    expect(lists).toHaveLength(before);
  });

  it('a key stays with the address it was entered for, also in the model list and the test', async () => {
    const NO_KEY = 'This address has no API key yet.';
    choose('openai-compat');
    typeAddress('https://models.example.test/v1');
    typeKey(KEY_A);
    expect(root().textContent).not.toContain(NO_KEY);
    await settings.flush();
    typeAddress('https://other.example.test/v1');
    expect(shownKey()).toBe('');
    expect(root().textContent).toContain(NO_KEY);
    void settings.refreshModels();
    expect(lastList()).toMatchObject({ baseUrl: 'https://other.example.test/v1', apiKey: null });
    await settings.testConnection();
    expect(tests.at(-1)).toMatchObject({ baseUrl: 'https://other.example.test/v1', apiKey: null });
    await settings.flush();
    typeAddress('https://Models.Example.test:443/v1/');
    expect(shownKey()).toBe(KEY_A);
    expect(root().textContent).toContain('Saved: ');
    void settings.refreshModels();
    expect(lastList()).toMatchObject({ apiKey: KEY_A });
  });

  it('another address clears the model list and the test of the old one, also those still on their way; another spelling does not', async () => {
    choose('openai-compat');
    await settings.testConnection();
    lists.at(-1)!.answer(['model-of-old']);
    await vi.advanceTimersByTimeAsync(0);
    typeAddress('http://LOCALHOST:1234/v1/');
    expect(settings.models()).toEqual(['model-of-old']);
    expect(settings.connectionTest()).not.toBeNull();
    void settings.refreshModels();
    typeAddress('https://other.example.test/v1');
    lists.at(-1)!.answer(['model-of-old']);
    await vi.advanceTimersByTimeAsync(0);
    expect(settings.models()).toEqual([]);
    expect(settings.connectionTest()).toBeNull();
    expect(settings.modelsLoading()).toBe(false);
  });

  it('a stored key without a known address is offered, and used only after the click', async () => {
    const OFFER = 'A key from an earlier version is stored, without its address.';
    settings.patchLlm({ apiKeys: { 'openai-compat ?': KEY_A } });
    fixture.detectChanges();
    expect(root().textContent).not.toContain(OFFER);
    choose('openai-compat');
    typeAddress('https://models.example.test/v1');
    settings.patchLlm({ mayReadPrivate: true });
    fixture.detectChanges();
    expect(root().textContent).toContain(OFFER);
    expect(shownKey()).toBe('');
    void settings.refreshModels();
    expect(lastList()).toMatchObject({ apiKey: null });
    root().querySelector<HTMLButtonElement>('#llm-use-stored-key')!.click();
    fixture.detectChanges();
    expect(shownKey()).toBe(KEY_A);
    expect(settings.draft()?.llm.apiKeys).toEqual({ 'openai-compat https://models.example.test/v1': KEY_A });
    expect(settings.draft()?.llm.mayReadPrivate).toBe(false);
    expect(root().textContent).not.toContain(OFFER);
  });

  it('clearing the key of one address leaves the one of the other', () => {
    choose('openai-compat');
    typeKey(KEY_A);
    typeAddress('https://other.example.test/v1');
    typeKey(KEY_R);
    typeKey('');
    typeAddress('http://localhost:1234/v1');
    expect(shownKey()).toBe(KEY_A);
  });

  it('a copied request carries the key of the address it went to, or none', async () => {
    const copied: string[] = [];
    vi.stubGlobal('navigator', { clipboard: { writeText: (text: string) => Promise.resolve(void copied.push(text)) } });
    const entry = (url: string) => ({ id: 1, provider: 'openai-compat', method: 'GET', url, headers: { authorization: 'Bearer masked' }, body: null }) as unknown as LlmDebugEntry;
    choose('openai-compat');
    typeAddress('https://models.example.test/v1');
    typeKey(KEY_A);
    typeAddress('https://other.example.test/v1');
    const { copyCurl } = fixture.componentInstance as unknown as { copyCurl(entry: LlmDebugEntry): Promise<void> };
    await copyCurl.call(fixture.componentInstance, entry('https://models.example.test/v1/models'));
    await copyCurl.call(fixture.componentInstance, entry('https://other.example.test/v1/chat/completions'));
    vi.unstubAllGlobals();
    expect(copied[0]).toContain(KEY_A);
    expect(copied[1]).not.toContain(KEY_A);
  });

  it('switching the provider turns May read private folders off, and back does not turn it on', () => {
    choose('anthropic');
    typeKey(KEY_A);
    settings.patchLlm({ mayReadPrivate: true });
    choose('openrouter');
    expect(settings.draft()?.llm.mayReadPrivate).toBe(false);
    choose('anthropic');
    expect(settings.draft()?.llm.mayReadPrivate).toBe(false);
  });

  it('each source of a plugin has its own switch for private folders, and the model in use is named', async () => {
    disk = normalizeAppConfig({ llm: { enabled: true, provider: 'lmstudio', model: 'qwen', pluginModel: { source: 'crew', model: 's', name: 'Sonnet 5.5 · Claude Code' } } });
    window.dreyApi = { ...window.dreyApi, listModelSources: () => Promise.resolve([{ id: 'crew', name: 'Claude Code', leavesComputer: true }]) } as DreyApi;
    await settings.load();
    settings.openScreen();
    fixture.destroy();
    fixture = TestBed.createComponent(SettingsLlm);
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();
    expect(root().querySelector('[data-setting-key="llm.provider"]')?.textContent).toContain('Sonnet 5.5 · Claude Code');
    const row = root().querySelector('[data-setting-key="llm.plugin-private.crew"]')!;
    expect(row.textContent).toContain('leaves this computer');
    row.querySelector<HTMLInputElement>('input')!.click();
    await settings.flush();
    expect(disk.llm).toMatchObject({ privateSources: ['crew'], pluginModel: { model: 's' } });
    settings.patchLlm({ model: 'gemma' });
    await settings.flush();
    expect(disk.llm.pluginModel).toBeNull();
  });
});
