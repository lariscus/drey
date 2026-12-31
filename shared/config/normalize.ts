/**
 * `normalizeAppConfig` and the pure value helpers behind it. Every read of
 * the stored config file goes through `normalizeAppConfig`, which fills
 * missing keys from `DEFAULT_APP_CONFIG`, re-injects the built-in templates,
 * and drops anything malformed -- so consumers on either side of the IPC
 * boundary never have to null-check the structure, only the values. Same
 * defensive style as `readConfig` in `electron/vault-manager.ts`, one level
 * deeper.
 *
 * Split out of `schema.ts` (shapes) and `defaults.ts` (`DEFAULT_APP_CONFIG`);
 * re-exported from `shared/app-config.ts`.
 */
import type { MainAppSettings, WebSearchSettings } from '../plugin-api/app-settings';
import { normalizeAbilityApprovals } from './ability-approval';
import { normalizeAssistant } from './assistant-name';
import { isLocalEndpoint } from './local-endpoint';
import { normalizeMcpKeys } from './mcp-keys';
import { normalizePluginModel, normalizeSources } from './plugin-model';
import { profileInForce } from './profiles';
import { normalizeProfiles } from './stored-profiles';
import { normalizeProviderKeys, searchKeyOf } from './provider-keys';
import {
  ACCENT_PRESETS,
  SYSTEM_THEME,
  AppConfig,
  AppearanceConfig,
  CODE_COLOURS,
  CodeColours,
  DEFAULT_CODE_COLOURS,
  BUNDLED_DICTIONARIES,
  CustomDictionary,
  DEFAULT_EDITOR_FONT_FAMILY,
  DEFAULT_EDITOR_TEXT_SIZE,
  DailyConfig,
  EDITOR_FONT_FAMILIES,
  EDITOR_TEXT_SIZES,
  EditorConfig,
  PlantUmlConfig,
  LlmConfig,
  LlmProviderId,
  PROVIDER_PRESET_IDS,
  validMaxOutputTokens,
  validContextWindows,
  MCP_PORT_MAX,
  MCP_PORT_MIN,
  McpConfig,
  McpClientServer,
  MCP_SERVER_ID_MAX,
  TOOL_ROUNDS_DEFAULT,
  TOOL_ROUNDS_MAX,
  TOOL_ROUNDS_MIN,
  ToolsConfig,
  WEB_SEARCH_PROVIDERS,
  WebSearchConfig,
  VaultWriteMode,
  SpellcheckConfig,
  TemplatesConfig,
  THEME_ACCENT,
  UPDATE_LINKS_MODES,
  WINDOW_ZOOM_STEPS,
  UpdateLinksMode,
  VaultConfig,
  type UpdateChannel,
  UpdatesConfig,
  WidgetsConfig,
  PluginsConfig,
  KeybindingsConfig,
} from './schema';
import { normalizeBudgets } from '../budget';
import { canonicalChord, chordProblem, DEFAULT_CAPTURE_CHORD } from '../keybindings';
import {
  DEFAULT_APP_CONFIG,
  DEFAULT_APPEARANCE,
  DEFAULT_DAILY_CONFIG,
  DEFAULT_MCP_CONFIG,
  defaultToolsConfig,
  DEFAULT_TEMPLATES_CONFIG,
  DEFAULT_UPDATES_CONFIG,
  DEFAULT_VAULT_CONFIG,
} from './defaults';

/** A stored id, or the sans default when it names no known family. */
export function normalizeEditorFontFamily(value: unknown): string {
  return typeof value === 'string' && EDITOR_FONT_FAMILIES.some((option) => option.id === value)
    ? value
    : DEFAULT_EDITOR_FONT_FAMILY;
}

/** A stored content text size, or the default when it is not one of `EDITOR_TEXT_SIZES` (req-488). */
export function normalizeEditorTextSize(value: unknown): number {
  return typeof value === 'number' && EDITOR_TEXT_SIZES.includes(value) ? value : DEFAULT_EDITOR_TEXT_SIZE;
}

/** The `--font-sans` / `--drey-heading-font` values for a font-family id. */
export function editorFontFamilyStacks(id: string): { body: string; heading: string } {
  const option = EDITOR_FONT_FAMILIES.find((entry) => entry.id === id) ?? EDITOR_FONT_FAMILIES[0];
  return { body: option.body, heading: option.heading };
}

/**
 * A window zoom factor snapped to the nearest of `WINDOW_ZOOM_STEPS`; a
 * non-finite or non-positive input (a corrupt file, `undefined`) is 100%.
 */
export function normalizeWindowZoom(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return 1;
  }
  let best = WINDOW_ZOOM_STEPS[0];
  for (const step of WINDOW_ZOOM_STEPS) {
    if (Math.abs(step - value) < Math.abs(best - value)) {
      best = step;
    }
  }
  return best;
}

/** The step after `zoom` in direction `in`/`out`, pinned at the ends; `reset` is 100%. */
export function stepWindowZoom(zoom: number, step: 'in' | 'out' | 'reset'): number {
  if (step === 'reset') {
    return 1;
  }
  const current = WINDOW_ZOOM_STEPS.indexOf(normalizeWindowZoom(zoom));
  const next = step === 'in' ? current + 1 : current - 1;
  return WINDOW_ZOOM_STEPS[Math.min(WINDOW_ZOOM_STEPS.length - 1, Math.max(0, next))];
}

const HEX_RE = /^#[0-9a-fA-F]{6}$/;

/**
 * The `'theme'` sentinel, a known preset id, or a `#rrggbb` hex; anything
 * else falls back to the default (`'theme'`).
 */
export function normalizeAccent(value: unknown): string {
  if (typeof value !== 'string') {
    return DEFAULT_APPEARANCE.accent;
  }
  if (value === THEME_ACCENT || ACCENT_PRESETS.some((preset) => preset.id === value)) {
    return value;
  }
  return HEX_RE.test(value) ? value.toLowerCase() : DEFAULT_APPEARANCE.accent;
}

/**
 * Non-empty string, else the fresh-install default (System, req-500 —
 * `DEFAULT_APPEARANCE.theme`). The renderer catalog
 * does the real resolve.
 */
export function normalizeTheme(value: unknown): string {
  return typeof value === 'string' && value.trim().length > 0 ? value : SYSTEM_THEME;
}

/** `'vivid'` or `'muted'`; a missing or unknown value is the default, Vivid (req-976). */
export function normalizeCodeColours(value: unknown): CodeColours {
  return CODE_COLOURS.find((id) => id === value) ?? DEFAULT_CODE_COLOURS;
}

/**
 * The concrete `#rrggbb` for an `accent` value: preset id -> its hex,
 * hex -> itself, and the `'theme'` sentinel -> `themeAccent` (the active
 * theme's seed accent, supplied by the caller) or the first preset.
 */
export function resolveAccentHex(accent: string, themeAccent?: string): string {
  if (accent === THEME_ACCENT) {
    return themeAccent && HEX_RE.test(themeAccent) ? themeAccent.toLowerCase() : ACCENT_PRESETS[0].hex;
  }
  const preset = ACCENT_PRESETS.find((entry) => entry.id === accent);
  if (preset) {
    return preset.hex;
  }
  return HEX_RE.test(accent) ? accent.toLowerCase() : ACCENT_PRESETS[0].hex;
}

function normalizeAppearance(raw: unknown): AppearanceConfig {
  const source = (raw ?? {}) as Record<string, unknown>;
  return {
    zoom: normalizeWindowZoom(source['zoom'] ?? DEFAULT_APPEARANCE.zoom),
    accent: normalizeAccent(source['accent']),
    theme: normalizeTheme(source['theme']),
    codeColours: normalizeCodeColours(source['codeColours']),
  };
}

function str(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback;
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

/** Trimmed string, or `null` when absent/blank/not a string. */
function optionalText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

/**
 * A stored provider id, or `'lmstudio'` when absent/names nothing (an
 * older config file has no `provider` key at all). A provider whose
 * preset was dropped by an upgrade falls back rather than leaving the
 * router pointed at nothing.
 */
export function normalizeLlmProvider(value: unknown): LlmProviderId {
  return (
    PROVIDER_PRESET_IDS.find((id) => id === value) ?? DEFAULT_APP_CONFIG.llm.provider
  );
}

function normalizeLlm(raw: unknown): LlmConfig {
  const source = (raw ?? {}) as Record<string, unknown>;
  const provider = normalizeLlmProvider(source['provider']);
  const baseUrl = str(source['baseUrl'], DEFAULT_APP_CONFIG.llm.baseUrl).trim() || DEFAULT_APP_CONFIG.llm.baseUrl;
  return {
    enabled: bool(source['enabled'], DEFAULT_APP_CONFIG.llm.enabled),
    provider,
    baseUrl,
    apiKeys: normalizeProviderKeys(source['apiKeys']),
    model: optionalText(source['model']),
    maxOutputTokens: validMaxOutputTokens(source['maxOutputTokens']),
    contextWindows: validContextWindows(source['contextWindows']),
    mayReadPrivate: mayReadPrivateOf(source, provider, baseUrl),
    pluginModel: normalizePluginModel(source['pluginModel']),
    privateSources: normalizeSources(source['privateSources']),
  };
}

/**
 * req-1007: the connection's flag as stored; once, for a connection stored before the flag existed, the old rule — a
 * local preset on a loopback address got it, every other connection none (the model id is not asked: a `-cloud` id
 * stays off by `readsPrivate` itself). A stored value that is no boolean is off.
 */
function mayReadPrivateOf(source: Record<string, unknown>, provider: string, baseUrl: string): boolean {
  if (Object.prototype.hasOwnProperty.call(source, 'mayReadPrivate')) {
    return source['mayReadPrivate'] === true;
  }
  if (Object.keys(source).length === 0) {
    return DEFAULT_APP_CONFIG.llm.mayReadPrivate; // nothing stored: a new connection, off
  }
  // Review A4: judged on the connection the block runs on — a block without provider or URL runs on the defaults.
  return isLocalEndpoint(provider, baseUrl, null);
}

/** Keeps only entries that name a language and both dictionary files. */
function normalizeDictionaries(raw: unknown): CustomDictionary[] {
  const list = Array.isArray(raw) ? raw : [];
  const out: CustomDictionary[] = [];
  const seen = new Set(BUNDLED_DICTIONARIES.map((d) => d.id));
  for (const item of list) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    const source = item as Record<string, unknown>;
    const id = optionalText(source['id']);
    const affPath = optionalText(source['affPath']);
    const dicPath = optionalText(source['dicPath']);
    if (!id || !affPath || !dicPath || seen.has(id)) {
      continue;
    }
    seen.add(id);
    out.push({ id, label: optionalText(source['label']) ?? id, affPath, dicPath });
  }
  return out;
}

/** Trimmed, de-duplicated, blank-free string list; a non-array yields `[]`. */
function normalizeWordList(raw: unknown): string[] {
  const list = Array.isArray(raw) ? raw : [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    if (typeof item !== 'string') {
      continue;
    }
    const word = item.trim();
    if (word !== '' && !seen.has(word)) {
      seen.add(word);
      out.push(word);
    }
  }
  return out;
}

/**
 * `{ <dictionaryId>: string[] }` -- per-dictionary accepted words. Any key
 * is allowed (custom dictionary ids are user-defined); a key whose list
 * normalises to empty is dropped so the default `{}` round-trips.
 */
function normalizeLanguageWords(raw: unknown): Record<string, string[]> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const out: Record<string, string[]> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const words = normalizeWordList(value);
    if (words.length > 0) {
      out[key] = words;
    }
  }
  return out;
}

function normalizeMcp(raw: unknown): McpConfig {
  const source = (raw ?? {}) as Record<string, unknown>;
  const port =
    typeof source['httpPort'] === 'number' && Number.isInteger(source['httpPort'])
      ? Math.min(MCP_PORT_MAX, Math.max(MCP_PORT_MIN, source['httpPort']))
      : DEFAULT_MCP_CONFIG.httpPort;
  return {
    enabled: bool(source['enabled'], DEFAULT_MCP_CONFIG.enabled),
    httpEnabled: bool(source['httpEnabled'], DEFAULT_MCP_CONFIG.httpEnabled),
    httpPort: port,
    askKey: bool(source['askKey'], DEFAULT_MCP_CONFIG.askKey),
    keys: normalizeMcpKeys(source['keys']),
    yolo: bool(source['yolo'], DEFAULT_MCP_CONFIG.yolo),
  };
}

/** String-to-string map with non-empty keys (env vars, HTTP headers). */
function stringMap(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
      if (key.trim() !== '' && typeof value === 'string') {
        out[key.trim()] = value;
      }
    }
  }
  return out;
}

/** A server id as a tool-name-safe slug; `''` when nothing usable remains. */
export function mcpServerSlug(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MCP_SERVER_ID_MAX)
    .replace(/-+$/, '');
}

function normalizeMcpServers(raw: unknown): McpClientServer[] {
  const out: McpClientServer[] = [];
  const seen = new Set<string>();
  for (const item of Array.isArray(raw) ? raw : []) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    const source = item as Record<string, unknown>;
    const transportSource = (source['transport'] ?? {}) as Record<string, unknown>;
    const name = str(source['name'], '').trim();
    const base = mcpServerSlug(str(source['id'], '') || name) || 'server';
    let id = base;
    for (let n = 2; seen.has(id); n++) {
      id = `${base.slice(0, MCP_SERVER_ID_MAX - 3)}-${n}`;
    }
    seen.add(id);
    out.push({
      id,
      name: name || id,
      enabled: bool(source['enabled'], true),
      approval: source['approval'] === 'allow' ? 'allow' : 'ask',
      transport:
        transportSource['kind'] === 'http'
          ? {
              kind: 'http',
              url: str(transportSource['url'], '').trim(),
              headers: stringMap(transportSource['headers']),
            }
          : {
              kind: 'stdio',
              command: str(transportSource['command'], '').trim(),
              args: Array.isArray(transportSource['args'])
                ? transportSource['args'].filter((a): a is string => typeof a === 'string')
                : [],
              env: stringMap(transportSource['env']),
            },
    });
  }
  return out;
}

/**
 * What the settings said of the right to change notes before the profiles held it, the switch (`enabled`) and the
 * meaning of `mcp` from older versions included.
 */
function formerNotesRight(raw: unknown, mcp: McpConfig): VaultWriteMode {
  if (raw === undefined || raw === null || typeof raw !== 'object') {
    return !mcp.enabled ? 'off' : mcp.yolo ? 'auto' : 'confirm';
  }
  const { write, enabled } = ((raw as { vault?: unknown }).vault ?? {}) as Record<string, unknown>;
  return enabled === false || write === 'off' ? 'off' : write === 'auto' ? 'auto' : 'confirm';
}

function normalizeTools(raw: unknown, vault: ToolsConfig['vault']): ToolsConfig {
  const fallback = { ...defaultToolsConfig(), vault };
  if (raw === undefined || raw === null || typeof raw !== 'object') {
    return fallback;
  }
  const source = raw as Record<string, unknown>;
  const group = (key: string): Record<string, unknown> => (source[key] ?? {}) as Record<string, unknown>;
  const write = (value: unknown, def: 'confirm' | 'auto'): 'confirm' | 'auto' =>
    value === 'confirm' || value === 'auto' ? value : def;
  return {
    vault,
    tasks: { enabled: bool(group('tasks')['enabled'], fallback.tasks.enabled) },
    templates: {
      enabled: bool(group('templates')['enabled'], fallback.templates.enabled),
      write: write(group('templates')['write'], fallback.templates.write),
    },
    webFetch: {
      enabled: bool(group('webFetch')['enabled'], fallback.webFetch.enabled),
      approval: group('webFetch')['approval'] === 'allow' ? 'allow' : 'ask',
      searchForms: bool(group('webFetch')['searchForms'], fallback.webFetch.searchForms),
    },
    webSearch: normalizeWebSearch(source['webSearch'], fallback.webSearch),
    servers: normalizeMcpServers(source['servers']),
    abilities: normalizeAbilityApprovals(source['abilities']),
    maxRounds: normalizeToolRounds(source['maxRounds']),
  };
}

function normalizeWebSearch(raw: unknown, fallback: WebSearchConfig): WebSearchConfig {
  const source = (raw ?? {}) as Record<string, unknown>;
  const provider = WEB_SEARCH_PROVIDERS.find((entry) => entry.id === source['provider']);
  return {
    enabled: bool(source['enabled'], fallback.enabled),
    provider: provider?.id ?? fallback.provider,
    apiKeys: normalizeProviderKeys(source['apiKeys']),
    baseUrl: str(source['baseUrl'], '').trim(),
    approval: source['approval'] === 'allow' ? 'allow' : 'ask',
  };
}

/**
 * Whether `web_search` can be asked: switched on, and the provider has
 * what it needs (a key for Brave and Tavily, an address for SearXNG).
 */
export function webSearchReady(search: WebSearchSettings): boolean {
  if (!search.enabled) {
    return false;
  }
  const needs = WEB_SEARCH_PROVIDERS.find((entry) => entry.id === search.provider)?.needs;
  return needs === 'key' ? searchKeyOf(search) !== null : needs === 'url' ? search.baseUrl !== '' : true;
}

/** What decides it; the config has it, and so do the settings a plugin reads. */
export type ExternalToolSwitches = Pick<MainAppSettings['tools'], 'webSearch' | 'webFetch' | 'servers'>;

/** Which of the tools that leave the machine the user has switched on. */
export interface ExternalToolSources {
  webSearch: boolean;
  webFetch: boolean;
  servers: boolean;
}

export function externalToolSources(tools: ExternalToolSwitches): ExternalToolSources {
  return {
    webSearch: webSearchReady(tools.webSearch),
    webFetch: tools.webFetch.enabled,
    servers: tools.servers.some((server) => server.enabled),
  };
}

/** Whether anything that leaves the machine is switched on (the Web chip shows only then). */
export function hasExternalTools(tools: ExternalToolSwitches): boolean {
  const sources = externalToolSources(tools);
  return sources.webSearch || sources.webFetch || sources.servers;
}

function normalizeToolRounds(raw: unknown): number {
  return typeof raw === 'number' && Number.isFinite(raw)
    ? Math.min(TOOL_ROUNDS_MAX, Math.max(TOOL_ROUNDS_MIN, Math.round(raw)))
    : TOOL_ROUNDS_DEFAULT;
}

function normalizeDaily(raw: unknown): DailyConfig {
  const source = (raw ?? {}) as Record<string, unknown>;
  return {
    openOnStartup: bool(source['openOnStartup'], DEFAULT_DAILY_CONFIG.openOnStartup),
    dir: normalizeVaultDir(source['dir'], DEFAULT_DAILY_CONFIG.dir),
  };
}

/** Deduped list of non-empty strings -- the shape of both `*.disabled` lists. */
function normalizeDisabledList(raw: unknown): string[] {
  const list = Array.isArray(raw) ? raw : [];
  return [
    ...new Set(
      list.filter((x): x is string => typeof x === 'string' && x.trim().length > 0),
    ),
  ];
}

function normalizeWidgets(raw: unknown): WidgetsConfig {
  const source = (raw ?? {}) as Record<string, unknown>;
  return { disabled: normalizeDisabledList(source['disabled']) };
}

function normalizePlugins(raw: unknown): PluginsConfig {
  const source = (raw ?? {}) as Record<string, unknown>;
  return { disabled: normalizeDisabledList(source['disabled']), enabled: normalizeDisabledList(source['enabled']) };
}

/** An assignable chord in its canonical spelling, or `undefined`. */
function assignableChord(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const chord = canonicalChord(value);
  return chord !== null && chordProblem(chord) === null ? chord : undefined;
}

/**
 * Keeps `null` (no shortcut) and assignable chords; a chord that is no
 * longer valid (a hand edit, a key that became reserved) is dropped, so
 * the command falls back to its default.
 */
function normalizeKeybindings(raw: unknown): KeybindingsConfig {
  const source = (raw ?? {}) as Record<string, unknown>;
  const overrides: Record<string, string | null> = {};
  const rawOverrides = source['overrides'];
  if (rawOverrides && typeof rawOverrides === 'object' && !Array.isArray(rawOverrides)) {
    for (const [id, value] of Object.entries(rawOverrides as Record<string, unknown>)) {
      if (!id || id === '__proto__') {
        continue;
      }
      if (value === null) {
        overrides[id] = null;
        continue;
      }
      const chord = assignableChord(value);
      if (chord !== undefined) {
        overrides[id] = chord;
      }
    }
  }
  const capture =
    source['capture'] === null ? null : (assignableChord(source['capture']) ?? DEFAULT_CAPTURE_CHORD);
  return { overrides, capture };
}

/**
 * A vault-relative folder: trimmed, back-slashes folded, no leading/trailing
 * slash, and no `.`/`..` segment (so it can never point outside the vault).
 * Anything malformed falls back to the given default. Shared by every
 * config field that names a vault folder (`templates.dir`, `daily.dir`).
 */
export function normalizeVaultDir(raw: unknown, fallback: string): string {
  const cleaned = (typeof raw === 'string' ? raw : '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/g, '');
  if (cleaned === '' || cleaned.split('/').some((seg) => seg === '' || seg === '.' || seg === '..')) {
    return fallback;
  }
  return cleaned;
}

function normalizeTemplatesConfig(raw: unknown): TemplatesConfig {
  const source = (raw ?? {}) as Record<string, unknown>;
  // `snippets` (removed with req-527) is ignored if a stored config still has it.
  return {
    dir: normalizeVaultDir(source['dir'], DEFAULT_TEMPLATES_CONFIG.dir),
    promptsDir: normalizeVaultDir(source['promptsDir'], DEFAULT_TEMPLATES_CONFIG.promptsDir),
  };
}

const UPDATE_CHANNELS: readonly UpdateChannel[] = ['stable', 'development', 'own'];

function normalizeUpdates(raw: unknown): UpdatesConfig {
  const source = (raw ?? {}) as Record<string, unknown>;
  return {
    channel: UPDATE_CHANNELS.find((channel) => channel === source['channel']) ?? DEFAULT_UPDATES_CONFIG.channel,
    ownFolder: optionalText(source['ownFolder']) ?? DEFAULT_UPDATES_CONFIG.ownFolder,
    checkOnStartup: bool(source['checkOnStartup'], DEFAULT_UPDATES_CONFIG.checkOnStartup),
    skippedVersion: optionalText(source['skippedVersion']),
  };
}

function normalizeVault(raw: unknown): VaultConfig {
  const source = (raw ?? {}) as Record<string, unknown>;
  const mode = source['updateLinksOnRename'];
  return {
    watch: bool(source['watch'], DEFAULT_VAULT_CONFIG.watch),
    updateLinksOnRename: UPDATE_LINKS_MODES.includes(mode as UpdateLinksMode)
      ? (mode as UpdateLinksMode)
      : DEFAULT_VAULT_CONFIG.updateLinksOnRename,
    linkFallbackVaults: normalizeIdList(source['linkFallbackVaults']),
    history: normalizeVaultHistory(source['history']),
  };
}

function normalizeIdList(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  return [...new Set(raw.filter((v): v is string => typeof v === 'string' && v !== ''))];
}

function normalizeVaultHistory(raw: unknown): VaultConfig['history'] {
  const source = (raw ?? {}) as Record<string, unknown>;
  const fallback = DEFAULT_VAULT_CONFIG.history;
  const within = (value: unknown, min: number, max: number, otherwise: number): number =>
    typeof value === 'number' && Number.isFinite(value)
      ? Math.min(max, Math.max(min, Math.round(value)))
      : otherwise;
  return {
    enabled: bool(source['enabled'], fallback.enabled),
    keepDays: within(source['keepDays'], 1, 365, fallback.keepDays),
    maxPerFile: within(source['maxPerFile'], 1, 500, fallback.maxPerFile),
  };
}

function normalizeEditor(raw: unknown): EditorConfig {
  const source = (raw ?? {}) as Record<string, unknown>;
  return {
    fontFamily: normalizeEditorFontFamily(source['fontFamily']),
    readableLineLength: bool(source['readableLineLength'], true),
    textSize: normalizeEditorTextSize(source['textSize']),
    openDocuments: source['openDocuments'] === 'new-tab' ? 'new-tab' : 'replace',
    plantuml: normalizePlantUml(source['plantuml']),
    alwaysShowMaps: source['alwaysShowMaps'] === true,
  };
}

function normalizePlantUml(raw: unknown): PlantUmlConfig {
  const source = (raw ?? {}) as Record<string, unknown>;
  const path = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
  return { jarPath: path(source['jarPath']), javaPath: path(source['javaPath']) };
}

function normalizeSpellcheck(raw: unknown): SpellcheckConfig {
  const source = (raw ?? {}) as Record<string, unknown>;
  const dictionaries = normalizeDictionaries(source['dictionaries']);
  const language = optionalText(source['language']) ?? DEFAULT_APP_CONFIG.spellcheck.language;
  const known = new Set([
    ...BUNDLED_DICTIONARIES.map((d) => d.id),
    ...dictionaries.map((d) => d.id),
  ]);
  return {
    enabled: bool(source['enabled'], DEFAULT_APP_CONFIG.spellcheck.enabled),
    // A language whose custom dictionary was removed falls back to the
    // default rather than leaving the checker pointed at nothing.
    language: known.has(language) ? language : DEFAULT_APP_CONFIG.spellcheck.language,
    autoDetect: bool(source['autoDetect'], DEFAULT_APP_CONFIG.spellcheck.autoDetect),
    dictionaries,
    personalWords: normalizeWordList(source['personalWords']),
    languageWords: normalizeLanguageWords(source['languageWords']),
  };
}

/** Parses an unknown blob (parsed JSON, IPC payload) into a complete `AppConfig`. */
export function normalizeAppConfig(raw: unknown): AppConfig {
  const source = (raw ?? {}) as Record<string, unknown>;
  const mcp = normalizeMcp(source['mcp']);
  const profiles = normalizeProfiles(source['profiles'], formerNotesRight(source['tools'], mcp));
  return {
    version: 1,
    llm: normalizeLlm(source['llm']),
    assistant: normalizeAssistant(source['assistant']),
    spellcheck: normalizeSpellcheck(source['spellcheck']),
    editor: normalizeEditor(source['editor']),
    appearance: normalizeAppearance(source['appearance']),
    mcp,
    tools: normalizeTools(source['tools'], { write: profileInForce({ profiles }).rights.notes }),
    profiles,
    daily: normalizeDaily(source['daily']),
    templates: normalizeTemplatesConfig(source['templates']),
    vault: normalizeVault(source['vault']),
    updates: normalizeUpdates(source['updates']),
    widgets: normalizeWidgets(source['widgets']),
    plugins: normalizePlugins(source['plugins']),
    keybindings: normalizeKeybindings(source['keybindings']),
    budgets: normalizeBudgets(source['budgets']),
  };
}
