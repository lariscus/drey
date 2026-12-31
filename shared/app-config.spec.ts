import {
  DEFAULT_APP_CONFIG,
  DEFAULT_TEMPLATES_CONFIG,
  WINDOW_ZOOM_STEPS,
  externalToolSources,
  hasExternalTools,
  normalizeAppConfig,
  normalizeWindowZoom,
  stepWindowZoom,
  webSearchReady,
} from './app-config';

describe('normalizeAppConfig', () => {
  it('fills a completely empty input from defaults', () => {
    const config = normalizeAppConfig({});
    expect(config.version).toBe(1);
    expect(config.llm.enabled).toBe(false);
    expect(config.llm.baseUrl).toBe(DEFAULT_APP_CONFIG.llm.baseUrl);
    expect(config.llm.model).toBeNull();
    // The actions slice left the app config (ADR-0010) — a
    // stale key in a stored file is dead data normalize never serves.
    expect(config).not.toHaveProperty('actions');
  });

  it('round-trips the defaults unchanged', () => {
    expect(normalizeAppConfig(DEFAULT_APP_CONFIG)).toEqual(DEFAULT_APP_CONFIG);
  });

  it('normalises the updates slice (ADR-0074): check on by default, skip kept', () => {
    expect(normalizeAppConfig({}).updates).toEqual({
      channel: 'stable',
      checkOnStartup: true,
      ownFolder: '',
      skippedVersion: null,
    });
    expect(
      normalizeAppConfig({ updates: { channel: 'development', checkOnStartup: false, skippedVersion: '0.7.0' } }).updates,
    ).toEqual({ channel: 'development', checkOnStartup: false, ownFolder: '', skippedVersion: '0.7.0' });
    // Malformed values fall back, not crash: a hand-edited file with a
    // blank skip and a non-boolean switch.
    expect(normalizeAppConfig({ updates: { channel: 'nightly', checkOnStartup: 'yes', skippedVersion: '  ' } }).updates)
      .toEqual({ channel: 'stable', checkOnStartup: true, ownFolder: '', skippedVersion: null });
  });

  it('keeps assignable chord overrides canonical, drops invalid ones', () => {
    const config = normalizeAppConfig({
      keybindings: {
        overrides: {
          'note.new': 'shift+ctrl+k',
          'note.save': null,
          'dock.toggleLeft': 'K',
          'palette.files': 'Mod+Z',
          'help.manual': 42,
        },
        capture: 'Mod+Alt+Q',
      },
    });
    expect(config.keybindings).toEqual({
      overrides: { 'note.new': 'Mod+Shift+K', 'note.save': null },
      capture: 'Mod+Alt+Q',
    });
  });

  it('defaults the capture hotkey, keeps "none", replaces an invalid one', () => {
    expect(normalizeAppConfig({}).keybindings).toEqual({ overrides: {}, capture: 'Mod+Alt+N' });
    expect(normalizeAppConfig({ keybindings: { capture: null } }).keybindings.capture).toBeNull();
    expect(normalizeAppConfig({ keybindings: { capture: 'Q' } }).keybindings.capture).toBe(
      'Mod+Alt+N',
    );
  });

  it('defaults the MCP block to off and coerces a bad port', () => {
    expect(normalizeAppConfig({}).mcp).toEqual({
      enabled: false,
      httpEnabled: false,
      httpPort: 4319,
      askKey: false,
      keys: [],
      yolo: false,
    });
    expect(normalizeAppConfig({ mcp: { httpPort: 80 } }).mcp.httpPort).toBe(1024);
    expect(normalizeAppConfig({ mcp: { httpPort: 999999 } }).mcp.httpPort).toBe(65535);
    expect(normalizeAppConfig({ mcp: { enabled: 'yes', yolo: 1 } }).mcp.enabled).toBe(false);
  });

  it('coerces malformed llm fields and a blank base URL', () => {
    const config = normalizeAppConfig({
      llm: { enabled: 'yes', baseUrl: '   ', model: 42, apiKeys: { lmstudio: 7 } },
    });
    expect(config.llm.enabled).toBe(false);
    expect(config.llm.baseUrl).toBe(DEFAULT_APP_CONFIG.llm.baseUrl);
    expect(config.llm.model).toBeNull();
    expect(config.llm.apiKeys).toEqual({});
    expect(normalizeAppConfig({ llm: { apiKeys: ['k'] } }).llm.apiKeys).toEqual({});
    // A pre-provider config file has no `provider` key at all.
    expect(config.llm.provider).toBe('lmstudio');
  });

  it('falls back to the default provider for an unknown id, keeps a known one', () => {
    expect(normalizeAppConfig({ llm: { provider: 'zai-glm' } }).llm.provider).toBe('zai-glm');
    expect(normalizeAppConfig({ llm: { provider: 'skynet' } }).llm.provider).toBe('lmstudio');
    expect(normalizeAppConfig({}).llm.provider).toBe('lmstudio');
  });

  it('starts without API keys and keeps the set ones, trimmed, also of a provider it does not know', () => {
    expect(normalizeAppConfig({}).llm.apiKeys).toEqual({});
    expect(normalizeAppConfig({ llm: { apiKeys: { lmstudio: '  sk-unsloth-abc123  ', skynet: 'k' } } }).llm.apiKeys).toEqual({
      lmstudio: 'sk-unsloth-abc123',
      skynet: 'k',
    });
  });

  it('treats a blank API key or model as unset', () => {
    const config = normalizeAppConfig({ llm: { apiKeys: { lmstudio: '   ' }, model: '  ' } });
    expect(config.llm.apiKeys).toEqual({});
    expect(config.llm.model).toBeNull();
  });

  it('keeps a custom base URL and model together with a key (Unsloth-style setup)', () => {
    const config = normalizeAppConfig({
      llm: {
        enabled: true,
        baseUrl: 'http://127.0.0.1:8888/v1',
        apiKeys: { lmstudio: 'sk-unsloth-KEY' },
        model: 'Bonsai-27B-GGUF',
      },
    });
    expect(config.llm).toEqual({
      enabled: true,
      provider: 'lmstudio',
      pluginModel: null,
      privateSources: [],
      baseUrl: 'http://127.0.0.1:8888/v1',
      apiKeys: { lmstudio: 'sk-unsloth-KEY' },
      model: 'Bonsai-27B-GGUF',
      maxOutputTokens: null,
      contextWindows: {},
      mayReadPrivate: true,
    });
  });

  it('req-1007: migrates the flag May read private folders once from a config stored before it — on for a local preset on loopback, off for every other', () => {
    const flag = (llm: Record<string, unknown>): boolean => normalizeAppConfig({ llm }).llm.mayReadPrivate;
    expect(flag({ provider: 'lmstudio', baseUrl: 'http://localhost:1234/v1', model: 'qwen3' })).toBe(true);
    expect(flag({ provider: 'openai-compat', baseUrl: 'http://127.0.0.1:11434/v1', model: 'gpt-oss:120b-cloud' })).toBe(true);
    expect(flag({ provider: 'openai-compat', baseUrl: 'http://gpu-box.lan:8080/v1' })).toBe(false);
    expect(flag({ provider: 'anthropic', baseUrl: 'https://api.anthropic.com' })).toBe(false);
    expect(flag({ provider: 'zai-glm', baseUrl: 'http://localhost:1234' })).toBe(false);
    expect(flag({ provider: 'claude-code' })).toBe(false);
    expect(normalizeAppConfig({}).llm.mayReadPrivate).toBe(false);
  });

  it('req-1007 (review A4): a stored block without provider or base URL runs on the default LM Studio at loopback and gets the flag; no stored block is a new connection, off', () => {
    const flag = (llm: unknown): boolean => normalizeAppConfig({ llm }).llm.mayReadPrivate;
    expect(flag({ enabled: true, model: 'qwen3' })).toBe(true);
    expect(flag({ apiKeys: { lmstudio: 'k' } })).toBe(true);
    expect(flag({ baseUrl: 'https://models.example.com/v1' })).toBe(false);
    expect(flag({ provider: 'anthropic' })).toBe(false);
    expect(flag(undefined)).toBe(false);
    expect(flag({})).toBe(false);
  });

  it('req-1007: keeps the owner’s flag as stored, whatever the connection — and anything but true is off', () => {
    const flag = (llm: Record<string, unknown>): boolean => normalizeAppConfig({ llm }).llm.mayReadPrivate;
    expect(flag({ provider: 'anthropic', baseUrl: 'https://api.anthropic.com', mayReadPrivate: true })).toBe(true);
    expect(flag({ provider: 'lmstudio', baseUrl: 'http://localhost:1234/v1', mayReadPrivate: false })).toBe(false);
    expect(flag({ provider: 'lmstudio', baseUrl: 'http://localhost:1234/v1', mayReadPrivate: 'yes' })).toBe(false);
  });

  it('keeps each model’s context window that is a whole number in range, and drops the rest (req-540)', () => {
    expect(normalizeAppConfig({}).llm.contextWindows).toEqual({});
    expect(normalizeAppConfig({ llm: { contextWindows: { 'qwen3-14b': 40_960, bad: 12, half: 8192.5, '': 8192, text: '8192' } } }).llm.contextWindows).toEqual({ 'qwen3-14b': 40_960 });
    expect(normalizeAppConfig({ llm: { contextWindows: [8192] } }).llm.contextWindows).toEqual({});
  });

  it('keeps a whole-number output cap in range and drops everything else to null (req-347)', () => {
    expect(normalizeAppConfig({}).llm.maxOutputTokens).toBeNull();
    expect(normalizeAppConfig({ llm: { maxOutputTokens: 32768 } }).llm.maxOutputTokens).toBe(32768);
    for (const odd of [0, 255, 12.5, -4096, '16384', NaN, 2_000_000, null]) {
      expect(normalizeAppConfig({ llm: { maxOutputTokens: odd } }).llm.maxOutputTokens, String(odd)).toBeNull();
    }
  });

  it('drops the removed entry-format and snippet keys on load (req-527)', () => {
    const stored = normalizeAppConfig({
      entry: { activeId: 'builtin:entry-ruled', templates: [] },
      templates: { dir: 'templates', snippets: [{ trigger: 'tbl', label: 'Table', template: 'x' }] },
    });
    expect('entry' in stored).toBe(false);
    expect(stored.templates).toEqual({ dir: 'templates', promptsDir: 'templates/prompts' });
  });

  it('defaults the daily block to open-on-startup and coerces a junk value', () => {
    expect(normalizeAppConfig({}).daily).toEqual({ openOnStartup: true, dir: 'daily' });
    expect(normalizeAppConfig({ daily: { openOnStartup: 'yes' } }).daily.openOnStartup).toBe(true);
    expect(normalizeAppConfig({ daily: { openOnStartup: false } }).daily.openOnStartup).toBe(false);
  });

  it('normalises the daily folder: default, slash-trim, back-slash fold, .. rejection', () => {
    expect(normalizeAppConfig({}).daily.dir).toBe('daily');
    expect(normalizeAppConfig({ daily: { dir: '  /Journal/  ' } }).daily.dir).toBe('Journal');
    expect(normalizeAppConfig({ daily: { dir: 'meta\\journal' } }).daily.dir).toBe('meta/journal');
    expect(normalizeAppConfig({ daily: { dir: '../escape' } }).daily.dir).toBe('daily');
    expect(normalizeAppConfig({ daily: { dir: 'a/./b' } }).daily.dir).toBe('daily');
    expect(normalizeAppConfig({ daily: { dir: '' } }).daily.dir).toBe('daily');
    expect(normalizeAppConfig({ daily: { dir: 42 } }).daily.dir).toBe('daily');
    // The two daily fields normalise independently.
    expect(normalizeAppConfig({ daily: { dir: 'Journal' } }).daily).toEqual({
      openOnStartup: true,
      dir: 'Journal',
    });
  });

  it('defaults the vault block to not watching and coerces a junk value', () => {
    expect(normalizeAppConfig({}).vault).toEqual({
      watch: false,
      updateLinksOnRename: 'ask',
      linkFallbackVaults: [],
      history: { enabled: true, keepDays: 30, maxPerFile: 50 },
    });
    expect(
      normalizeAppConfig({ vault: { linkFallbackVaults: ['a', 'a', '', 7, 'b'] } }).vault.linkFallbackVaults,
    ).toEqual(['a', 'b']);
    expect(normalizeAppConfig({ vault: { linkFallbackVaults: 'a' } }).vault.linkFallbackVaults).toEqual([]);
    expect(
      normalizeAppConfig({ vault: { history: { enabled: false, keepDays: 9999, maxPerFile: 'x' } } }).vault.history,
    ).toEqual({ enabled: false, keepDays: 365, maxPerFile: 50 });
    expect(normalizeAppConfig({ vault: { updateLinksOnRename: 'x' } }).vault.updateLinksOnRename).toBe('ask');
    expect(normalizeAppConfig({ vault: { updateLinksOnRename: 'never' } }).vault.updateLinksOnRename).toBe('never');
    expect(normalizeAppConfig({ vault: { watch: 'yes' } }).vault.watch).toBe(false);
    expect(normalizeAppConfig({ vault: { watch: true } }).vault.watch).toBe(true);
  });

  it('tools (ADR-0063): defaults, and a config from before the slice inherits the MCP switch', () => {
    expect(normalizeAppConfig({ tools: {} }).tools).toEqual({
      vault: { write: 'confirm' },
      tasks: { enabled: true },
      templates: { enabled: true, write: 'auto' },
      webFetch: { enabled: false, approval: 'ask', searchForms: false },
      webSearch: { enabled: false, provider: 'duckduckgo', apiKeys: {}, baseUrl: '', approval: 'ask' },
      servers: [],
      maxRounds: 50,
      abilities: {},
    });
    // The round budget (ADR-0071) is clamped to its range; junk falls back.
    expect(normalizeAppConfig({ tools: { maxRounds: 0 } }).tools.maxRounds).toBe(1);
    expect(normalizeAppConfig({ tools: { maxRounds: 999 } }).tools.maxRounds).toBe(200);
    expect(normalizeAppConfig({ tools: { maxRounds: 'many' } }).tools.maxRounds).toBe(50);
    // No `tools` key at all: what mcp.enabled / mcp.yolo meant for the assistant carries over.
    expect(normalizeAppConfig({ mcp: { enabled: true, yolo: true } }).tools.vault).toEqual({
      write: 'auto',
    });
    expect(normalizeAppConfig({ mcp: { enabled: true } }).tools.vault).toEqual({ write: 'confirm' });
    expect(normalizeAppConfig({ mcp: { enabled: false } }).tools.vault).toEqual({ write: 'off' });
    // Once the slice exists, the MCP switch no longer steers it.
    expect(normalizeAppConfig({ mcp: { enabled: false }, tools: {} }).tools.vault.write).toBe('confirm');
  });

  it('tools.webSearch (milestone 79): an unknown provider falls back, and it is ready only with what the provider needs', () => {
    const search = (group: unknown) => normalizeAppConfig({ tools: { webSearch: group } }).tools.webSearch;
    expect(search({ enabled: true, provider: 'bing', apiKeys: { bing: ' k ' }, approval: 'allow' })).toEqual({
      enabled: true,
      provider: 'duckduckgo',
      apiKeys: { bing: 'k' },
      baseUrl: '',
      approval: 'allow',
    });
    expect(webSearchReady(search({ enabled: false }))).toBe(false);
    expect(webSearchReady(search({ enabled: true }))).toBe(true);
    expect(webSearchReady(search({ enabled: true, provider: 'brave' }))).toBe(false);
    expect(webSearchReady(search({ enabled: true, provider: 'brave', apiKeys: { brave: 'k' } }))).toBe(true);
    expect(webSearchReady(search({ enabled: true, provider: 'brave', apiKeys: { tavily: 'k' } }))).toBe(false);
    expect(webSearchReady(search({ enabled: true, provider: 'searxng', apiKeys: { searxng: 'k' } }))).toBe(false);
    expect(webSearchReady(search({ enabled: true, provider: 'searxng', baseUrl: 'http://s' }))).toBe(true);

    const tools = normalizeAppConfig({ tools: {} }).tools;
    expect(hasExternalTools(tools)).toBe(false);
    tools.webSearch.enabled = true;
    expect(externalToolSources(tools)).toEqual({ webSearch: true, webFetch: false, servers: false });
    expect(hasExternalTools(tools)).toBe(true);
  });

  it('tools.vault: the old switch becomes the "off" of the write rule (ADR-0071)', () => {
    const vault = (group: unknown) => normalizeAppConfig({ tools: { vault: group } }).tools.vault;
    // A group that was off stays unable to write, whatever its rule said.
    expect(vault({ enabled: false, write: 'auto' })).toEqual({ write: 'off' });
    expect(vault({ enabled: true, write: 'auto' })).toEqual({ write: 'auto' });
    expect(vault({ enabled: true, write: 'confirm' })).toEqual({ write: 'confirm' });
    // The new shape, and junk.
    expect(vault({ write: 'off' })).toEqual({ write: 'off' });
    expect(vault({ write: 'whenever' })).toEqual({ write: 'confirm' });
  });

  it('tools.servers: slug ids made unique, transport by kind, junk dropped', () => {
    const { servers } = normalizeAppConfig({
      tools: {
        servers: [
          { name: 'Brave Search!', transport: { kind: 'http', url: ' https://x/mcp ', headers: { A: 'b', n: 3 } } },
          { id: 'Brave Search', name: '', approval: 'allow', enabled: false, transport: { command: 'npx', args: ['-y', 4, 'pkg'], env: { KEY: 'v' } } },
          'junk',
        ],
      },
    }).tools;
    expect(servers).toEqual([
      {
        id: 'brave-search',
        name: 'Brave Search!',
        enabled: true,
        approval: 'ask',
        transport: { kind: 'http', url: 'https://x/mcp', headers: { A: 'b' } },
      },
      {
        id: 'brave-search-2',
        name: 'brave-search-2',
        enabled: false,
        approval: 'allow',
        transport: { kind: 'stdio', command: 'npx', args: ['-y', 'pkg'], env: { KEY: 'v' } },
      },
    ]);
  });

  it('normalises the widgets block: empty default, string list, dedupe, junk drop', () => {
    expect(normalizeAppConfig({}).widgets).toEqual({ disabled: [] });
    expect(normalizeAppConfig({ widgets: { disabled: 'nope' } }).widgets.disabled).toEqual([]);
    expect(
      normalizeAppConfig({ widgets: { disabled: ['tasks', 'tasks', '', 3, 'calendar'] } }).widgets
        .disabled,
    ).toEqual(['tasks', 'calendar']);
  });

  it('normalises the templates folder: default, slash-trim, nested path, .. rejection', () => {
    expect(normalizeAppConfig({}).templates).toEqual(DEFAULT_TEMPLATES_CONFIG);
    expect(normalizeAppConfig({ templates: { dir: '  /snippets/  ' } }).templates.dir).toBe(
      'snippets',
    );
    expect(normalizeAppConfig({ templates: { dir: 'meta\\templates' } }).templates.dir).toBe(
      'meta/templates',
    );
    expect(normalizeAppConfig({ templates: { dir: '../escape' } }).templates.dir).toBe('templates');
    expect(normalizeAppConfig({ templates: { dir: 'a/./b' } }).templates.dir).toBe('templates');
    expect(normalizeAppConfig({ templates: { dir: '' } }).templates.dir).toBe('templates');
    expect(normalizeAppConfig({ templates: { dir: 42 } }).templates.dir).toBe('templates');
  });

  it('normalises the prompts folder like the templates folder; default templates/prompts (req-527)', () => {
    expect(normalizeAppConfig({}).templates.promptsDir).toBe('templates/prompts');
    expect(normalizeAppConfig({ templates: { promptsDir: ' /prompts/ ' } }).templates.promptsDir).toBe('prompts');
    expect(normalizeAppConfig({ templates: { promptsDir: '../x' } }).templates.promptsDir).toBe('templates/prompts');
    // The default does not follow a moved templates folder: it is its own field.
    expect(normalizeAppConfig({ templates: { dir: 'Vorlagen' } }).templates.promptsDir).toBe('templates/prompts');
  });

  it('fills the spellcheck section from defaults', () => {
    const config = normalizeAppConfig({});
    expect(config.spellcheck).toEqual({
      enabled: true,
      language: 'de',
      autoDetect: true,
      dictionaries: [],
      personalWords: [],
      languageWords: {},
    });
  });

  it('normalises spellcheck word lists: trims, dedupes, drops empty language keys', () => {
    const config = normalizeAppConfig({
      spellcheck: {
        personalWords: ['  Lariscus ', 'Lariscus', '', 7, 'Drey'],
        languageWords: { de: ['Montag', ' Montag', 'x'], en: [], fr: 'nope', junk: [1, 2] },
      },
    });
    expect(config.spellcheck.personalWords).toEqual(['Lariscus', 'Drey']);
    expect(config.spellcheck.languageWords).toEqual({ de: ['Montag', 'x'] });
    expect(
      normalizeAppConfig({ spellcheck: { languageWords: [] } }).spellcheck.languageWords,
    ).toEqual({});
  });

  it('defaults the editor knobs and drops the retired per-editor zoom (req-475)', () => {
    expect(normalizeAppConfig({}).editor).toEqual({
      fontFamily: 'sans',
      readableLineLength: true,
      textSize: 16,
      openDocuments: 'replace',
      plantuml: { jarPath: '', javaPath: '' },
      alwaysShowMaps: false,
    });
    // req-675: the review model's flag is gone; an old config's key is dropped on read.
    expect(normalizeAppConfig({ editor: { trackChanges: true } }).editor).not.toHaveProperty('trackChanges');
    expect(normalizeAppConfig({ editor: { plantuml: { jarPath: ' C:/t/plantuml.jar ', javaPath: 3 } } }).editor.plantuml).toEqual({
      jarPath: 'C:/t/plantuml.jar',
      javaPath: '',
    });
    expect(normalizeAppConfig({ editor: { readableLineLength: false } }).editor.readableLineLength).toBe(false);
    expect(normalizeAppConfig({ editor: { readableLineLength: 'no' } }).editor.readableLineLength).toBe(true);
    expect(normalizeAppConfig({ editor: { fontScale: 1.5 } }).editor).not.toHaveProperty('fontScale');
  });

  it('keeps the content text size on its steps, 14 to 17, the default 16 otherwise (req-488, req-726)', () => {
    expect(normalizeAppConfig({ editor: { textSize: 17 } }).editor.textSize).toBe(17);
    expect(normalizeAppConfig({ editor: { textSize: 14 } }).editor.textSize).toBe(14);
    // A stored 15 stays 15: it is a step of the setting, not the default any more.
    expect(normalizeAppConfig({ editor: { textSize: 15 } }).editor.textSize).toBe(15);
    expect(normalizeAppConfig({ editor: { textSize: 18 } }).editor.textSize).toBe(16);
    expect(normalizeAppConfig({ editor: { textSize: '16' } }).editor.textSize).toBe(16);
  });

  it('keeps the open mode to its two values, replace otherwise (req-627)', () => {
    expect(normalizeAppConfig({ editor: { openDocuments: 'new-tab' } }).editor.openDocuments).toBe('new-tab');
    expect(normalizeAppConfig({ editor: { openDocuments: 'replace' } }).editor.openDocuments).toBe('replace');
    expect(normalizeAppConfig({ editor: { openDocuments: 'preview' } }).editor.openDocuments).toBe('replace');
    expect(normalizeAppConfig({ editor: { openDocuments: true } }).editor.openDocuments).toBe('replace');
  });

  it('keeps the window zoom on the zoom steps (req-475)', () => {
    expect(normalizeAppConfig({ appearance: { zoom: 1.25 } }).appearance.zoom).toBe(1.25);
    expect(normalizeAppConfig({ appearance: { zoom: 1.3 } }).appearance.zoom).toBe(1.25);
    expect(normalizeAppConfig({ appearance: { zoom: 99 } }).appearance.zoom).toBe(3);
    expect(normalizeAppConfig({ appearance: { zoom: -2 } }).appearance.zoom).toBe(1);
    expect(normalizeAppConfig({ appearance: { zoom: 'big' } }).appearance.zoom).toBe(1);
    expect(normalizeAppConfig({ appearance: { uiScale: 'large' } }).appearance).toEqual(normalizeAppConfig({}).appearance); // an old key is ignored (req-478)
    expect(normalizeAppConfig({ appearance: { uiScale: 'large' } }).appearance).not.toHaveProperty('uiScale');
  });

  it('steps the window zoom through Chromium levels, pinned at 50% and 300%', () => {
    expect(WINDOW_ZOOM_STEPS[0]).toBe(0.5);
    expect(WINDOW_ZOOM_STEPS.at(-1)).toBe(3);
    expect(stepWindowZoom(1, 'in')).toBe(1.1);
    expect(stepWindowZoom(1.1, 'in')).toBe(1.25);
    expect(stepWindowZoom(1, 'out')).toBe(0.9);
    expect(stepWindowZoom(0.9, 'out')).toBe(0.8);
    expect(stepWindowZoom(3, 'in')).toBe(3);
    expect(stepWindowZoom(0.5, 'out')).toBe(0.5);
    expect(stepWindowZoom(2.5, 'reset')).toBe(1);
    // An off-grid value steps from its nearest level.
    expect(stepWindowZoom(1.15, 'in')).toBe(1.25);
    expect(normalizeWindowZoom(undefined)).toBe(1);
  });

  it('defaults the editor font family to sans and rejects an unknown id', () => {
    expect(normalizeAppConfig({}).editor.fontFamily).toBe('sans');
    expect(normalizeAppConfig({ editor: { fontFamily: 'serif' } }).editor.fontFamily).toBe('serif');
    expect(normalizeAppConfig({ editor: { fontFamily: 'comic-sans' } }).editor.fontFamily).toBe(
      'sans',
    );
    expect(normalizeAppConfig({ editor: { fontFamily: 42 } }).editor.fontFamily).toBe('sans');
  });

  it('defaults appearance and keeps a valid zoom / accent / theme', () => {
    expect(normalizeAppConfig({}).appearance).toEqual({
      zoom: 1,
      accent: 'theme',
      codeColours: 'vivid',
      theme: 'system',
    });
    expect(normalizeAppConfig({ appearance: { accent: 'sage' } }).appearance.accent).toBe('sage');
    expect(normalizeAppConfig({ appearance: { accent: 'theme' } }).appearance.accent).toBe('theme');
    expect(normalizeAppConfig({ appearance: { accent: '#AABBCC' } }).appearance.accent).toBe(
      '#aabbcc',
    );
    expect(normalizeAppConfig({ appearance: { accent: 'not-a-colour' } }).appearance.accent).toBe(
      'theme',
    );
    expect(normalizeAppConfig({ appearance: { accent: '#xyz' } }).appearance.accent).toBe('theme');
    expect(normalizeAppConfig({ appearance: { theme: 'dracula' } }).appearance.theme).toBe('dracula');
    expect(normalizeAppConfig({ appearance: { theme: '  ' } }).appearance.theme).toBe('system');
  });

  it('stores the code colours as vivid or muted, and reads a config without them as vivid (req-976)', () => {
    expect(normalizeAppConfig({}).appearance.codeColours).toBe('vivid');
    expect(normalizeAppConfig({ appearance: { theme: 'dark' } }).appearance.codeColours).toBe('vivid');
    expect(normalizeAppConfig({ appearance: { codeColours: 'muted' } }).appearance.codeColours).toBe('muted');
    expect(normalizeAppConfig({ appearance: { codeColours: 'vivid' } }).appearance.codeColours).toBe('vivid');
    expect(normalizeAppConfig({ appearance: { codeColours: 'neon' } }).appearance.codeColours).toBe('vivid');
    expect(normalizeAppConfig({ appearance: { codeColours: 3 } }).appearance.codeColours).toBe('vivid');
  });

  it('keeps a well-formed custom dictionary and the language pointing at it', () => {
    const config = normalizeAppConfig({
      spellcheck: {
        language: 'fr',
        dictionaries: [
          { id: 'fr', label: 'Français', affPath: 'C:/d/fr.aff', dicPath: 'C:/d/fr.dic' },
        ],
      },
    });
    expect(config.spellcheck.language).toBe('fr');
    expect(config.spellcheck.dictionaries).toHaveLength(1);
  });

  it('drops an incomplete dictionary and falls back to the default language', () => {
    const config = normalizeAppConfig({
      spellcheck: { language: 'fr', dictionaries: [{ id: 'fr', affPath: 'C:/d/fr.aff' }] },
    });
    expect(config.spellcheck.dictionaries).toEqual([]);
    expect(config.spellcheck.language).toBe('de');
  });

  it('refuses a custom dictionary that shadows a bundled language id', () => {
    const config = normalizeAppConfig({
      spellcheck: {
        dictionaries: [{ id: 'de', label: 'Mine', affPath: 'a.aff', dicPath: 'a.dic' }],
      },
    });
    expect(config.spellcheck.dictionaries).toEqual([]);
  });
});

