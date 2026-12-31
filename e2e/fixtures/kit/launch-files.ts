import * as fs from 'node:fs';
import * as path from 'node:path';
import { pluginsOffByDefault } from '../plugins-off';

/** Files as the fixtures take them: relative path to content. */
export type Files = Readonly<Record<string, string | Buffer>>;

export function writeFiles(folder: string, files: Files): void {
  for (const [relativePath, content] of Object.entries(files)) {
    const target = path.join(folder, relativePath);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }
}

/** Creates the extra vaults beside the seeded one and registers them all (`vault-config.json`); the seeded one stays active. */
export function registerVaults(userDataDir: string, vaultDir: string, extraVaults: Readonly<Record<string, Files>>, outputDir: string): void {
  const extraNames = Object.keys(extraVaults);
  const vaults = [{ id: 'v-main', name: extraNames.length === 0 ? path.basename(vaultDir) : 'main', path: vaultDir }];
  for (const name of extraNames) {
    const dir = path.join(outputDir, `vault-${name}`);
    writeFiles(dir, extraVaults[name]);
    vaults.push({ id: `v-${name}`, name, path: dir });
  }
  fs.writeFileSync(path.join(userDataDir, 'vault-config.json'), JSON.stringify({ version: 2, vaults, activeVaultId: 'v-main' }, null, 2));
}

/**
 * User-installed plugins land in the app-level discovery root (`<userData>/plugins/<id>/`, ADR-0044): from the app's
 * point of view they are a real install.
 */
export function installPlugins(userDataDir: string, plugins: Readonly<Record<string, Files>>): void {
  for (const [pluginId, files] of Object.entries(plugins)) {
    writeFiles(path.join(userDataDir, 'plugins', pluginId), files);
  }
}

export function writeAppConfig(userDataDir: string, appConfig: Readonly<Record<string, unknown>>): void {
  const seeded = { ...appConfig, plugins: pluginsOffByDefault(appConfig['plugins']) };
  fs.writeFileSync(path.join(userDataDir, 'app-config.json'), JSON.stringify(seeded, null, 2));
}
