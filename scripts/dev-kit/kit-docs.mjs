/**
 * The guide for plugin authors as the kit carries it. Drey's own guide in `plugins/` is written for a plugin inside
 * Drey's repository, so the kit's has a tutorial of its own (`guide/TUTORIAL.md`), the sections about folder, imports and
 * tests from `guide/AUTHORING-sections.md`, and a link that leads out of the guide becomes plain text.
 */
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { iconNames } from './icon-names.mjs';

/** The guide's files, relative to `plugins/`. */
const guideFiles = (plugins) => ['AUTHORING.md', 'TUTORIAL.md', ...readdirSync(path.join(plugins, 'authoring')).sort().map((file) => `authoring/${file}`)];

/** Said under the title of every page but the tutorial. */
export const WHERE_PATHS_LEAD =
  'In this kit: `shared/plugin-api/` is the package `@drey/plugin-sdk` in `node_modules/@drey/plugin-sdk/`. Other paths such as `plugins/<name>/`, `src/`, `docs/` or `packages/` name files of Drey\'s own source code, which the kit does not carry. Your plugin\'s folder is `plugin/`.';

/** Sentences of the guide that hold only inside Drey's repository: [file, as it stands there, as the kit says it]. */
export const SENTENCES = [
  ['authoring/ui.md', 'The names are the keys of `ICONS` in `src/app/icons/icon.ts`.', 'The names are listed in [icons.md](icons.md).'],
  ['AUTHORING.md', '- When you change the SDK, raise the number, add a line to the list and write `SDK <major>.<minor>` into the member\'s comment. `versions.spec.ts` fails when the number and the newest mark differ. After a new major, raise `requires.sdk` of every plugin in this repository; `plugin-requirements.spec.ts` names one that was missed.\n', ''],
  ['AUTHORING.md', 'a small `shared/message-keys.d.ts` adds the keys of your plugin to that type (copy the one of `plugins/tasks/`)', 'a small file adds the keys of your plugin to that type (`plugin/shared/keys.ts` of the example)'],
  ['AUTHORING.md', '- `test-support/look/literal-guard.spec.ts` fails on a literal text in a guarded folder. A new file outside of them joins with `// i18n: catalog` in its first lines. `i18n-ignore` in a comment exempts one line, for a product name.\n', ''],
];

/** `text` of `file` with only the links kept that stay inside `files` or lead to a web page. */
export function linksInside(text, file, files) {
  return text.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (link, label, target) => {
    if (/^(?:https?:|#)/.test(target)) return link;
    const at = path.posix.normalize(path.posix.join(path.posix.dirname(file), target.split('#')[0]));
    return files.includes(at) ? link : label;
  });
}

/** The `## ` sections of a page by their heading, each with its heading line. */
const sectionsOf = (text) => new Map(text.split(/^(?=## )/m).filter((part) => part.startsWith('## ')).map((part) => [part.slice(0, part.indexOf('\n')), part]));

/** `page` with every section of `own` in place of the one of the same heading. Throws when the page has none. */
export function replaceSections(page, own) {
  let result = page;
  const there = sectionsOf(page);
  for (const [heading, section] of sectionsOf(own)) {
    const old = there.get(heading);
    if (old === undefined) throw new Error(`the guide has no section "${heading}" any more: correct scripts/dev-kit/guide/AUTHORING-sections.md`);
    result = result.replace(old, () => `${section.trimEnd()}\n\n`);
  }
  return `${result.trimEnd()}\n`;
}

function inOwnRepository(text, file, own) {
  let page = text;
  for (const [of, before, after] of SENTENCES) {
    if (of !== file) continue;
    if (!page.includes(before)) throw new Error(`plugins/${file} no longer says "${before.slice(0, 60)}...": correct SENTENCES in scripts/dev-kit/kit-docs.mjs`);
    page = page.replace(before, () => after);
  }
  if (file === 'AUTHORING.md') page = replaceSections(page, own);
  return page.replace(/^(# .*\n)/, (title) => `${title}\n${WHERE_PATHS_LEAD}\n`);
}

const textOf = (file) => readFileSync(file, 'utf8').replaceAll('\r\n', '\n');

/** The page the build's warning about an unknown icon points to; only the kit has it. */
const ICONS_PAGE = 'authoring/icons.md';

const iconsPage = (repoRoot) => `# Icon names

${WHERE_PATHS_LEAD}

What \`api.ui.icon(name)\` draws and what \`icon:\` takes, in this Drey.

${[...iconNames(repoRoot)].sort().map((name) => `- \`${name}\``).join('\n')}
`;

/** The pages of the kit's guide: name to text. */
export function guidePages(repoRoot) {
  const plugins = path.join(repoRoot, 'plugins');
  const guide = path.join(repoRoot, 'scripts/dev-kit/guide');
  const files = [...guideFiles(plugins), ICONS_PAGE];
  const own = textOf(path.join(guide, 'AUTHORING-sections.md'));
  const page = (file) => (file === 'TUTORIAL.md' ? textOf(path.join(guide, file)) : inOwnRepository(textOf(path.join(plugins, file)), file, own));
  return new Map(files.map((file) => [file, file === ICONS_PAGE ? iconsPage(repoRoot) : linksInside(page(file), file, files)]));
}

export function writeDocs(repoRoot, into) {
  mkdirSync(path.join(into, 'authoring'), { recursive: true });
  for (const [file, text] of guidePages(repoRoot)) writeFileSync(path.join(into, file), text);
}
