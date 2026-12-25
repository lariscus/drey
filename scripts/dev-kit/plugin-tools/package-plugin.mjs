/**
 * Builds a plugin and packs it into the `.zip` that Drey installs (Settings, Panels and plugins, Install…).
 *
 *   node node_modules/@drey/plugin-tools/package-plugin.mjs <plugin folder>      writes dist/<id>-<version>.zip
 */
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { MAX_ARCHIVE_BYTES, MAX_UNCOMPRESSED_BYTES } from '../../../electron/plugin-host/plugin-archive';
import { buildPlugin, installedFiles } from './plugin-build.mjs';
import { runAsProgram } from './run-as-program.mjs';
import { isProgram, zipOf } from './zip-write.mjs';

/** Builds `plugin` and returns the path of its package. */
export async function packagePlugin(options) {
  const { id, version, out } = await buildPlugin(options);
  const entries = installedFiles(out).map(({ name, data, mode }) => ({ name, data, executable: isProgram(data, mode) }));
  const zip = zipOf(entries);
  const size = entries.reduce((total, { data }) => total + data.length, 0);
  if (zip.length > MAX_ARCHIVE_BYTES || size > MAX_UNCOMPRESSED_BYTES) {
    throw new Error(`Drey would refuse this package: it may have ${mb(MAX_ARCHIVE_BYTES)} MB packed and ${mb(MAX_UNCOMPRESSED_BYTES)} MB unpacked, and has ${mb(zip.length)} and ${mb(size)}.`);
  }
  const file = path.join(path.dirname(out), `${id}-${version.replace(/[^\w.-]+/g, '-')}.zip`);
  writeFileSync(file, zip);
  return file;
}

const mb = (bytes) => Math.ceil(bytes / 1024 / 1024);

await runAsProgram(import.meta.url, async ([plugin = '.']) => {
  const file = await packagePlugin({ plugin });
  return `packed ${file}\nInstall it in Drey: Settings, Panels and plugins, Install…, choose this file, restart.`;
});
