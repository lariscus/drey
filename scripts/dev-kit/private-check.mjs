/** What must not leave this machine with a kit: Crew, the project's own papers and scripts, and the paths of this machine. */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { tarEntries } from '../tar-entries.mjs';

/** Everything a kit may hold. A file elsewhere is there by mistake. */
const PLACES = /^(?:README\.md|use-drey\.mjs|LICENSE|packages\/drey-[\w.-]+\.tgz|docs\/(?:authoring\/)?[\w-]+\.md|(?:example|starter)\/.+|app\/(?:package\.json|LICENSE|THIRD-PARTY-NOTICES\.md|(?:dist|dist-electron|node_modules|build)\/.+))$/;
const PACKAGE_PLACES = /^package\/(?:package\.json|LICENSE|dist\/.+|[\w./-]+\.(?:css|md|mjs|json))$/;
/** Even there: Crew's code and texts, papers for the people and agents who work on Drey, specs. */
const NEVER = /(?:^|\/)(?:plugins\/tickets|packages\/tickets-engine|mission-control|specs|\.claude|\.git|\.env[^/]*|roadmap[^/]*|CLAUDE\.md|AGENTS\.md)(?:\/|$)|\/dist-electron\/.*\.spec\.js$/i;

/** The home of a container's user: the same on every Linux, so it tells of no machine, and texts hold it by chance (`src/root`). */
const EVERYWHERE = '/root';

/** Every form a path takes in text: as it is, with forward slashes, and escaped in JSON or source code. */
export function spellings(folder) {
  const windows = folder.replaceAll('/', '\\');
  return [...new Set([windows, windows.replaceAll('\\', '/'), windows.replaceAll('\\', '\\\\')])].map((text) => text.toLowerCase());
}

/** The files for agents that are for whoever begins a plugin. */
const FOR_THE_READER = ['example/AGENTS.md', 'starter/AGENTS.md'];

/** The problems of one file, in words. */
export function problemsOf(name, data, machinePaths, places = PLACES) {
  const problems = !places.test(name) || (NEVER.test(name) && !FOR_THE_READER.includes(name)) ? [`${name} does not belong into a kit`] : [];
  const text = data.toString('latin1').toLowerCase();
  const found = machinePaths.find((folder) => text.includes(folder));
  return found === undefined ? problems : [...problems, `${name} names a folder of this machine: ${found}`];
}

/** Checks the files below `kit`, and those inside its packages. `folders` are the machine's own. */
export function privateProblems(kit, files, folders) {
  const machinePaths = folders.filter((folder) => folder !== EVERYWHERE).flatMap(spellings).map((folder) => Buffer.from(folder, 'utf8').toString('latin1'));
  return files.flatMap((file) => {
    const data = readFileSync(path.join(kit, file));
    const own = problemsOf(file, data, machinePaths);
    if (!file.endsWith('.tgz')) return own;
    const inside = [...tarEntries(gunzipSync(data))].flatMap((entry) => problemsOf(entry.name, entry.data, machinePaths, PACKAGE_PLACES));
    return [...own, ...inside.map((problem) => `${file}: ${problem}`)];
  });
}
