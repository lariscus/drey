/**
 * Builds a plugin that lies in a repository of its own into the folder Drey loads, and refuses what Drey would refuse.
 *
 *   node node_modules/@drey/plugin-tools/build-plugin.mjs <plugin folder> [--out <folder>]      default: dist/<id> beside the plugin folder
 */
import { buildPlugin } from './plugin-build.mjs';
import { runAsProgram } from './run-as-program.mjs';

export { buildPlugin };

await runAsProgram(import.meta.url, async ([plugin = '.', option, given]) => {
  const { id, out } = await buildPlugin({ plugin, ...(option === '--out' && given ? { out: given } : {}) });
  return `built ${id} into ${out}`;
});
