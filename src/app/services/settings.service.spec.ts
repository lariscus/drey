import { withConfigChange, type ConfigChange } from '../../../shared/config/config-change';
import { TestBed } from '@angular/core/testing';
import { AppConfig, normalizeAppConfig } from '../../../shared/app-config';
import { DreyApi } from '../../../shared/ipc-api';
import { SettingsService } from './settings.service';

const STACK_SEPARATOR = '\n---\n';

/**
 * A stand-in for the main process: `changeConfig` runs the real
 * `withConfigChange` and `normalizeAppConfig`, exactly like `AppConfigStore` does, so the tests
 * exercise the true round-trip shape.
 */
function fakeApi(): {
  api: Partial<DreyApi>;
  stored: () => AppConfig;
  setCalls: () => number;
  setCallStacks: () => string;
  seed: (partial: Partial<AppConfig>) => void;
} {
  let disk = normalizeAppConfig({});
  let calls = 0;
  const stacks: string[] = [];
  return {
    api: {
      getConfig: () => Promise.resolve(structuredClone(disk)),
      changeConfig: (change: ConfigChange) => {
        calls++;
        stacks.push(new Error('changeConfig').stack ?? '');
        disk = normalizeAppConfig(withConfigChange(disk, change));
        return Promise.resolve(structuredClone(disk));
      },
    },
    stored: () => disk,
    setCalls: () => calls,
    setCallStacks: () => stacks.join(STACK_SEPARATOR),
    seed: (partial) => {
      disk = normalizeAppConfig(partial);
    },
  };
}

describe('SettingsService (self-saving draft)', () => {
  let service: SettingsService;
  let harness: ReturnType<typeof fakeApi>;

  beforeEach(async () => {
    vi.useFakeTimers();
    harness = fakeApi();
    window.dreyApi = harness.api as DreyApi;
    service = TestBed.inject(SettingsService);
    await service.load();
    service.openScreen();
  });

  afterEach(async () => {
    // Whatever this test left pending ends here: `flush` cancels the timer
    // and waits for a save under way. `SettingsService` reads
    // `window.dreyApi` at call time, so a save outliving its test would
    // write into the next test's fake disk.
    service.editingText.set(false);
    await service.flush();
    vi.useRealTimers();
    delete (window as { dreyApi?: unknown }).dreyApi;
  });

  it('starts with a draft equal to the persisted config and not dirty', () => {
    expect(service.draft()).toEqual(service.config());
    expect(service.isDirty()).toBe(false);
  });

  it('keeps an edit in the draft and off disk until it is saved', () => {
    service.setLlmApiKey('sk-unsloth-abc');

    expect(service.draft()?.llm.apiKeys).toEqual({ 'lmstudio http://localhost:1234/v1': 'sk-unsloth-abc' });
    expect(service.config()?.llm.apiKeys).toEqual({});
    expect(service.isDirty()).toBe(true);
    expect(harness.setCalls()).toBe(0); // no IPC per keystroke
  });

  it('does not round-trip through IPC while typing (the key survives every keystroke)', () => {
    for (const partial of ['s', 'sk', 'sk-', 'sk-u', 'sk-unsloth-KEY']) {
      service.setLlmApiKey(partial);
      expect(service.draft()?.llm.apiKeys).toEqual({ 'lmstudio http://localhost:1234/v1': partial });
    }
    expect(harness.setCalls()).toBe(0);
  });

  it('req-1007 (review A3): May read private folders goes off when the provider, the base URL or the key changes — and only then', () => {
    const trust = (): void => service.patchLlm({ mayReadPrivate: true });
    trust();
    expect(service.draft()?.llm.mayReadPrivate).toBe(true);
    service.patchLlm({ model: 'other-model', maxOutputTokens: 4096 });
    expect(service.draft()?.llm.mayReadPrivate).toBe(true);
    service.patchLlm({ baseUrl: service.draft()!.llm.baseUrl });
    expect(service.draft()?.llm.mayReadPrivate).toBe(true);
    service.patchLlm({ provider: 'anthropic' });
    expect(service.draft()?.llm.mayReadPrivate).toBe(false);
    trust();
    service.patchLlm({ baseUrl: 'https://models.example.com/v1' });
    expect(service.draft()?.llm.mayReadPrivate).toBe(false);
    trust();
    service.setLlmApiKey('sk-new');
    expect(service.draft()?.llm.mayReadPrivate).toBe(false);
    service.patchLlm({ apiKeys: { anthropic: 'sk-other' }, mayReadPrivate: true });
    expect(service.draft()?.llm.mayReadPrivate).toBe(true);
  });

  it('persists the whole draft on save and clears the dirty flag', async () => {
    service.patchLlm({
      enabled: true,
      baseUrl: 'http://127.0.0.1:8888/v1',
      apiKeys: { 'lmstudio http://127.0.0.1:8888/v1': 'sk-unsloth-KEY' },
      model: 'Bonsai-27B-GGUF',
    });

    expect(await service.save()).toBe(true);

    expect(harness.stored().llm).toEqual({
      enabled: true,
      provider: 'lmstudio',
      baseUrl: 'http://127.0.0.1:8888/v1',
      apiKeys: { 'lmstudio http://127.0.0.1:8888/v1': 'sk-unsloth-KEY' },
      model: 'Bonsai-27B-GGUF',
      maxOutputTokens: null,
      contextWindows: {},
      mayReadPrivate: false,
      pluginModel: null,
      privateSources: [],
    });
    expect(service.config()?.llm.apiKeys).toEqual({ 'lmstudio http://127.0.0.1:8888/v1': 'sk-unsloth-KEY' });
    expect(service.isDirty()).toBe(false);
  });

  it('trims a pasted key on save (values are stored verbatim while typing)', async () => {
    service.setLlmApiKey('  sk-unsloth-KEY  ');
    expect(service.draft()?.llm.apiKeys).toEqual({ 'lmstudio http://localhost:1234/v1': '  sk-unsloth-KEY  ' });

    await service.save();
    expect(service.config()?.llm.apiKeys).toEqual({ 'lmstudio http://localhost:1234/v1': 'sk-unsloth-KEY' });
  });

  describe('automatic save', () => {
    it('saves by itself a moment after the last edit', async () => {
      service.patchVault({ watch: true });
      service.patchDaily({ openOnStartup: false });
      expect(harness.setCalls()).toBe(0);

      await vi.advanceTimersByTimeAsync(500);

      expect(harness.setCalls(), harness.setCallStacks()).toBe(1); // one write for both edits
      expect(harness.stored().vault.watch).toBe(true);
      expect(harness.stored().daily.openOnStartup).toBe(false);
      expect(service.isDirty()).toBe(false);
    });

    it('waits while a text field is being typed in, and saves on flush', async () => {
      service.editingText.set(true);
      service.patchLlm({ baseUrl: 'http://127.0.0.1:88' });
      await vi.advanceTimersByTimeAsync(5000);
      // A half-typed URL never reaches disk (the message names every writer, if any).
      expect(harness.setCalls(), harness.setCallStacks()).toBe(0);

      service.patchLlm({ baseUrl: 'http://127.0.0.1:8888/v1' });
      service.editingText.set(false);
      expect(await service.flush()).toBe(true);

      expect(harness.setCalls()).toBe(1);
      expect(harness.stored().llm.baseUrl).toBe('http://127.0.0.1:8888/v1');
    });

    it('flush with nothing pending writes nothing', async () => {
      expect(await service.flush()).toBe(true);
      expect(harness.setCalls()).toBe(0);
    });

    it('writes only what it changed, over what is stored now', async () => {
      // Main wrote `templates` in the meantime -- the draft still holds the old value.
      harness.seed({ ...harness.stored(), templates: { ...harness.stored().templates, dir: 'snippets' } });

      service.patchVault({ watch: true });
      expect(await service.flush()).toBe(true);

      expect(harness.stored().vault.watch).toBe(true);
      expect(harness.stored().templates.dir).toBe('snippets'); // not undone
      expect(service.config()?.templates.dir).toBe('snippets');
    });

    it('keeps an edit made while a save was on its way, and saves it next', async () => {
      service.patchVault({ watch: true });
      const first = service.flush();
      service.patchDaily({ dir: 'Journal' }); // lands mid-save
      expect(await first).toBe(true);

      expect(service.draft()?.daily.dir).toBe('Journal');
      expect(service.isDirty()).toBe(true);

      expect(await service.flush()).toBe(true);
      expect(harness.stored().daily.dir).toBe('Journal');
      expect(harness.stored().vault.watch).toBe(true);
    });
  });

  it('runtime state reads the persisted config, never the draft', async () => {
    service.patchLlm({ enabled: true });
    expect(service.llmEnabled()).toBe(false); // unsaved -- Ask must stay off

    await service.save();
    expect(service.llmEnabled()).toBe(true);
  });

  it('patchDaily / patchTemplates write the draft only, and getters read the persisted config', async () => {
    expect(service.loaded()).toBe(true);
    expect(service.dailyOpenOnStartup()).toBe(true);
    expect(service.dailyDir()).toBe('daily');
    expect(service.templatesDir()).toBe('templates');

    service.patchDaily({ openOnStartup: false });
    service.patchDaily({ dir: 'Journal' });
    service.patchTemplates({ dir: 'snippets' });
    // Draft moved; persisted getters unchanged until save.
    expect(service.draft()?.daily.openOnStartup).toBe(false);
    expect(service.dailyOpenOnStartup()).toBe(true);
    expect(service.dailyDir()).toBe('daily');
    expect(service.templatesDir()).toBe('templates');

    await service.save();
    expect(service.dailyOpenOnStartup()).toBe(false);
    expect(service.dailyDir()).toBe('Journal');
    expect(service.templatesDir()).toBe('snippets');
  });

  it('closeScreen drops what the draft still holds (the screen flushes first)', () => {
    service.setLlmApiKey('sk-nope');
    service.closeScreen();

    expect(service.screenOpen()).toBe(false);
    expect(service.isDirty()).toBe(false);
    expect(service.config()?.llm.apiKeys).toEqual({});
  });

  it('reopening the screen reseeds the draft from disk', async () => {
    service.setLlmApiKey('sk-a');
    await service.save();
    service.setLlmApiKey('sk-b');
    service.openScreen();

    expect(service.draft()?.llm.apiKeys).toEqual({ 'lmstudio http://localhost:1234/v1': 'sk-a' });
    expect(service.isDirty()).toBe(false);
  });

  it('openScreen carries a category preset (Help -> About) and clears it on close', () => {
    service.openScreen('about');
    expect(service.screenOpen()).toBe(true);
    expect(service.openCategory()).toBe('about');

    service.closeScreen();
    expect(service.openCategory()).toBeNull();

    service.openScreen();
    expect(service.openCategory()).toBeNull();
  });

  it('surfaces a save failure and keeps the draft intact', async () => {
    window.dreyApi = {
      ...harness.api,
      changeConfig: () => Promise.reject(new Error('disk full')),
    } as DreyApi;

    service.setLlmApiKey('sk-keep-me');
    expect(await service.save()).toBe(false);

    expect(service.saveError()).toBe('disk full');
    expect(service.draft()?.llm.apiKeys).toEqual({ 'lmstudio http://localhost:1234/v1': 'sk-keep-me' }); // not thrown away
    expect(service.isDirty()).toBe(true);
  });

  describe('window zoom (Ctrl +/-/0, req-475)', () => {
    it('persists the zoom immediately and updates config + draft together', async () => {
      await service.setAppearanceZoom(1.25);

      expect(service.appearanceZoom()).toBe(1.25);
      expect(harness.stored().appearance.zoom).toBe(1.25);
      expect(service.draft()?.appearance.zoom).toBe(1.25);
      expect(service.isDirty()).toBe(false);
    });

    it('snaps a request onto the zoom steps rather than rejecting it', async () => {
      await service.setAppearanceZoom(99);
      expect(service.appearanceZoom()).toBe(3);
    });

    it('does not write when the value is unchanged', async () => {
      const before = harness.setCalls();
      await service.setAppearanceZoom(1); // already the default
      expect(harness.setCalls()).toBe(before);
    });

    it('leaves unrelated unsaved draft edits alone', async () => {
      service.setLlmApiKey('sk-draft-only');

      await service.setAppearanceZoom(1.5);

      expect(service.draft()?.llm.apiKeys).toEqual({ 'lmstudio http://localhost:1234/v1': 'sk-draft-only' });
      expect(harness.stored().llm.apiKeys).toEqual({});
      expect(service.isDirty()).toBe(true);
    });
  });

  describe('editor font family (Settings -> Appearance)', () => {
    it('shows the choice at once, before it is saved', () => {
      service.setEditorFontFamily('serif');

      expect(service.editorFontFamily()).toBe('serif'); // live preview (screen open)
      expect(service.draft()?.editor.fontFamily).toBe('serif');
      expect(service.config()?.editor.fontFamily).toBe('sans'); // untouched on disk
      expect(service.isDirty()).toBe(true);
      expect(harness.setCalls()).toBe(0);
    });

    it('reaches disk on save', async () => {
      service.setEditorFontFamily('mono');
      expect(await service.save()).toBe(true);

      expect(harness.stored().editor.fontFamily).toBe('mono');
      expect(service.editorFontFamily()).toBe('mono');
      expect(service.isDirty()).toBe(false);
    });

    it('pins an unknown id to the sans default', () => {
      service.setEditorFontFamily('comic-sans');
      expect(service.draft()?.editor.fontFamily).toBe('sans');
      expect(service.isDirty()).toBe(false); // 'sans' equals the persisted value
    });
  });

  describe('appearance (Settings -> Appearance)', () => {
    it('normalises the accent in the draft (sentinel, preset id or #hex; junk -> default)', () => {
      service.setAppearanceAccent('#12ab34');
      expect(service.appearanceAccent()).toBe('#12ab34');
      expect(service.config()?.appearance.accent).toBe('theme');

      service.setAppearanceAccent('bogus');
      expect(service.draft()?.appearance.accent).toBe('theme');
    });

    it('shows the theme at once, before it is saved', () => {
      service.setAppearanceTheme('light');
      expect(service.appearanceTheme()).toBe('light');
      expect(service.draft()?.appearance.theme).toBe('light');
      expect(service.config()?.appearance.theme).toBe('system');
      expect(service.isDirty()).toBe(true);
    });

    it('starts the code colours on Vivid, shows a change at once and refuses an unknown value (req-976)', () => {
      expect(service.appearanceCodeColours()).toBe('vivid');
      service.setAppearanceCodeColours('muted');
      expect(service.appearanceCodeColours()).toBe('muted');
      expect(service.config()?.appearance.codeColours).toBe('vivid');
      service.setAppearanceCodeColours('neon');
      expect(service.draft()?.appearance.codeColours).toBe('vivid');
    });

    it('persists on save', async () => {
      service.setAppearanceTheme('light');
      expect(await service.save()).toBe(true);

      expect(harness.stored().appearance.theme).toBe('light');
      expect(service.appearanceTheme()).toBe('light');
      expect(service.isDirty()).toBe(false);
    });

    it('leaves unrelated unsaved draft edits alone', () => {
      service.setLlmApiKey('sk-draft-only');
      service.setAppearanceTheme('dracula');

      expect(service.draft()?.llm.apiKeys).toEqual({ 'lmstudio http://localhost:1234/v1': 'sk-draft-only' });
      expect(harness.stored().llm.apiKeys).toEqual({});
      expect(service.isDirty()).toBe(true);
    });

    it('shows the saved config, not the draft, once the screen is closed', () => {
      service.setAppearanceAccent('#0055ff');
      service.closeScreen(); // closed without a flush

      expect(service.appearanceAccent()).toBe('theme');
    });
  });
});
