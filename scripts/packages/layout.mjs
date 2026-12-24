/**
 * Which package a source file of Drey belongs to and what it is called there. Every file has exactly one owner:
 * a file that two packages carried would be two modules at run time, with two registries and two error classes.
 * Pure: paths in (repo-relative, forward slashes), names out.
 */

/** The four packages, in the order they are built and listed. */
export const PACKAGES = [
  { name: '@drey/plugin-sdk', dir: 'plugin-sdk', about: 'The interface between Drey and a plugin: the types of both entries and the manifest check.' },
  { name: '@drey/kernel', dir: 'kernel', about: 'Rules, formats and helpers that Drey and a plugin must apply alike: workspaces, note history, access, tools for notes, texts.' },
  { name: '@drey/companion', dir: 'companion', about: 'Memory, consent and catch-up of the companion, without Drey, Electron or Node.' },
  { name: '@drey/ui', dir: 'ui', about: 'The Markdown surface, the cards and the design tokens.' },
];

/** First match wins. `as` is what the prefix is called inside the package. */
const OWNERS = [
  { prefix: 'shared/plugin-api/', pkg: '@drey/plugin-sdk', as: '' },
  { prefix: 'shared/', pkg: '@drey/kernel', as: '' },
  { prefix: 'packages/workspace/src/', pkg: '@drey/kernel', as: 'workspace/' },
  { prefix: 'packages/drey-service/src/', pkg: '@drey/kernel', as: 'drey-service/' },
  { prefix: 'packages/web-tools/src/', pkg: '@drey/kernel', as: 'web-tools/' },
  { prefix: 'packages/code-facts/src/', pkg: '@drey/kernel', as: 'code-facts/' },
  { prefix: 'packages/companion/src/', pkg: '@drey/companion', as: '' },
  { prefix: 'libs/markdown-surface/src/', pkg: '@drey/ui', as: 'markdown-surface/' },
  { prefix: 'libs/cards/src/', pkg: '@drey/ui', as: 'cards/' },
];

/** Files outside those folders that only a `testing` entry carries. */
const TESTING_OWNERS = [
  { prefix: 'test-support/plugin-host/plugin-api.ts', pkg: '@drey/ui' },
  { prefix: 'test-support/', pkg: '@drey/kernel' },
  { prefix: 'libs/board-surface/src/', pkg: '@drey/ui' },
  { prefix: 'src/app/settings/', pkg: '@drey/ui' },
  { prefix: 'src/app/states/', pkg: '@drey/ui' },
];

/** The package that carries `file`, or null for a file no package may carry. */
export function ownerOf(file) {
  return (OWNERS.find((o) => file.startsWith(o.prefix)) ?? TESTING_OWNERS.find((o) => file.startsWith(o.prefix)))?.pkg ?? null;
}

/** The package of a file that product code may import; the testing-only places have none. */
export function productOwnerOf(file) {
  return OWNERS.find((o) => file.startsWith(o.prefix))?.pkg ?? null;
}

/** `shared/llm/index.ts` -> `llm`; the package's own barrel is the empty string. */
export function subpathOf(file) {
  const owner = OWNERS.find((o) => file.startsWith(o.prefix));
  const inside = owner ? owner.as + file.slice(owner.prefix.length) : file;
  return inside.replace(/\.ts$/, '').replace(/(^|\/)index$/, '');
}

/** What a consumer writes for an entry. */
export function specifierOf(file) {
  return [ownerOf(file), subpathOf(file)].filter(Boolean).join('/');
}

/** What another of the four packages writes for a file that is no entry: named so that nobody mistakes it for one. */
export function internalSpecifierOf(file) {
  return `${ownerOf(file)}/internal/${file.replace(/\.(ts|json)$/, '')}`;
}

/** The built file of a source, relative to its package's folder. JSON becomes a module: Node imports no bare JSON. */
export function builtPath(file, kind) {
  const ext = kind === 'types' ? '.d.ts' : '.js';
  return `dist/${file.replace(/\.ts$/, '')}${ext}`;
}
