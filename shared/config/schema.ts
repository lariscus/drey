/**
 * App-config **shapes** and the constant data that goes with them -- the
 * LLM connection, the Actions system (prompt templates + trigger mappings),
 * per-action confirmation preferences, Appearance, Spelling, and the rest of
 * the Settings categories.
 *
 * This is *application* configuration, not vault content. It is stored in a
 * single JSON file under Electron's `userData` directory
 * (`electron/app-config.ts`), independent of which vault is open, and is
 * never written into the vault as Markdown. See
 * `docs/09_architecture_decisions/0010-app-settings-storage.md`.
 *
 * Split across three files, re-exported from `shared/app-config.ts`:
 *   - `schema.ts`    -- this file: `interface` / `type` shapes + constant data
 *   - `defaults.ts`  -- `DEFAULT_APP_CONFIG` and the built-in template factories
 *   - `normalize.ts` -- `normalizeAppConfig` and the pure value helpers
 *
 * Imported by BOTH sides of the IPC boundary -- the main process owns the
 * file, the renderer's Settings screen edits it through `config:get` /
 * `config:change` -- so the shape lives here once, the same rule as
 * `shared/ipc-api.ts`.
 */
import type { PluginModelPick } from './plugin-model';
import type { ProfilesConfig } from './profiles';
import type { BudgetEntry } from '../budget';
import type { AbilityApproval } from './ability-approval';
import type { LlmProviderId, ProviderKeys } from './providers';

export * from './providers';

/**
 * Just the two fields needed to reach an endpoint. The Settings screen
 * sends these as an override when probing `GET /models` / testing the
 * connection, so "Test connection" works on what is currently *typed*
 * rather than forcing a save first (`chat()` always uses saved config).
 */
export interface LlmEndpoint {
  baseUrl: string;
  apiKey: string | null;
  /** The provider to ask, when it is not the saved one yet; absent = the selected one. */
  provider?: LlmProviderId;
}

/** LLM connection settings (the "LLM" settings category). */
export interface LlmConfig {
  /**
   * Master switch. When `false`, classification, Actions, and the chat's
   * Ask mode are all disabled -- the renderer reflects this (the Ask/Input
   * toggle disables "Ask", `runAction` rejects).
   */
  enabled: boolean;
  /**
   * Which provider preset is active; `LlmRouter` re-reads it per call, so
   * switching applies on the next request without a restart. Defaults to
   * the local endpoint.
   */
  provider: LlmProviderId;
  /**
   * The base URL of the active HTTP preset (`fieldGroup: 'http'`): for the
   * OpenAI-compat client `http://host:port/v1` (LM Studio is the
   * documented default; Unsloth Desktop, llama.cpp, vLLM, Ollama speak the
   * same dialect), for the Anthropic-Messages client the API root
   * (`https://api.anthropic.com`, `https://api.z.ai/api/anthropic`). CLI
   * and web presets ignore it. Switching provider in Settings pre-fills
   * the preset's default.
   */
  baseUrl: string;
  /**
   * The keys, each named by its provider and the address it was entered for
   * (`key-address.ts`); read through `connectionOf` (`provider-keys.ts`),
   * which hands out the one of the selected provider and address only.
   * Sent as `Authorization: Bearer <key>` or `x-api-key` on every request;
   * a server that needs none has none (LM Studio ignores it). Servers
   * that DO require one -- Unsloth Desktop issues `sk-unsloth-…` keys --
   * reject both `GET /models` and `POST /chat/completions` without it.
   *
   * Plain here and over IPC; encrypted in the app config file with the OS
   * user's key (`electron/config-secrets.ts`, ADR-0010).
   */
  apiKeys: ProviderKeys;
  /**
   * Model id, normally chosen from `GET /models` but free-form so a server
   * that doesn't expose that endpoint can still be driven by typing the id.
   * `null` until one is picked.
   */
  model: string | null;
  /**
   * req-347: the output cap of one reply of the Work chats (Mission Control, Shape, the 1:1) in
   * tokens — sent as `max_tokens` on both wire dialects. `null` = {@link DEFAULT_MAX_OUTPUT_TOKENS}.
   * Pushed to the tickets engine as `chat.maxOutputTokens`.
   */
  maxOutputTokens: number | null;
  /**
   * req-540: the context window per model id, in tokens — what the companion's context
   * assembler budgets against (minus the output cap). A model without an entry takes
   * {@link defaultContextWindow} of its provider. Pushed to the tickets engine as `chat.contextWindows`.
   */
  contextWindows: Record<string, number>;
  /**
   * req-1007 (owner, 2026-12-17/20): the switch *May read private folders* of this connection — whether a model on
   * it may read a folder on the workspace's *Private* list (`readsPrivate`). Off for a new connection and whenever the
   * provider or the address changes in Settings; a connection stored before the flag existed gets it once by the old
   * rule (a local preset on a loopback address, `normalizeLlm`). Pushed to the tickets engine as `chat.mayReadPrivate`.
   */
  mayReadPrivate: boolean;
  /** The model of a plugin the user chose in the composer (ADR-0211); null: the provider answers. */
  pluginModel: PluginModelPick | null;
  /** The model sources of plugins that have *May read private folders*, by `ModelSource.id`. */
  privateSources: readonly string[];
}

/** The selected connection as a call needs it: with the key of its address, without all others. */
export type LlmConnection = Omit<LlmConfig, 'apiKeys'> & { apiKey: string | null };

/**
 * req-347: the default output cap of a Work chat reply — four times the old 4096. Several A4 pages
 * are some 5–6 thousand tokens, the plan JSON-escaped (`\n`, `\"`) is larger than the page text, and
 * a reasoning model's thinking counts against the same cap. Nearly every current model accepts it;
 * one whose own limit is lower (Anthropic Haiku 3.5: 8192, Haiku 3: 4096) answers HTTP 400, as does
 * a hosted API that checks prompt + cap against the context window — the owner lowers it in
 * Settings → Assistant, or raises it for a model that writes more.
 */
export const DEFAULT_MAX_OUTPUT_TOKENS = 16384;
export const MIN_MAX_OUTPUT_TOKENS = 256;
export const MAX_MAX_OUTPUT_TOKENS = 1_000_000;

/** req-540: a local endpoint's window when none is set — conservative, as many local servers load models with a small one. */
export const DEFAULT_CONTEXT_WINDOW_LOCAL = 32_768;
/**
 * req-540: a hosted provider's window when none is set. req-784 (owner, 2026-12-08): raised from 128,000 — the owner's
 * cloud models (Kimi k3.1 pro, GLM 5.3 / 5.4) have 1M windows, and the old figure started a resumed harness session
 * fresh far too early. A model with a smaller window gets its own entry in Settings → Assistant.
 */
export const DEFAULT_CONTEXT_WINDOW_HOSTED = 400_000;
/** req-784: the Anthropic API's default — its models' standard window, so a direct call to a model without an entry gets no provider error. */
export const DEFAULT_CONTEXT_WINDOW_ANTHROPIC = 200_000;
export const MIN_CONTEXT_WINDOW = 2_048;
export const MAX_CONTEXT_WINDOW = 10_000_000;

/** req-540: the window a model without its own entry gets — the local presets the conservative one. */
export function defaultContextWindow(provider: string): number {
  if (provider === 'lmstudio' || provider === 'openai-compat') {
    return DEFAULT_CONTEXT_WINDOW_LOCAL;
  }
  return provider === 'anthropic' ? DEFAULT_CONTEXT_WINDOW_ANTHROPIC : DEFAULT_CONTEXT_WINDOW_HOSTED;
}

/**
 * The window of a model where it is known, so that a call may be ended by it: the user's entry for the model, or that of
 * Anthropic's models. The other defaults are careful guesses, and a guess ends no work.
 */
export function knownContextWindow(llm: { readonly provider: string; readonly contextWindows: Readonly<Record<string, number>> }, model: string | null | undefined): number | null {
  return validContextWindows(llm.contextWindows)[model ?? ''] ?? (llm.provider === 'anthropic' ? DEFAULT_CONTEXT_WINDOW_ANTHROPIC : null);
}

/** req-540: a stored window when it is a whole number in range, else `null` (the provider's default applies). */
export function validContextWindow(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= MIN_CONTEXT_WINDOW && value <= MAX_CONTEXT_WINDOW ? value : null;
}

/** req-540: the stored map with every invalid entry left out. */
export function validContextWindows(value: unknown): Record<string, number> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return {};
  }
  const out: Record<string, number> = {};
  for (const [model, tokens] of Object.entries(value as Record<string, unknown>)) {
    const valid = validContextWindow(tokens);
    if (model.trim() !== '' && valid !== null) {
      out[model] = valid;
    }
  }
  return out;
}

/** A stored output cap when it is a whole number in range, else `null` (the default applies). */
export function validMaxOutputTokens(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= MIN_MAX_OUTPUT_TOKENS && value <= MAX_MAX_OUTPUT_TOKENS ? value : null;
}

/**
 * The built-in entry block (req-527): what the slash menu's
 * *Entry* row inserts while the vault has no `<templates>/entry.md`, and
 * what Settings → Daily notes writes there the first time it is opened.
 * Placeholders: `{{time}}`, `{{date}}`, `{{datetime}}`, `{{title}}`
 * (empty or ` — <Topic>`), `{{tags}}` (empty or `#a #b`), `{{content}}`
 * (the body); `shared/entry-compose.ts` substitutes them.
 */
export const CLASSIC_ENTRY_PATTERN = '## {{time}}{{title}}\n{{content}}\n{{tags}}';

/** The entry block's file name inside the templates folder (req-527). */
export const ENTRY_TEMPLATE_FILE = 'entry.md';

/** Settings, Pia, Name (`config/assistant-name.ts` has the rules). */
export interface AssistantConfig {
  /** What the assistant is called; empty: "Pia". */
  name: string;
  /** The names it had before, kept by the store: what it signed with one of them stays its own. */
  formerNames: string[];
  /** Whether she says by herself what a plugin lists as waiting or broken (ADR-0214). An answer he asked for comes anyway. */
  speaksUp: boolean;
}

/** Settings category "Daily notes". */
export interface DailyConfig {
  /**
   * Open today's daily note automatically on app start. It opens as an
   * unsaved draft tab (nothing is written until the user types and saves),
   * exactly like clicking today in the calendar.
   */
  openOnStartup: boolean;
  /**
   * Vault-relative root folder the daily notes live in (app config per
   * ADR-0010, so one folder shape across all vaults). Year and month
   * sub-folders and the `YYYY-MM-DD.md` file name stay fixed -- they are
   * the grammar the calendar matches against; legacy flat files inside the
   * folder stay readable. Notes left under a previous folder are not
   * migrated and no longer read.
   */
  dir: string;
}

/**
 * Settings category "Widgets": which dock widgets are switched off entirely
 * (removed from every dock *and* the View menu). Stored as the exception
 * list -- every registered widget is enabled unless its id is here -- so a
 * widget added by an app update shows up without a migration. The id space
 * is the renderer's `WIDGETS` registry; unknown ids are kept verbatim (the
 * renderer ignores them) so a downgrade doesn't lose the user's choice.
 */
export interface WidgetsConfig {
  disabled: string[];
}

/**
 * Settings category "Keyboard shortcuts" (milestone 75). Chords
 * use the grammar of `shared/keybindings.ts`, stored canonical.
 */
export interface KeybindingsConfig {
  /**
   * Command id → chord. A chord replaces the command's default, `null`
   * leaves the command without a shortcut, a missing id keeps the
   * default. Ids of commands this build does not know (a disabled plugin)
   * are kept, so the choice survives.
   */
  overrides: Record<string, string | null>;
  /** The system-wide quick-capture hotkey; `null` = none. */
  capture: string | null;
}

/**
 * Settings category "Plugins": which plugins are switched off entirely
 * (never imported, main or renderer side; ADR-0044). Same exception-list
 * pattern as `WidgetsConfig` -- a plugin is enabled unless its id is here,
 * and unknown ids are kept verbatim so a downgrade doesn't lose the
 * choice. A toggle lands on the next app start (restart to apply).
 * `enabled` (SDK 1.102, req-601c) lists the plugins whose manifest says
 * `defaultEnabled: false` and that the owner switched on.
 */
export interface PluginsConfig {
  disabled: string[];
  enabled: string[];
}

/**
/**
 * The vault folders of templates and prompts (req-527), both shown in
 * Settings → Workspace. A template is a `.md` file under `dir`, inserted at
 * the cursor with its YAML frontmatter stripped and
 * `{{date}}`/`{{time}}`/`{{datetime}}`/`{{title}}` substituted (the slash
 * menu's *Template…*, `Mod+T`). A prompt is a `.md` file under
 * `promptsDir` (`# Title`, `> Description`, body), run in the Assistant
 * (the Assistant composer's `/` menu). The prompts folder is never listed as
 * templates, wherever it lives. Neither folder is created up front.
 */
export interface TemplatesConfig {
  /** Vault-relative folder, forward-slash, no leading/trailing slash. */
  dir: string;
  /** Vault-relative prompts folder, same shape; default `templates/prompts`. */
  promptsDir: string;
}

/**
 * A Hunspell dictionary the user added themselves (Settings -> Spelling ->
 * "Add dictionary"). Bundled languages are not
 * listed here -- they ship with the app (`electron/spellcheck.ts`) and are
 * referenced by id alone.
 */
export interface CustomDictionary {
  /** Language id, e.g. `fr` or `de-at`; unique across bundled + custom. */
  id: string;
  /** What the settings list and the status line show. */
  label: string;
  /** Absolute path to the `.aff` file. */
  affPath: string;
  /** Absolute path to the `.dic` file. */
  dicPath: string;
}

/** Settings category "Spelling". */
export interface SpellcheckConfig {
  /** Master switch for the inline squiggles in the entry drawer. */
  enabled: boolean;
  /** Id of the active dictionary -- a bundled one (`de`, `en`) or a custom one. */
  language: string;
  /**
   * Detects the language of each paragraph and checks it against the
   * dictionary of that language. The `language` id above is
   * the fallback for blocks too short or too ambiguous to detect and for
   * detected languages that have no dictionary installed -- text in a
   * language without a dictionary stays checked against the active one.
   */
  autoDetect: boolean;
  /** User-added dictionaries, offered alongside the bundled ones. */
  dictionaries: CustomDictionary[];
  /**
   * Words accepted in **every** dictionary -- project names, people, terms
   * that are not language-specific. Shown in Settings as "Personal words".
   */
  personalWords: string[];
  /**
   * Words accepted only under a specific dictionary id (`de`, `en`, or a
   * custom id). Keys with an empty list are dropped on normalisation.
   */
  languageWords: Record<string, string[]>;
}

/**
 * Editor-surface knobs (Settings -> Appearance). The editor has no zoom of
 * its own: Ctrl +/-/0 zoom the whole window (`AppearanceConfig.zoom`,
 * req-475).
 *
 * `fontFamily` is an id from `EDITOR_FONT_FAMILIES`, which `Editor` turns
 * into a `--font-sans` / `--drey-heading-font` override on its host so the
 * choice reaches only the document editor's subtree.
 */
export interface EditorConfig {
  /** Id from `EDITOR_FONT_FAMILIES`; the editor body + heading typeface. */
  fontFamily: string;
  /** The text column stops at 72ch and centres beyond that (req-416); on by default. */
  readableLineLength: boolean;
  /**
   * The content text size in px (req-488): the editor, the chat transcript and the ticket document; one of
   * `EDITOR_TEXT_SIZES`. The chrome keeps its own sizes; the window zoom scales both on top.
   */
  textSize: number;
  /**
   * Where a plain open lands (req-627, Settings -> Appearance -> Tabs): `'replace'` (the default) closes the
   * focused pane's clean, unpinned tab with it (milestone 32); `'new-tab'` always opens beside it.
   */
  openDocuments: OpenDocumentsMode;
  /**
   * req-654c: where PlantUML is rendered from (Settings -> Appearance -> Diagrams). An empty path means
   * "find it": `PLANTUML_JAR` and the usual install folders for the jar, `JAVA_HOME` and `PATH` for Java.
   */
  plantuml: PlantUmlConfig;
  /** The maps of notes load without a press (Settings -> Appearance -> Diagrams); never in a chat or a private note (ADR-0229). */
  alwaysShowMaps: boolean;
}

/** The two programs PlantUML is rendered with (req-654c); `''` = look for it. */
export interface PlantUmlConfig {
  /** The path of `plantuml.jar`. */
  jarPath: string;
  /** The path of the Java program (`java.exe`). */
  javaPath: string;
}

/** How a plain document open treats the tab it leaves (req-627). */
export type OpenDocumentsMode = 'replace' | 'new-tab';

/** The content text sizes offered in Settings -> Appearance (req-488, board `editor-headings`). */
export const EDITOR_TEXT_SIZES: readonly number[] = [14, 15, 16, 17];

/** 16 since req-726 (was 15): a note reads at 16 px on a 25.6 px line. A stored choice is kept as it is. */
export const DEFAULT_EDITOR_TEXT_SIZE = 16;


/**
 * The typeface choices offered in Settings -> Appearance for the document
 * editor. `body` feeds the host's `--font-sans` override (CodeMirror content
 * and the surrounding chrome), `heading` feeds `--drey-heading-font` (the
 * `editor-theme.ts` heading rules).
 *
 * These are concrete stacks, not `var(--font-sans)` references: the value is
 * assigned straight back onto `--font-sans` on the editor host, and
 * `--font-sans: var(--font-sans)` is a self-reference the CSS variable spec
 * treats as invalid-at-computed-value. They mirror `styles.css` (the
 * `--font-*` tokens) -- keep the two in sync.
 */
export interface EditorFontFamilyOption {
  id: string;
  label: string;
  body: string;
  heading: string;
}

const SANS_STACK = "system-ui, -apple-system, 'Segoe UI', 'Helvetica Neue', sans-serif";
const SERIF_STACK = "'Newsreader', Georgia, 'Times New Roman', serif";
const MONO_STACK = "'IBM Plex Mono', 'Cascadia Code', 'Consolas', ui-monospace, monospace";

export const EDITOR_FONT_FAMILIES: readonly EditorFontFamilyOption[] = [
  { id: 'sans', label: 'Sans-serif', body: SANS_STACK, heading: SANS_STACK },
  { id: 'serif', label: 'Serif', body: SERIF_STACK, heading: SERIF_STACK },
  {
    id: 'serif-headings',
    label: 'Serif headings, sans body',
    body: SANS_STACK,
    heading: SERIF_STACK,
  },
  { id: 'mono', label: 'Monospace', body: MONO_STACK, heading: MONO_STACK },
];

export const DEFAULT_EDITOR_FONT_FAMILY = 'sans';

/**
 * App-wide look (Settings -> Appearance), distinct from the editor-only
 * `EditorConfig` knobs:
 *
 * - `zoom` is the window zoom (req-475): Ctrl + / Ctrl - / Ctrl 0 and the
 *   View menu step it through `WINDOW_ZOOM_STEPS`, and main applies it with
 *   `webContents.setZoomFactor` -- the whole renderer, chrome and content
 *   together, like a browser's zoom, so pointer coordinates and layout stay
 *   consistent. It replaced the per-surface zooms of the editor and the
 *   Assistant and the "Base font size" presets.
 * - `accent` is the highlight colour. Either a preset id from
 *   `ACCENT_PRESETS`, a `#rrggbb` hex for a custom pick, or the sentinel
 *   `'theme'` (the default) meaning "follow the active theme's seed accent".
 *   `AppearanceService` writes the resolved hex onto `--accent` at the
 *   document root; the `--accent-*` tint tokens in `styles.css` are
 *   `color-mix()`ed off it, so one value re-colours everything.
 * - `theme` is `'system'` (the default), `'dark'` or `'light'` (req-500);
 *   the renderer catalog (`src/app/editor/themes/theme-catalog.ts`) resolves
 *   an unknown id to `'system'`.
 * - `codeColours` is the code palette beside the theme
 *   (req-976): `'vivid'` (the default, also for a config that
 *   has none) or `'muted'`, the palette before. The renderer writes it onto
 *   `<html data-code-colours>`; `src/styles.css` holds both sets for every theme.
 */
export interface AppearanceConfig {
  /** The window's zoom factor, one of `WINDOW_ZOOM_STEPS`; 1 = 100%. */
  zoom: number;
  accent: string;
  theme: string;
  codeColours: CodeColours;
}

export const CODE_COLOURS = ['vivid', 'muted'] as const;
export type CodeColours = (typeof CODE_COLOURS)[number];
export const DEFAULT_CODE_COLOURS: CodeColours = 'vivid';

/**
 * The window zoom's steps: Chromium's own zoom levels (a browser's Ctrl +/-),
 * cut to 50%..300% -- below half size the app is unreadable, above three
 * times it no longer fits a window.
 */
export const WINDOW_ZOOM_STEPS: readonly number[] = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];

export interface AccentPreset {
  id: string;
  label: string;
  hex: string;
}

/** The curated highlight colours (the first is the default terracotta). */
export const ACCENT_PRESETS: readonly AccentPreset[] = [
  { id: 'terracotta', label: 'Terracotta', hex: '#c96442' },
  { id: 'sage', label: 'Sage', hex: '#7d8f6e' },
  { id: 'slate', label: 'Slate blue', hex: '#6e83a0' },
  { id: 'violet', label: 'Violet', hex: '#8b7fa8' },
  { id: 'amber', label: 'Amber', hex: '#c98a3c' },
  { id: 'teal', label: 'Teal', hex: '#4f9a90' },
];

/**
 * The `accent` sentinel: follow the active theme's own seed accent rather
 * than a fixed preset / hex. `resolveAccentHex` needs the theme accent
 * passed in to turn this into a concrete colour.
 */
export const THEME_ACCENT = 'theme';

/**
 * The theme setting (req-500): Drey ships two modes, Dark and
 * Light, and **System** -- follow the operating system -- is the default.
 * `DEFAULT_APPEARANCE` starts on System and `normalizeTheme` falls back to
 * it; the renderer catalog resolves any other stored id (an old `drey`,
 * `anthrazit`, `cyberpunk` or published theme) to System as well, so no
 * migration is needed.
 */
export const SYSTEM_THEME = 'system';

/** The Dark mode: the tuned Anthrazit palette, the `:root` tokens of `src/styles.css`. */
export const DARK_THEME = 'dark';

/** The Light mode: `src/styles.css`'s `:root[data-theme='light']` block. */
export const LIGHT_THEME = 'light';

/**
 * Washi (req-974): a palette on the Light mode -- handmade paper
 * and the inks of Japanese painting, `src/styles.css`'s
 * `:root[data-palette='washi']` block.
 */
export const WASHI_THEME = 'washi';

/**
 * The vault MCP server (`electron/mcp/`,
 * `docs/09_architecture_decisions/0021-*.md`). One tool set --
 * `vault_search` (with a regex filter), `vault_read`, `vault_write` --
 * exposed two ways and also callable by the built-in assistant.
 */
export interface McpConfig {
  /**
   * Master switch of the server Drey offers to OTHER programs. What the
   * built-in assistant may call is `tools` (milestone 63, ADR-0063) --
   * the two were one switch before.
   */
  enabled: boolean;
  /**
   * Also open the localhost Streamable-HTTP endpoint
   * (`http://127.0.0.1:<httpPort>/mcp`) that any network MCP client -- and
   * the bundled stdio bridge -- connects to. A listening socket, so it is
   * opt-in on top of `enabled`.
   */
  httpEnabled: boolean;
  /** Port for the localhost HTTP endpoint. */
  httpPort: number;
  /** Refuse every request that does not send one of `keys`. */
  askKey: boolean;
  /** One key per program, in the order they were added. Main makes them (`electron/mcp-keys.ts`). */
  keys: McpKey[];
  /**
   * "YOLO mode": apply an MCP client's `vault_write` WITHOUT the
   * confirmation diff. Off by default and meant to stay off. The
   * assistant's own writes follow `tools.vault.write`.
   */
  yolo: boolean;
}

/** The key of one program that uses Drey's MCP server. */
export interface McpKey {
  /** What the owner calls the program; unique in the list whatever the case. */
  name: string;
  /** Sealed on disk and never written there in plain text (`electron/config-secrets.ts`); empty when it cannot be read. */
  key: string;
  /** The day it was last used, `YYYY-MM-DD`; null before that. */
  lastUsed: string | null;
}

/** Whether a tool group's writes show the diff first. */
export type ToolWriteMode = 'confirm' | 'auto';
/**
 * Whether the assistant may change vault files at all, and whether it
 * asks first (ADR-0071). Reading follows the turn's vaults;
 * this is the permission to write.
 */
export type VaultWriteMode = 'off' | ToolWriteMode;
/** Whether a call that leaves the machine is asked for first. */
export type ToolApprovalMode = 'ask' | 'allow';

export interface McpStdioTransport {
  kind: 'stdio';
  command: string;
  args: string[];
  env: Record<string, string>;
}

export interface McpHttpTransportConfig {
  kind: 'http';
  url: string;
  headers: Record<string, string>;
}

/** One external MCP server the assistant may call (milestone 63, ADR-0063). */
export interface McpClientServer {
  /** Slug (`[a-z0-9-]`), unique; the tool prefix `mcp__<id>__`. */
  id: string;
  name: string;
  enabled: boolean;
  approval: ToolApprovalMode;
  transport: McpStdioTransport | McpHttpTransportConfig;
}

/**
 * Where the built-in `web_search` tool asks (milestone 79, ADR-0063).
 * DuckDuckGo needs no key: its HTML result page is read, which
 * works at once but may break or be rate-limited.
 */
export type WebSearchProvider = 'duckduckgo' | 'brave' | 'tavily' | 'searxng';

export interface WebSearchProviderInfo {
  id: WebSearchProvider;
  label: string;
  /** What the user has to enter before the provider can be asked. */
  needs: 'nothing' | 'key' | 'url';
}

export const WEB_SEARCH_PROVIDERS: readonly WebSearchProviderInfo[] = [
  { id: 'duckduckgo', label: 'DuckDuckGo (no key)', needs: 'nothing' },
  { id: 'brave', label: 'Brave Search', needs: 'key' },
  { id: 'tavily', label: 'Tavily', needs: 'key' },
  { id: 'searxng', label: 'SearXNG (your own instance)', needs: 'url' },
];

export interface WebSearchConfig {
  enabled: boolean;
  provider: WebSearchProvider;
  /** The keys of Brave and Tavily, each its own; encrypted on disk like the LLM keys, read through `webSearchTarget`. */
  apiKeys: ProviderKeys;
  /** The address of the SearXNG instance. */
  baseUrl: string;
  approval: ToolApprovalMode;
}

/** The web search as a call needs it: the selected provider with its own key (`''` = none). */
export type WebSearchTarget = Omit<WebSearchConfig, 'apiKeys' | 'approval'> & { apiKey: string };

/**
 * What the built-in assistant may call (milestone 63, ADR-0063): one
 * switch per tool group, one write rule per writing group, one approval
 * rule per source that leaves the machine. Everything external is off by
 * default.
 */
export interface ToolsConfig {
  /** The right of the profile in force (`profiles.ts`), put here whenever the settings are read; it is changed there. */
  vault: { write: VaultWriteMode };
  tasks: { enabled: boolean };
  templates: { enabled: boolean; write: ToolWriteMode };
  /** `searchForms`: the Assistant fills in and presses a search form of a page without a question (ADR-0189). */
  webFetch: { enabled: boolean; approval: ToolApprovalMode; searchForms: boolean };
  webSearch: WebSearchConfig;
  servers: McpClientServer[];
  /** What the owner always allows of the tools a plugin's ability brings that reach the internet (`ability-approval.ts`); without an entry he is asked. */
  abilities: Record<string, AbilityApproval>;
  /**
   * How many rounds of tool calls one question may take (milestone 76,
   * ADR-0071). When it is used up the model is asked once for its answer
   * without tools.
   */
  maxRounds: number;
}

export const TOOL_ROUNDS_DEFAULT = 50;
export const TOOL_ROUNDS_MIN = 1;
export const TOOL_ROUNDS_MAX = 200;

export const MCP_SERVER_ID_MAX = 24;

export const MCP_PORT_MIN = 1024;
export const MCP_PORT_MAX = 65535;

/** Settings category "Vault": how the app keeps up with external changes. */
export interface VaultConfig {
  /**
   * Watch the active vault for external changes (ADR-0045) and
   * turn them into the same refresh round a manual refresh runs: the
   * plugins' indexes update, the file tree reloads, and clean open tabs
   * re-read from disk (dirty tabs stay last-writer-wins). Off by default
   * -- manual refresh stays the norm (ADR-0018).
   */
  watch: boolean;
  /**
   * What a rename / move in the Files panel does about the links and
   * attachments it would break (milestone 59, ADR-0059): `'ask'` shows the
   * affected notes first, `'always'` rewrites without asking, `'never'`
   * only renames.
   */
  updateLinksOnRename: UpdateLinksMode;
  /**
   * Vault ids whose `[[links]]` that match nothing in their own vault are
   * looked up in the other registered vaults too (E13-4, ADR-0051).
   * Off for every vault by default: an unmatched link still
   * creates its note in its own vault.
   */
  linkFallbackVaults: string[];
  /** Local note history (milestone 60, ADR-0060). */
  history: VaultHistoryConfig;
}

/**
 * Earlier versions of notes, kept under the OS user-data dir -- never in
 * the vault. `keepDays` and `maxPerFile` bound it; whichever is hit
 * first drops the oldest version.
 */
export interface VaultHistoryConfig {
  enabled: boolean;
  keepDays: number;
  maxPerFile: number;
}

export type UpdateLinksMode = 'ask' | 'always' | 'never';
export const UPDATE_LINKS_MODES: readonly UpdateLinksMode[] = ['ask', 'always', 'never'];

/** `development`: pre-releases too. `own`: the versions the owner makes on this computer (ADR-0165); nothing is asked of GitHub. */
export type UpdateChannel = 'stable' | 'development' | 'own';

/**
 * Settings category "Updates" (milestone 82, ADR-0074): the in-app update
 * system against the repo's GitHub Releases. The startup check runs
 * without being asked: a documented exception (it sends no user content;
 * download, install and restart always ask).
 */
export interface UpdatesConfig {
  /** Which versions Drey looks for: stable releases, or the newest state of any kind. */
  channel: UpdateChannel;
  /** The folder of the owner's own versions; empty until he chose one. */
  ownFolder: string;
  /** Look for a newer release on app start (ADR-0074's opt-in ruling). */
  checkOnStartup: boolean;
  /**
   * The version the user answered "Skip this version" to; the startup
   * prompt stays silent for exactly that version. `null` = nothing
   * skipped. Written by the main process (`AppConfigStore.patch`) — the
   * one config write that does not come from the Settings screen.
   */
  skippedVersion: string | null;
}

export interface AppConfig {
  /** Bumped only on a breaking shape change; `normalizeAppConfig` migrates. */
  version: 1;
  llm: LlmConfig;
  assistant: AssistantConfig;
  spellcheck: SpellcheckConfig;
  editor: EditorConfig;
  appearance: AppearanceConfig;
  mcp: McpConfig;
  tools: ToolsConfig;
  profiles: ProfilesConfig;
  daily: DailyConfig;
  templates: TemplatesConfig;
  vault: VaultConfig;
  updates: UpdatesConfig;
  widgets: WidgetsConfig;
  plugins: PluginsConfig;
  keybindings: KeybindingsConfig;
  /**
   * req-871: a month budget per API key, under the key's fingerprint. Written only through the
   * budget channel (`budget:set`, `api.usage.setBudget`); a whole-config save keeps what is stored.
   */
  budgets: BudgetEntry[];
}

/** The dictionaries that ship with the app; `electron/spellcheck.ts` loads them. */
export const BUNDLED_DICTIONARIES: ReadonlyArray<{ id: string; label: string }> = [
  { id: 'de', label: 'Deutsch' },
  { id: 'en', label: 'English' },
];
