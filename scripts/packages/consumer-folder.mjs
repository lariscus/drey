/**
 * A consumer in another place: a temporary folder outside the repository with the four archives unpacked where npm would
 * put them. Everything from npm is found one folder up, through a link to the repository's `node_modules`; nothing is
 * installed.
 *
 *   <temp>/node_modules            -> the repository's (junction)
 *   <temp>/consumer/node_modules/@drey/<package>/
 *   <temp>/consumer/               the sample
 */
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { tarEntries } from '../tar-entries.mjs';
import { PACKAGES } from './layout.mjs';

export function makeConsumer(repoRoot, archiveDir) {
  const temp = realpathSync(mkdtempSync(path.join(tmpdir(), 'drey-packages-')));
  const consumer = path.join(temp, 'consumer');
  const installed = path.join(temp, 'node_modules');
  symlinkSync(realpathSync(path.join(repoRoot, 'node_modules')), installed, 'junction');
  for (const { name, dir } of PACKAGES) unpack(archiveOf(archiveDir, dir), path.join(consumer, 'node_modules', name));
  cpSync(path.join(repoRoot, 'scripts/packages/sample'), consumer, { recursive: true });
  cpSync(path.join(repoRoot, 'plugins/sample/plugin.json'), path.join(consumer, 'plugin.json'));
  const remove = () => {
    unlinkSync(installed); // the link first: nothing may walk through it into the repository
    rmSync(temp, { recursive: true, force: true });
  };
  return { folder: consumer, remove };
}

const archiveOf = (archiveDir, dir) => path.join(archiveDir, readdirSync(archiveDir).find((file) => file.startsWith(`drey-${dir}-`) && file.endsWith('.tgz')));

/** npm puts every file below `package/`. */
function unpack(archive, target) {
  for (const { name, data } of tarEntries(gunzipSync(readFileSync(archive)))) {
    const file = path.join(target, name.replace(/^package\//, ''));
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, data);
  }
}
