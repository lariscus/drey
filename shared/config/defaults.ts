/**
 * The factory built-ins and `DEFAULT_APP_CONFIG` -- the value every missing
 * key in a stored config falls back to. Split out of `schema.ts` (shapes)
 * and `normalize.ts` (validation); re-exported from `shared/app-config.ts`.
 */
import { DEFAULT_DAILY_DIR } from '../daily';
import { DEFAULT_CAPTURE_CHORD } from '../keybindings';
import { DEFAULT_ASSISTANT_CONFIG } from './assistant-name';
import { firstProfiles } from './profiles';
import {
  AppConfig,
  AppearanceConfig,
  TOOL_ROUNDS_DEFAULT,
  DEFAULT_EDITOR_FONT_FAMILY,
  DEFAULT_CODE_COLOURS,
  DEFAULT_EDITOR_TEXT_SIZE,
  SYSTEM_THEME,
  DailyConfig,
  LM_STUDIO_DEFAULT_BASE_URL,
  McpConfig,
  ToolsConfig,
  UpdatesConfig,
  TemplatesConfig,
  THEME_ACCENT,
  VaultConfig,
} from './schema';

export const DEFAULT_DAILY_CONFIG: DailyConfig = {
  openOnStartup: true,
  dir: DEFAULT_DAILY_DIR,
};

export const DEFAULT_TEMPLATES_CONFIG: TemplatesConfig = { dir: 'templates', promptsDir: 'templates/prompts' };

export const DEFAULT_VAULT_CONFIG: VaultConfig = {
  watch: false,
  updateLinksOnRename: 'ask',
  linkFallbackVaults: [],
  history: { enabled: true, keepDays: 30, maxPerFile: 50 },
};

/**
 * The update check's defaults (ADR-0074): on by default — the check
 * sends no user content, and an off-by-default updater never reaches
 * the users who never found the toggle.
 */
export const DEFAULT_UPDATES_CONFIG: UpdatesConfig = {
  channel: 'stable',
  ownFolder: '',
  checkOnStartup: true,
  skippedVersion: null,
};

export const DEFAULT_APPEARANCE: AppearanceConfig = {
  zoom: 1,
  accent: THEME_ACCENT,
  theme: SYSTEM_THEME,
  codeColours: DEFAULT_CODE_COLOURS,
};

export const DEFAULT_MCP_CONFIG: McpConfig = {
  enabled: false,
  httpEnabled: false,
  httpPort: 4319,
  askKey: false,
  keys: [],
  yolo: false,
};

export function defaultToolsConfig(): ToolsConfig {
  return {
    vault: { write: 'confirm' },
    tasks: { enabled: true },
    templates: { enabled: true, write: 'auto' },
    webFetch: { enabled: false, approval: 'ask', searchForms: false },
    webSearch: { enabled: false, provider: 'duckduckgo', apiKeys: {}, baseUrl: '', approval: 'ask' },
    servers: [],
    abilities: {},
    maxRounds: TOOL_ROUNDS_DEFAULT,
  };
}

export const DEFAULT_APP_CONFIG: AppConfig = {
  version: 1,
  llm: {
    enabled: false,
    provider: 'lmstudio',
    baseUrl: LM_STUDIO_DEFAULT_BASE_URL,
    apiKeys: {},
    model: null,
    maxOutputTokens: null,
    contextWindows: {},
    mayReadPrivate: false,
    pluginModel: null,
    privateSources: [],
  },
  assistant: DEFAULT_ASSISTANT_CONFIG,
  spellcheck: {
    enabled: true,
    language: 'de',
    autoDetect: true,
    dictionaries: [],
    personalWords: [],
    languageWords: {},
  },
  editor: {
    fontFamily: DEFAULT_EDITOR_FONT_FAMILY,
    readableLineLength: true,
    textSize: DEFAULT_EDITOR_TEXT_SIZE,
    openDocuments: 'replace',
    plantuml: { jarPath: '', javaPath: '' },
    alwaysShowMaps: false,
  },
  appearance: { ...DEFAULT_APPEARANCE },
  mcp: { ...DEFAULT_MCP_CONFIG },
  tools: defaultToolsConfig(),
  profiles: firstProfiles('confirm'),
  daily: { ...DEFAULT_DAILY_CONFIG },
  templates: { ...DEFAULT_TEMPLATES_CONFIG },
  vault: { ...DEFAULT_VAULT_CONFIG },
  updates: { ...DEFAULT_UPDATES_CONFIG },
  widgets: { disabled: [] },
  plugins: { disabled: [], enabled: [] },
  keybindings: { overrides: {}, capture: DEFAULT_CAPTURE_CHORD },
  budgets: [],
};

/** A first start's settings: spelling in the system's language where a dictionary is bundled, else English. */
export function newInstallConfig(systemLocale: string): AppConfig {
  const language = /^de\b/i.test(systemLocale) ? 'de' : 'en';
  return { ...DEFAULT_APP_CONFIG, spellcheck: { ...DEFAULT_APP_CONFIG.spellcheck, language } };
}
