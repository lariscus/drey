import { Injectable, computed, inject, signal } from '@angular/core';
import {
  AppConfig,
  CodeColours,
  CustomDictionary,
  DailyConfig,
  KeybindingsConfig,
  DEFAULT_APPEARANCE,
  DEFAULT_DAILY_CONFIG,
  DEFAULT_EDITOR_FONT_FAMILY,
  DEFAULT_EDITOR_TEXT_SIZE,
  DEFAULT_TEMPLATES_CONFIG,
  LlmConfig,
  LlmEndpoint,
  McpConfig,
  OpenDocumentsMode,
  SpellcheckConfig,
  TemplatesConfig,
  ToolsConfig,
  UpdateLinksMode,
  UpdatesConfig,
  VaultConfig,
  normalizeWindowZoom,
  normalizeAccent,
  normalizeAppConfig,
  normalizeCodeColours,
  normalizeEditorFontFamily,
  normalizeEditorTextSize,
  normalizeTheme,
  type ProfilesConfig,
  profileInForce,
} from '../../../shared/app-config';
import { PIA_PLUGIN } from '../../../shared/pia-switch';
import type { AbilityNames } from '../../../shared/config/ability-approval';
import { changedFields, withConfigChange, type ConfigChange } from '../../../shared/config/config-change';
import { deepEqual } from '../../../shared/deep-equal';
import { withPrivateReset } from '../../../shared/config/private-reset';
import { withoutOvertaken } from '../../../shared/config/plugin-model';
import { connectionOf, withLlmKey, withOfferedKey } from '../../../shared/config/provider-keys';
import { LlmConnectionTest, McpKeyChange } from '../../../shared/ipc-api';

/**
 * Holds the app-level configuration (`shared/app-config.ts`) and is the one
 * place that talks to `window.dreyApi.getConfig` / `changeConfig`.
 *
 * Two signals, deliberately:
 * - `config` — what is actually persisted. Everything at *runtime* reads
 *   this (is the LLM on? which actions exist?).
 * - `draft` — the copy the Settings screen edits. Every pane mutator writes
 *   here; the draft then **saves itself** (ADR-0010): a short
 *   moment after the last edit, held back while a text field is being
 *   typed in (`editingText`) and sent when the field is left, on Enter, or
 *   when the screen closes (`flush()`). There is no Save and no Discard.
 *
 * The draft is what keeps typing safe: what is on screen is never replaced
 * by a value that round-tripped through IPC while the user typed on, and a
 * half-typed URL is not what the app runs on. Every write names only the
 * fields it changes, and main puts them onto what is stored, so none undoes
 * what somebody else changed (a model chosen in the composer). A change main
 * made is taken over at once; what the draft has edited stays edited.
 */
/** How long after the last edit the draft saves itself. */
const AUTOSAVE_DELAY_MS = 400;

@Injectable({ providedIn: 'root' })
export class SettingsService {
  private readonly _config = signal<AppConfig | null>(null);
  private readonly _draft = signal<AppConfig | null>(null);

  /** The persisted config. Runtime behaviour reads this, never the draft. */
  readonly config = this._config.asReadonly();
  /** The Settings screen's working copy. `null` before the screen has ever opened. */
  readonly draft = this._draft.asReadonly();

  /** Whether the Settings tab is mounted (board 7g: Settings is an editor tab). */
  readonly screenOpen = signal(false);

  /** Counts the Settings sessions, so a late close of an older one cannot end a newer one. */
  private screenEpoch = 0;

  /**
   * A category the screen should open on (Help -> About passes `'about'`).
   * Consumed once by the Settings component when it mounts, then cleared;
   * an id the registry does not know falls back to the first category.
   */
  readonly openCategory = signal<string | null>(null);

  readonly saving = signal(false);
  readonly saveError = signal<string | null>(null);

  /**
   * True while the focus sits in a text field of the Settings screen (set
   * by the `Settings` component). The automatic save waits for the field
   * to be left, so a half-typed value never reaches disk.
   */
  readonly editingText = signal(false);

  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  /** The exchange with main under way: one at a time, so an older answer never replaces a newer one. */
  private busy: Promise<void> | null = null;
  /** Changes made at once whose answer is still to come: what main sends meanwhile does not know them. */
  private readonly unconfirmed: ConfigChange[] = [];

  /** Draft differs from what's on disk -- a save is pending or has failed. */
  readonly isDirty = computed<boolean>(() => {
    const config = this._config();
    const draft = this._draft();
    return config !== null && draft !== null && !deepEqual(config, draft);
  });

  readonly llmEnabled = computed<boolean>(() => this._config()?.llm.enabled ?? false);

  /** True once the initial `load()` has resolved -- `null` config means "not loaded yet". */
  readonly loaded = computed<boolean>(() => this._config() !== null);

  /** Whether to open today's daily note on app start. Persisted config, never the draft. */
  readonly dailyOpenOnStartup = computed<boolean>(() => this._config()?.daily.openOnStartup ?? true);

  /** The vault-relative templates folder. Persisted config, never the draft. */
  readonly templatesDir = computed<string>(
    () => this._config()?.templates.dir ?? DEFAULT_TEMPLATES_CONFIG.dir,
  );

  /** The vault-relative prompts folder (req-527). Persisted config, never the draft. */
  readonly promptsDir = computed<string>(
    () => this._config()?.templates.promptsDir ?? DEFAULT_TEMPLATES_CONFIG.promptsDir,
  );

  /** The vault-relative root folder for daily notes. Persisted config, never the draft. */
  readonly dailyDir = computed<string>(() => this._config()?.daily.dir ?? DEFAULT_DAILY_CONFIG.dir);

  /**
   * Ids of the dock widgets switched off in Settings -> Panels and plugins.
   * **Persisted config, never the draft** -- a toggle reaches the dock and
   * the View menu once it is saved, a moment after the click. `DockService`
   * and `MenuService` read this.
   */
  readonly widgetsDisabled = computed<ReadonlySet<string>>(
    () => new Set(this._config()?.widgets.disabled ?? []),
  );

  /** Whether a dock widget id is currently enabled (persisted config). */
  widgetEnabled(id: string): boolean {
    return !this.widgetsDisabled().has(id);
  }

  /** The Settings -> Widgets draft's disabled ids (drives the checkboxes). */
  readonly widgetsDisabledDraft = computed<ReadonlySet<string>>(
    () => new Set(this._draft()?.widgets.disabled ?? []),
  );

  /** The Settings -> Panels and plugins draft's disabled plugin ids (drives the checkboxes). */
  readonly pluginsDisabledDraft = computed<ReadonlySet<string>>(
    () => new Set(this._draft()?.plugins.disabled ?? []),
  );

  /** The off-by-default plugins switched on in the draft (`plugins.enabled`, SDK 1.102). */
  readonly pluginsEnabledDraft = computed<ReadonlySet<string>>(
    () => new Set(this._draft()?.plugins.enabled ?? []),
  );

  /** The window zoom factor (Ctrl +/-/0, View menu; req-475). Persisted config, never the draft. */
  readonly appearanceZoom = computed<number>(
    () => this._config()?.appearance.zoom ?? DEFAULT_APPEARANCE.zoom,
  );

  /**
   * What the Appearance controls (typeface, highlight
   * colour) should reflect right now: the **draft** while the Settings
   * screen is open, so a change shows at once rather than after the
   * automatic save, and the saved **config** otherwise.
   */
  private readonly appearanceSource = computed<AppConfig | null>(() =>
    this.screenOpen() ? (this._draft() ?? this._config()) : this._config(),
  );

  /** Editor font-family id (Settings -> Appearance). Draft-previewed while the screen is open. */
  readonly editorFontFamily = computed<string>(
    () => this.appearanceSource()?.editor.fontFamily ?? DEFAULT_EDITOR_FONT_FAMILY,
  );

  /** Readable line length (Settings -> Appearance): the text column stops at 82ch. Draft-previewed. */
  readonly editorReadableLine = computed<boolean>(
    () => this.appearanceSource()?.editor.readableLineLength ?? true,
  );

  /** *Always show maps* in the draft (Settings -> Appearance -> Diagrams). */
  readonly alwaysShowMaps = computed(() => this._draft()?.editor?.alwaysShowMaps ?? false);

  /** req-654c: the PlantUML paths in the draft (Settings -> Appearance -> Diagrams). */
  readonly plantUmlPaths = computed(() => this._draft()?.editor?.plantuml ?? { jarPath: '', javaPath: '' });

  /** Where a plain document open lands (Settings -> Appearance -> Tabs, req-627). */
  readonly openDocuments = computed<OpenDocumentsMode>(
    () => this.appearanceSource()?.editor.openDocuments ?? 'replace',
  );

  /** Content text size in px (Settings -> Appearance, req-488): editor, transcript, ticket document. Draft-previewed. */
  readonly editorTextSize = computed<number>(
    () => this.appearanceSource()?.editor.textSize ?? DEFAULT_EDITOR_TEXT_SIZE,
  );


  /** App-wide highlight colour -- `'theme'`, a preset id, or `#rrggbb`. Draft-previewed while the screen is open. */
  readonly appearanceAccent = computed<string>(
    () => this.appearanceSource()?.appearance.accent ?? DEFAULT_APPEARANCE.accent,
  );

  /** Active theme id (Settings -> Appearance). Draft-previewed while the screen is open. */
  readonly appearanceTheme = computed<string>(
    () => this.appearanceSource()?.appearance.theme ?? DEFAULT_APPEARANCE.theme,
  );

  /** Code palette, Vivid or Muted (Settings -> Appearance). Draft-previewed while the screen is open. */
  readonly appearanceCodeColours = computed<CodeColours>(
    () => this.appearanceSource()?.appearance.codeColours ?? DEFAULT_APPEARANCE.codeColours,
  );

  // LLM connection UI state (transient, not part of the config).
  readonly models = signal<string[]>([]);
  readonly modelsLoading = signal(false);
  readonly connectionTest = signal<LlmConnectionTest | null>(null);
  readonly testing = signal(false);
  /** Counts the provider switches, so a late answer of the old provider is dropped. */
  private probeEpoch = 0;

  constructor() {
    void this.load();
    this.api?.onConfigChanged?.(() => void this.alone(() => this.refresh()));
  }

  private get api() {
    return typeof window !== 'undefined' ? window.dreyApi : undefined;
  }

  async load(): Promise<void> {
    if (!this.api) {
      return;
    }
    try {
      // Normalised on arrival, not just trusted: a main process running
      // older compiled code (the `npm run dev` staleness trap)
      // returns a config with whole sections missing, and a pane bound to
      // `draft()?.<section>` would then silently render nothing. Filling
      // from defaults here means a section can never be absent.
      this.adopt(await this.api.getConfig());
    } catch (err) {
      this.saveError.set(err instanceof Error ? err.message : String(err));
    }
  }

  // -- Screen lifecycle ----------------------------------------------------

  /**
   * Starts a Settings session (the tab mounted) on a fresh copy of the persisted config.
   * `category` optionally names the category to select (Help -> About);
   * the component falls back to the first one when it is unknown. Returns the
   * session's number for `closeScreen`.
   */
  openScreen(category?: string): number {
    const config = this._config();
    if (config) {
      this._draft.set(structuredClone(config));
    }
    this.saveError.set(null);
    this.connectionTest.set(null);
    this.openCategory.set(category ?? null);
    this.screenOpen.set(true);
    return ++this.screenEpoch;
  }

  /**
   * Closes the screen. What the draft still holds is dropped -- the
   * component calls `flush()` first and only comes here once that went
   * through (or the user chose to close without saving after a failure).
   */
  closeScreen(session?: number): void {
    if (session !== undefined && session !== this.screenEpoch) {
      return; // a newer session started since: it owns the draft now
    }
    this.cancelTimer();
    this.editingText.set(false);
    const config = this._config();
    this._draft.set(config ? structuredClone(config) : null);
    this.saveError.set(null);
    this.openCategory.set(null);
    this.screenOpen.set(false);
  }

  /** Saves what is pending now, without waiting for the delay. Resolves `false` when it failed. */
  flush(): Promise<boolean> {
    this.cancelTimer();
    return this.save();
  }

  /**
   * Persists the draft's changes. Resolves `true` when nothing is left to
   * save; on failure sets `saveError` and keeps the draft. Calls queue up
   * behind an exchange that is under way.
   */
  save(): Promise<boolean> {
    return this.alone(() => (this.isDirty() ? this.persist() : Promise.resolve(true)));
  }

  /** Runs `work` once the exchange with main before it is over. */
  private async alone<T>(work: () => Promise<T>): Promise<T> {
    while (this.busy !== null) {
      await this.busy;
    }
    const running = work();
    const over = (): void => {
      this.busy = null;
    };
    this.busy = running.then(over, over);
    return running;
  }

  private async persist(): Promise<boolean> {
    const sent = this._draft();
    const base = this._config();
    if (!sent || !base) {
      return false;
    }
    if (!this.api) {
      // Outside Electron (plain `ng serve`) there is nothing to write to.
      this._config.set(structuredClone(sent));
      return true;
    }

    this.saving.set(true);
    this.saveError.set(null);
    try {
      this.adopt(await this.api.changeConfig({ fields: changedFields(base, sent) }), sent);
      return true;
    } catch (err) {
      this.saveError.set(err instanceof Error ? err.message : String(err));
      return false;
    } finally {
      this.saving.set(false);
    }
  }

  /**
   * Takes over what main has stored. The draft follows, except in the fields where it differs from `base`: those were
   * edited since, and the next save sends them.
   */
  private adopt(stored: AppConfig, base: AppConfig | null = this._config()): void {
    // Normalised on arrival, not just trusted: a main process running
    // older compiled code (the `npm run dev` staleness trap)
    // returns a config with whole sections missing, and a pane bound to
    // `draft()?.<section>` would then silently render nothing. Filling
    // from defaults here means a section can never be absent.
    const config = this.unconfirmed.reduce(withConfigChange, normalizeAppConfig(stored));
    const draft = this._draft();
    const next = draft === null || base === null ? (draft ?? structuredClone(config)) : withConfigChange(config, { fields: changedFields(base, draft) });
    if (!deepEqual(this._config(), config)) {
      this._config.set(config);
    }
    if (!deepEqual(draft, next)) {
      this._draft.set(next);
    }
  }

  private async refresh(): Promise<void> {
    const stored = await this.api?.getConfig().catch(() => undefined);
    if (stored !== undefined) {
      this.adopt(stored);
    }
  }

  /** A change outside a Settings session: shown at once, in an open draft too, and stored straight away. */
  private async changeNow(change: ConfigChange): Promise<void> {
    const config = this._config();
    const next = config === null ? null : withConfigChange(config, change);
    if (next === null || deepEqual(next, config)) {
      return;
    }
    this._config.set(next);
    this._draft.update((draft) => (draft === null ? null : withConfigChange(draft, change)));
    const { api } = this;
    if (!api) {
      return;
    }
    this.unconfirmed.push(change);
    await this.alone(async () => {
      try {
        const stored = await api.changeConfig(change);
        this.confirm(change);
        this.adopt(stored);
      } catch (err) {
        this.confirm(change);
        this.saveError.set(err instanceof Error ? err.message : String(err));
        await this.refresh();
      }
    });
  }

  private confirm(change: ConfigChange): void {
    this.unconfirmed.splice(this.unconfirmed.indexOf(change), 1);
  }

  private cancelTimer(): void {
    if (this.saveTimer !== null) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
  }

  private scheduleSave(): void {
    this.cancelTimer();
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      if (!this.editingText()) {
        void this.save();
      }
    }, AUTOSAVE_DELAY_MS);
  }

  // -- LLM category (draft) ------------------------------------------------

  /**
   * req-1007: another provider, address or key is another connection — the owner's *May read private folders* goes off
   * unless the same patch sets it (review A3).
   */
  patchLlm(patch: Partial<LlmConfig>): void {
    this.mutate((config) => {
      // req-1007: the same rules main's config store applies to every write.
      const before = config.llm;
      config.llm = withoutOvertaken(before, withPrivateReset(before, { ...before, ...patch }));
    });
  }

  /** The owner's yes: the stored key without a known address belongs to the draft's address. */
  useOfferedKey(): void {
    this.mutate((config) => {
      config.llm = withPrivateReset(config.llm, { ...config.llm, apiKeys: withOfferedKey(config.llm) });
    });
  }

  /** The key of the draft's provider at the draft's address; empty removes it. Every other key stays. */
  setLlmApiKey(key: string): void {
    this.mutate((config) => {
      config.llm = withPrivateReset(config.llm, { ...config.llm, apiKeys: withLlmKey(config.llm, key) });
    });
  }

  // -- Spellcheck category (draft) ------------------------------------------

  patchMcp(patch: Partial<McpConfig>): void {
    this.mutate((config) => {
      config.mcp = { ...config.mcp, ...patch };
    });
  }

  /** The keys of Drey's MCP server are made and stored by main; the settings are read back. False when it failed. */
  async changeMcpKey(change: McpKeyChange): Promise<boolean> {
    let changed = false;
    await this.alone(async () => {
      changed = await (this.api?.changeMcpKey(change) ?? Promise.reject(new Error('no main process'))).then(() => true, () => false);
      await this.refresh();
    });
    return changed;
  }

  setAssistantName(name: string): void {
    this.mutate((config) => {
      config.assistant = { ...config.assistant, name };
    });
  }

  /** Pia's switch: that of the plugin that is her (ADR-0219). */
  setPiaOn(on: boolean): void {
    this.setPluginEnabled(PIA_PLUGIN, on);
  }

  setPiaSpeaksUp(speaksUp: boolean): void {
    this.mutate((config) => {
      config.assistant = { ...config.assistant, speaksUp };
    });
  }

  patchDaily(patch: Partial<DailyConfig>): void {
    this.mutate((config) => {
      config.daily = { ...config.daily, ...patch };
    });
  }

  patchTemplates(patch: Partial<TemplatesConfig>): void {
    this.mutate((config) => {
      config.templates = { ...config.templates, ...patch };
    });
  }

  /**
   * After a workspace's note folder changed (req-600): main lays the active workspace's
   * `daily:` / `templates:` / `prompts:` over the device's settings, so the folders are read
   * back and taken into the persisted config and the open draft -- no save, nothing else changes.
   */
  async adoptNoteFolders(): Promise<void> {
    if (!this.api) {
      return;
    }
    await this.alone(() => this.refresh());
    const config = this._config();
    if (config !== null) {
      const { daily, templates } = config;
      const fields = { daily: { dir: daily.dir }, templates: { dir: templates.dir, promptsDir: templates.promptsDir } };
      this._draft.update((draft) => (draft === null ? null : withConfigChange(draft, { fields })));
    }
  }

  /** Settings -> Keyboard shortcuts: the whole slice after one change. */
  setKeybindings(next: KeybindingsConfig): void {
    this.mutate((config) => {
      config.keybindings = next;
    });
  }

  patchVault(patch: Partial<VaultConfig>): void {
    this.mutate((config) => {
      config.vault = { ...config.vault, ...patch };
    });
  }

  /** Settings → Updates: the startup-check switch and the skipped version. */
  patchUpdates(patch: Partial<UpdatesConfig>): void {
    this.mutate((config) => {
      config.updates = { ...config.updates, ...patch };
    });
  }

  /** Settings -> Assistant, Profiles: one edit. The notes right of the default one is what the settings call `tools.vault`. */
  patchProfiles(change: (profiles: ProfilesConfig) => void): void {
    this.mutate((config) => {
      change(config.profiles);
      config.tools.vault.write = profileInForce(config).rights.notes;
    });
  }

  /** Settings -> Assistant tools: one edit of the tool groups. */
  patchTools(change: (tools: ToolsConfig) => void): void {
    this.mutate((config) => {
      change(config.tools);
    });
  }

  /** Settings -> Widgets: toggle a dock widget on / off. */
  setWidgetEnabled(id: string, enabled: boolean): void {
    this.mutate((config) => {
      const set = new Set(config.widgets.disabled);
      if (enabled) {
        set.delete(id);
      } else {
        set.add(id);
      }
      config.widgets = { disabled: [...set] };
    });
  }

  /**
   * Settings -> Panels and plugins: enable / disable a plugin. Takes effect on the next app start -- discovery runs
   * before either side activates, so a restart is the honest v1 cut.
   */
  /**
   * Switches a plugin on or off for the next start. A plugin off by default
   * (`defaultEnabled: false`, SDK 1.102) is switched on through
   * `plugins.enabled`; every other one off through `plugins.disabled`.
   */
  setPluginEnabled(id: string, enabled: boolean, offByDefault = false): void {
    this.mutate((config) => {
      const disabled = new Set(config.plugins.disabled);
      const on = new Set(config.plugins.enabled);
      if (enabled) {
        disabled.delete(id);
        if (offByDefault) {
          on.add(id);
        }
      } else {
        on.delete(id);
        if (!offByDefault) {
          disabled.add(id);
        }
      }
      config.plugins = { disabled: [...disabled], enabled: [...on] };
    });
  }

  patchSpellcheck(patch: Partial<SpellcheckConfig>): void {
    this.mutate((config) => {
      config.spellcheck = { ...config.spellcheck, ...patch };
    });
  }

  /** Adds a user dictionary, replacing an earlier one with the same id. */
  addDictionary(dictionary: CustomDictionary): void {
    this.mutate((config) => {
      config.spellcheck.dictionaries = [
        ...config.spellcheck.dictionaries.filter((entry) => entry.id !== dictionary.id),
        dictionary,
      ];
    });
  }

  /**
   * Removes a user dictionary. If it was the selected language, the
   * selection falls back to the first bundled one -- otherwise the save would
   * leave the checker pointing at nothing.
   */
  removeDictionary(id: string): void {
    this.mutate((config) => {
      config.spellcheck.dictionaries = config.spellcheck.dictionaries.filter(
        (entry) => entry.id !== id,
      );
      if (config.spellcheck.language === id) {
        config.spellcheck.language = 'de';
      }
    });
  }

  /**
   * Adds an accepted word to the personal list (`target: 'personal'`) or
   * to the active dictionary's list (`target: 'language'`). The editor
   * popup uses the immediate IPC path instead.
   */
  addSpellWord(word: string, target: 'language' | 'personal'): void {
    const trimmed = word.trim();
    if (trimmed === '') {
      return;
    }
    this.mutate((config) => {
      const sc = config.spellcheck;
      if (target === 'personal') {
        if (!sc.personalWords.includes(trimmed)) {
          sc.personalWords = [...sc.personalWords, trimmed];
        }
      } else {
        const list = sc.languageWords[sc.language] ?? [];
        if (!list.includes(trimmed)) {
          sc.languageWords = { ...sc.languageWords, [sc.language]: [...list, trimmed] };
        }
      }
    });
  }

  removeSpellWord(word: string, target: 'language' | 'personal'): void {
    this.mutate((config) => {
      const sc = config.spellcheck;
      if (target === 'personal') {
        sc.personalWords = sc.personalWords.filter((entry) => entry !== word);
      } else {
        const list = (sc.languageWords[sc.language] ?? []).filter((entry) => entry !== word);
        const next = { ...sc.languageWords };
        if (list.length > 0) {
          next[sc.language] = list;
        } else {
          delete next[sc.language];
        }
        sc.languageWords = next;
      }
    });
  }

  /** The endpoint the connection probes should use: what's typed, not what's saved. */
  private draftEndpoint(): LlmEndpoint | undefined {
    const llm = this._draft()?.llm;
    if (!llm) {
      return undefined;
    }
    const { provider, baseUrl, apiKey } = connectionOf(llm);
    return { provider, baseUrl, apiKey };
  }

  /** Another provider or address is set: the list and the test result of the old one go, also those still on their way. */
  forgetProbes(): void {
    this.probeEpoch++;
    this.models.set([]);
    this.connectionTest.set(null);
    this.modelsLoading.set(false);
    this.testing.set(false);
  }

  async refreshModels(): Promise<void> {
    if (!this.api) {
      return;
    }
    const epoch = this.probeEpoch;
    this.modelsLoading.set(true);
    const models = await this.api.listLlmModels(this.draftEndpoint()).catch(() => []);
    if (epoch === this.probeEpoch) {
      this.models.set(models);
      this.modelsLoading.set(false);
    }
  }

  async testConnection(): Promise<void> {
    if (!this.api) {
      return;
    }
    const epoch = this.probeEpoch;
    this.testing.set(true);
    try {
      const result = await this.api.testLlmConnection(this.draftEndpoint());
      if (epoch !== this.probeEpoch) {
        return;
      }
      this.connectionTest.set(result);
      if (result.ok) {
        this.models.set(result.models);
      }
    } finally {
      if (epoch === this.probeEpoch) {
        this.testing.set(false);
      }
    }
  }

  // -- Outside the Settings screen ----------------------------------------

  /**
   * The rename dialog's "Don't ask again" (milestone 59): persists the
   * link-update mode immediately, outside the Settings draft.
   */
  setUpdateLinksOnRename(mode: UpdateLinksMode): Promise<void> {
    return this.changeNow({ fields: { vault: { updateLinksOnRename: mode } } });
  }

  /**
   * The window zoom (Ctrl +/-/0, View menu; req-475), at once. `normalizeWindowZoom` snaps the value
   * onto the zoom steps.
   */
  setAppearanceZoom(factor: number): Promise<void> {
    return this.changeNow({ fields: { appearance: { zoom: normalizeWindowZoom(factor) } } });
  }

  // -- Appearance category ------------------------------------------------

  /**
   * Editor typeface (Settings -> Appearance): `editorFontFamily()` shows
   * it at once while the Settings screen is open. An unknown
   * id is pinned to the sans default by `normalizeEditorFontFamily`.
   */
  setEditorFontFamily(id: string): void {
    this.mutate((config) => {
      config.editor.fontFamily = normalizeEditorFontFamily(id);
    });
  }

  /** Readable line length on or off (Settings -> Appearance). */
  setEditorReadableLine(on: boolean): void {
    this.mutate((config) => {
      config.editor.readableLineLength = on;
    });
  }

  /** req-654c: the path of `plantuml.jar` or of Java (Settings -> Appearance -> Diagrams); `''` = look for it. */
  setPlantUmlPath(which: 'jar' | 'java', value: string): void {
    this.mutate((config) => {
      const trimmed = value.trim();
      config.editor.plantuml = which === 'jar' ? { ...config.editor.plantuml, jarPath: trimmed } : { ...config.editor.plantuml, javaPath: trimmed };
    });
  }

  /** The maps of notes load without a press (Settings -> Appearance -> Diagrams). */
  setAlwaysShowMaps(on: boolean): void {
    this.mutate((config) => {
      config.editor.alwaysShowMaps = on;
    });
  }

  /** The same from the button at a map, at once. */
  alwaysShowMapsNow(): Promise<void> {
    return this.changeNow({ fields: { editor: { alwaysShowMaps: true } } });
  }

  /** Replace the tab an open leaves, or always open a new one (Settings -> Appearance -> Tabs, req-627). */
  setOpenDocuments(mode: OpenDocumentsMode): void {
    this.mutate((config) => {
      config.editor.openDocuments = mode === 'new-tab' ? 'new-tab' : 'replace';
    });
  }

  /** Content text size (Settings -> Appearance, req-488); an unknown size falls back to the default. */
  setEditorTextSize(size: number): void {
    this.mutate((config) => {
      config.editor.textSize = normalizeEditorTextSize(size);
    });
  }


  /** App-wide highlight colour: `'theme'`, a preset id, or `#rrggbb` (Settings -> Appearance). */
  setAppearanceAccent(accent: string): void {
    this.patchAppearance({ accent: normalizeAccent(accent) });
  }

  /** Active theme id (Settings -> Appearance). */
  setAppearanceTheme(theme: string): void {
    this.patchAppearance({ theme: normalizeTheme(theme) });
  }

  /** The code palette (Settings -> Appearance -> Code colours). */
  setAppearanceCodeColours(value: string): void {
    this.patchAppearance({ codeColours: normalizeCodeColours(value) });
  }

  private patchAppearance(patch: Partial<AppConfig['appearance']>): void {
    this.mutate((config) => {
      config.appearance = { ...config.appearance, ...patch };
    });
  }

  /**
   * The approval dialog's "Always allow" (milestone 63, ADR-0063): sets one
   * external tool source -- `'web'` for web_fetch, `'web_search'` for
   * web_search, otherwise an MCP server id -- to `allow`, persisted immediately and mirrored into an open
   * draft, like the other dialog-side switches above.
   */
  allowToolSourceImmediate(source: string, names?: AbilityNames): Promise<void> {
    return this.changeNow({ allowTool: source, ...(names === undefined ? {} : { allowNames: names }) });
  }

  /** Applies `change` to a clone of the draft and schedules the automatic save. */
  private mutate(change: (config: AppConfig) => void): void {
    const current = this._draft();
    if (!current) {
      return;
    }
    const next = structuredClone(current);
    change(next);
    this._draft.set(next);
    this.scheduleSave();
  }
}
