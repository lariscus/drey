/**
 * Which projects a change can break: those whose program holds one of the files, named by the project itself or
 * reached from one it names. Read from the import graph of `test:affected`, which takes in rather too much than too
 * little; a file it knows nothing of (a configuration, a deleted file, `package.json`) asks for every project.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { homesByProject } from './lint-plan.mjs';
import { buildImportGraph, SOURCE_ROOTS } from './test-affected-graph.mjs';

/** Files no program reads and no import leads to: they cannot change a type. */
const NO_TYPES = /\.(?:md|css|html|svg|png|mjs|cjs|txt|yml|ps1|sh)$/;

/** The files and everything that imports them, at any distance. */
export function reachedBy(files, importersOf) {
  const seen = new Set(files);
  const queue = [...files];
  while (queue.length > 0) {
    for (const importer of importersOf(queue.pop())) {
      if (!seen.has(importer)) {
        seen.add(importer);
        queue.push(importer);
      }
    }
  }
  return seen;
}

export function projectsReaching({ ts, root, projects, files }) {
  const asked = files.filter((file) => !NO_TYPES.test(file));
  if (asked.length === 0) return [];
  const named = homesByProject(ts, root, projects);
  const graph = buildImportGraph(root, [...SOURCE_ROOTS, 'e2e']);
  const known = new Set([...graph.files, ...[...named.values()].flatMap((own) => [...own])]);
  const global = (file) => file.endsWith('.d.ts') || !known.has(file) || !existsSync(path.join(root, file));
  if (asked.some(global)) return projects;
  const reached = reachedBy(asked, graph.importersOf);
  return projects.filter((project) => [...reached].some((file) => named.get(project).has(file)));
}
