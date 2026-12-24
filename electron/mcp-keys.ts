/** Changes to the keys of Drey's MCP server (`McpConfig.keys`), which only main makes. */
import type { McpKey } from '../shared/app-config';
import { mcpKeyName, mcpKeyNameProblem } from '../shared/config/mcp-keys';
import type { McpKeyChange } from '../shared/ipc-api';
import type { AppConfigStore } from './app-config';
import { newAccessKey } from './mcp';

const store = (appConfig: AppConfigStore, keys: McpKey[]): void => {
  appConfig.patch({ mcp: { ...appConfig.get().mcp, keys } });
};

/** Adds, renews or removes one key. A key is made only where it can be stored encrypted. */
export function changeMcpKey(appConfig: AppConfigStore, { op, name }: McpKeyChange): void {
  const { keys } = appConfig.get().mcp;
  if (op === 'remove') {
    store(appConfig, keys.filter((entry) => entry.name !== name));
    return;
  }
  if (!appConfig.canSealSecrets) {
    throw new Error('This computer cannot store a key encrypted.');
  }
  if (op === 'renew') {
    store(appConfig, keys.map((entry) => (entry.name === name ? { name, key: newAccessKey(), lastUsed: null } : entry)));
    return;
  }
  const added = mcpKeyName(name);
  const problem = mcpKeyNameProblem(added, keys);
  if (problem !== null) {
    throw new Error(`No key with this name can be added: ${problem}.`);
  }
  store(appConfig, [...keys, { name: added, key: newAccessKey(), lastUsed: null }]);
}

const dayOf = (now: Date): string =>
  `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

/** Notes that a program came in with its key: the day alone, so the settings are written once a day per key at most. */
export function noteMcpKeyUse(appConfig: AppConfigStore, name: string, now: Date = new Date()): void {
  const { keys } = appConfig.get().mcp;
  const day = dayOf(now);
  if (keys.every((entry) => entry.name !== name || entry.lastUsed === day)) {
    return;
  }
  try {
    store(appConfig, keys.map((entry) => (entry.name === name ? { ...entry, lastUsed: day } : entry)));
  } catch {
    // The day stays in memory; the program's request does not fail over it.
  }
}
