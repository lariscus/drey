/**
 * Drey's own service entry: the shell, with the parts Drey brings itself (none yet) and those of plugins (`--part`).
 * A file of its own because it asks for its place: a plugin that bundles the shell's code must not run this.
 */
import * as path from 'node:path';
import { startServiceProgram } from './service-main';

/** The source tree, or the compiled `dist-electron`. */
const build = path.resolve(__dirname, '..', '..', '..');

/** Drey's folder: the source tree, or the parent of `dist-electron`. */
function dreyFolder(root: string): string {
  return path.basename(root) === 'dist-electron' ? path.dirname(root) : root;
}

if (require.main === module) {
  const drey = dreyFolder(build);
  startServiceProgram({ entry: __filename, parts: [], build, versionFile: path.join(drey, 'package.json'), drey });
}
