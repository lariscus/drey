/** Builds what the plugin in `pluginDir` runs in Drey Service into `<pluginOut>/service/`; a plugin without such a part gets nothing. */
export function buildPluginService(repoRoot: string, pluginDir: string, pluginOut: string): Promise<void>;
