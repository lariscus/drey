import type { ProfileInForce, ProfileSettings } from './profiles';

/**
 * What a plugin can read of Drey's own settings, and no more: a setting that is not named here can change without the
 * SDK changing. The window's part never gets a key.
 */
export interface AppSettings {
  /** SDK 1.278. In the order they were made; `default` is the id of one of them. */
  readonly profiles?: { readonly default: string; readonly all: readonly ProfileSettings[] };
  /** Pia's connection. */
  readonly llm: {
    readonly enabled: boolean;
    /** Null until one is chosen. `llm.chooseModel` changes it. */
    readonly model: string | null;
    /** SDK 1.273. The name of a model a plugin brings, as the user reads it; absent: `model` is one. */
    readonly modelName?: string;
    /** SDK 1.278. Where the models of the provider come from now: what is chosen of them is chosen there. */
    readonly connection?: { readonly provider: string; readonly baseUrl: string };
  };
  /** SDK 1.245. The name the owner chose for Pia, also while a companion answers; empty: none. */
  readonly assistant: { readonly name: string };
  readonly templates: TemplateFolders;
  readonly tools: {
    /** Whether a tool that leaves this computer is switched on: web search, web pages, a tool server. */
    readonly external: boolean;
    /** SDK 1.241. Whether a web search is switched on and complete. */
    readonly webSearch: boolean;
  };
}

/** Both relative to the vault, with `/`. */
export interface TemplateFolders {
  readonly dir: string;
  readonly promptsDir: string;
}

/** The keys by the provider and the address each was entered for. */
export type SettingsKeys = Readonly<Record<string, string>>;

/** The main process's part: the connection with its keys, and the switches of the tools. */
export interface MainAppSettings {
  /** SDK 1.278. The profile in force: that of the running turn, else the default one. */
  readonly profile?: ProfileInForce;
  /** SDK 1.278. All profiles, in the order they were made; `default` is the id of one. */
  readonly allProfiles?: { readonly default: string; readonly all: readonly ProfileSettings[] };
  readonly llm: {
    readonly enabled: boolean;
    readonly provider: string;
    readonly baseUrl: string;
    readonly apiKeys: SettingsKeys;
    readonly model: string | null;
    /** Of one reply, in tokens; null = Drey's default. */
    readonly maxOutputTokens: number | null;
    /** By model id, in tokens; a model without an entry takes its provider's default. */
    readonly contextWindows: Readonly<Record<string, number>>;
    /** *May read private folders* of this connection. */
    readonly mayReadPrivate: boolean;
    /** SDK 1.273 (ADR-0211). The name of a model a plugin brings; `provider` is `plugin:<source>` then, and `baseUrl` is empty. */
    readonly modelName?: string;
    /** SDK 1.273. The use of a plugin's model stays on this computer. */
    readonly local?: true;
  };
  /** SDK 1.245. The name the owner chose for Pia, also while a companion answers; empty: none. */
  readonly assistant: {
    readonly name: string;
    /** SDK 1.280. Whether Pia says by herself what a plugin lists as waiting or broken. Absent: she does. */
    readonly speaksUp?: boolean;
  };
  readonly templates: TemplateFolders;
  /** The folder of the daily notes, relative to the vault. */
  readonly daily: { readonly dir: string };
  /** The vaults whose links, when nothing in them matches, are looked up in the other vaults. */
  readonly vault: { readonly linkFallbackVaults: readonly string[] };
  readonly tools: {
    readonly vault: { readonly write: 'off' | 'confirm' | 'auto' };
    readonly tasks: { readonly enabled: boolean };
    readonly templates: { readonly enabled: boolean; readonly write: 'confirm' | 'auto' };
    readonly webFetch: { readonly enabled: boolean };
    readonly webSearch: WebSearchSettings;
    readonly servers: readonly { readonly enabled: boolean }[];
  };
}

export interface WebSearchSettings {
  readonly enabled: boolean;
  readonly provider: 'duckduckgo' | 'brave' | 'tavily' | 'searxng';
  readonly apiKeys: SettingsKeys;
  /** Of a SearXNG instance. */
  readonly baseUrl: string;
}
