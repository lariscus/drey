/**
 * Minimal ambient view of the preload bridge for E2E `page.evaluate`
 * callbacks. This is intentionally a hand-written subset -- only the
 * members the tests touch -- so the E2E project stays decoupled from the
 * renderer's own `Window` augmentation in `src/`. Widen as tests grow.
 */
interface E2eSpellcheckConfig {
  personalWords: string[];
  languageWords: Record<string, string[]>;
}

interface DreyApiForE2E {
  listSkills(): Promise<Array<{ name: string; body: string }>>;
  getAppInfo(): Promise<{
    appVersion: string;
    electronVersion: string;
    nodeVersion: string;
    chromeVersion: string;
    platform: string;
  }>;
  getActiveVault(): Promise<string | null>;
  listVaults(): Promise<
    Array<{ id: string; name: string; path: string; exists: boolean; active: boolean; kind?: 'main' | 'repository' | 'reference' }>
  >;
  writeVaultFile(relativePath: string, content: string, vaultId?: string): Promise<number>;
  addWorkspaceSource(id: string, folder?: string, readOnly?: boolean): Promise<unknown>;
  setWorkspaceSourceReadOnly(id: string, name: string, readOnly: boolean): Promise<unknown>;
  switchWorkspace(id: string): Promise<void>;
  setNotesFolder(folder: string | null): Promise<unknown>;
  updateWorkspace(id: string, patch: { icon?: string; color?: string; purpose?: string; docsFolder?: string; piaChange?: { op: 'default'; state: 'open' | 'ask' | 'none' | 'local' } | { op: 'set'; list: 'sources' | 'folders'; key: string; state: 'open' | 'ask' | 'none' | 'local' } }): Promise<unknown>;
  getWorkspaces(): Promise<{
    activeId: string | null;
    newWorkspacesIn: string;
    workspaces: Array<{ id: string; name: string; mainFolder: string; purpose: string; definitionIn: string; icon: string; definitionFile: string }>;
  }>;
  createWorkspace(request: { name: string; color?: string; icon?: string; mainFolder?: string; existingFolder?: boolean; url?: string; clones?: { url: string; folder: string; branch?: string }[]; newRepositories?: string[]; folders: string[]; folderBranches?: Record<string, string>; readOnlyFolders: string[] }): Promise<unknown>;
  removeVault(vaultId: string): Promise<void>;
  addVault(): Promise<{ id: string; name: string; path: string } | null>;
  getConfig(): Promise<{
    appearance: { accent: string };
    daily: { dir: string };
    spellcheck: E2eSpellcheckConfig;
  }>;
  changeConfig(change: { fields: { keybindings?: { capture: string | null } } }): Promise<unknown>;
  saveVaultAsset(
    bytes: Uint8Array,
    ext: string,
    noteRelPath: string,
    vaultId?: string,
    preferredName?: string,
  ): Promise<string>;
  listVaultFiles(): Promise<
    Array<{ name: string; relativePath: string; type: 'file' | 'directory' }>
  >;
  checkSpelling(words: string[], language?: string): Promise<{ language: string; misspelled: string[] }>;
  suggestSpelling(word: string, language?: string): Promise<string[]>;
  addSpellWord(word: string, target: 'language' | 'personal', language?: string): Promise<{
    spellcheck: E2eSpellcheckConfig;
  }>;
  pickPluginPackage(): Promise<string | null>;
  installPluginPackage(zipPath: string): Promise<Record<string, unknown>>;
  uninstallPlugin(pluginId: string): Promise<Record<string, unknown>>;
  listAgentPlugins(): Promise<readonly unknown[]>;
  listMemory(): Promise<readonly { readonly about: string; readonly lines: readonly { readonly text: string }[] }[]>;
  lookForOfferedPlugins(): Promise<void>;
  listPlugins(): Promise<
    Array<{
      id: string;
      name: string;
      version: string;
      status: 'active' | 'incompatible' | 'failed' | 'disabled';
      error?: string;
      rendererUrl?: string;
      builtin: boolean;
    }>
  >;
  invokePlugin(pluginId: string, method: string, payload?: unknown): Promise<unknown>;
  /**
   * req-878: a turn on a responder in main. Since req-945 the Assistant's ask is built from the turn's own fields — the
   * note main admits (`note`: path and vault; main reads the file), the turn's vaults (every vault of the workspace in front), the Web chip; `extra` is
   * no longer read.
   */
  conversationTurn(
    responderId: string,
    turn: { turnId: string; conversation: { id: string | null }; text: string; note?: { path: string; vaultId?: string; text?: string }; vaults?: readonly string[]; web?: boolean; extra?: unknown },
    caller?: string,
  ): Promise<{ text: string; error?: string; cancelled?: boolean; detail?: unknown; declined?: string; afterWrite?: string }>;
}

interface Window {
  dreyApi: DreyApiForE2E;
}
