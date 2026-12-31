/**
 * `electron/plugin-host` — the main-process plugin host (ADR-0044).
 *
 * This barrel is the module's only public surface; internal files import
 * their siblings directly. The boundary is ESLint-enforced
 * (`eslint.config.mjs`).
 */
export { PluginHost, type PluginHostDeps } from './plugin-host';
export { PluginDialogs } from './plugin-dialogs';
export { ManagedVaults } from './managed-vaults';
export { DocumentRoutes } from './document-routes';
export { AskedInstalls } from './asked-installs';
export { MAX_ARCHIVE_BYTES } from './plugin-archive';
export { installedManifest } from './installed-manifest';
export { PluginInstaller, type PluginInstallerDeps } from './plugin-installer';
export {
  discoverPlugins,
  isSafeEntryPath,
  pluginIdPattern,
  type DiscoveredPlugin,
  type DiscoveryInput,
} from './plugin-discovery';
export { PluginConfigStore } from './plugin-config-store';
export { DREY_TOOL_NAMES } from './drey-tool-names';
export { judgeRead, type JudgeReadDeps } from './judge-read';
export { assistantVaultOptions, buildLlmContext } from './plugin-context';
/** For the owner's own versions (`electron/own-versions/`). */
export { copyPackage, installKept } from './kept-package';
export { readPackage, unpackInto } from './plugin-package';
export { hostVersions, pluginsStoppedBy, unmetRequirement, type HostVersions } from './plugin-requirements';
export { filesOfPackage, writeFileList } from './plugin-data';
export { settleExchanges } from './plugin-exchange';
