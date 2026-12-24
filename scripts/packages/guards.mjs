/** Rules about the packages that need no build, so that the ordinary suite can hold them (`guards.spec.mjs`). */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { importsOf, targetOf } from './consumers.mjs';

/** Product code of Crew that takes something no package carries, one line each. */
export function unmappedProduct(mapped) {
  return mapped.filter((site) => site.specifier === null && !site.test).map((site) => `${site.from}:${site.line} -> ${site.to}`);
}

/** Drey's inside, which the types of the SDK must not name. */
const NOT_FOR_THE_SDK = /^shared\/(?:ipc-api|app-config|config\/schema)\.ts$|^shared\/ipc\/|^packages\/|^plugins\/|^electron\/|^src\//;

/**
 * What the files of the SDK reach of it, directly or through what they import: each as the way there. An author of a
 * plugin needs every type on that way.
 */
export function sdkReaches(repoRoot) {
  const folder = 'shared/plugin-api';
  const from = new Map(readdirSync(path.join(repoRoot, folder)).filter((n) => n.endsWith('.ts') && !n.includes('.spec.')).map((name) => [`${folder}/${name}`, null]));
  const reached = [];
  for (const file of from.keys()) {
    if (NOT_FOR_THE_SDK.test(file)) {
      reached.push(wayTo(file, from));
      continue;
    }
    for (const { specifier } of importsOf(file, readFileSync(path.join(repoRoot, file), 'utf8'))) {
      const to = targetOf(repoRoot, file, specifier);
      if (to !== null && to.endsWith('.ts') && !from.has(to)) from.set(to, file);
    }
  }
  return reached;
}

function wayTo(file, from) {
  const way = [];
  for (let at = file; at !== null; at = from.get(at)) way.unshift(at);
  return way.join(' -> ');
}
