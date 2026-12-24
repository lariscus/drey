/**
 * What one changed path means for the scoped e2e gate (req-997), pure: a path in, one effect out.
 * `e2e-scope.mjs` combines the effects of a change with the block table (`e2e-blocks.mjs`) and the import graph.
 *
 * Effects: `inert` (cannot change what a Playwright run sees), `core` (reaches every block: run the core
 * specs, `CORE_SPECS` in `e2e-blocks.mjs`), `blocks` (these blocks; `reach` also adds the blocks of every file that imports it), `spec` (an e2e
 * spec file: it runs itself) and `helper` (an e2e helper: the specs that import it run). A path no rule
 * names runs the core specs, never nothing.
 */

const CHAT_UI = ['base', 'plugin:assistant', 'plugin:tickets'];
const CREW = ['crew', 'plugin:tickets'];
const CREW_AND_ASSISTANT = ['crew', 'plugin:tickets', 'plugin:assistant'];

/** Paths that cannot change a Playwright run: documentation, agent and editor configuration, the unit-test and landing tooling. */
const INERT = [
  /^(docs|specs|test-support|\.claude|\.opencode|\.github|\.vscode|\.gemini|\.cursor|scripts\/perf|scripts\/packages|scripts\/dev-kit)\//,
  /^(opencode\.json|LICENSE|\.gitignore|\.gitattributes|\.editorconfig|\.prettierrc|\.ignore|env\.ps1|dev\.ps1|electron-builder\.yml)$/,
  /^(eslint\.config\.mjs|eslint\.size-baseline\.mjs|vitest\.[a-z]+\.config\.mts|tsconfig\.spec\.json)$/,
  /^scripts\/(test[-.][^/]*|lint[-.][^/]*|typecheck[-.][^/]*|side-by-side[-.][^/]*|land-block[^/]*|assign-ids[^/]*|check-cycles[^/]*|cycles-baseline\.json|gen-[^/]*|skip-baseline\.json)$/,
  /^scripts\/(real-dk-[^/]*|opt-in-specs[^/]*|changed-files\.mjs|operator\.mjs|make-icon\.mjs|verify-pack\.mjs|(build|check)-packages\.mjs|(build|check)-dev-kit\.mjs|eslint-[^/]*)$/,
  /^scripts\/(zip-entries\.mjs|clean\.mjs|dev-electron\.mjs|generate-licenses\.mjs)$/,
  /^e2e\/baseline\.json$/,
  // The pictures of the handbook and the website: no run of the suite executes them.
  /^e2e\/shots\//,
  /\.d\.ts$/,
];

/** Paths whose change reaches every block. Checked after the inert ones; anything matched by no rule lands here too. */
const EVERY_BLOCK = [
  [/^src\/styles\.css$/, 'the base stylesheet: plugins use its custom properties and class names'],
  [/^shared\//, 'shared code: plugins import more of it than the SDK'],
  [/^electron\//, 'the main process'],
  [/^(playwright\.config\.ts|tsconfig\.e2e\.json|package\.json|package-lock\.json)$/, 'the e2e or build configuration'],
  [/^scripts\/e2e-/, 'the e2e gate itself'],
  [/^e2e\/global-(setup|teardown)\.ts$/, 'the suite setup'],
];

/** Paths that name blocks, first match wins. */
const BLOCKS = [
  [/^src\/app\/(conversation|transcript)\//, CHAT_UI, true],
  [/^src\/app\//, ['base'], true],
  [/^libs\//, ['base'], true],
  [/^docs\/manual\//, ['base'], false],
  [/^packages\/(workspace|companion)\//, CREW_AND_ASSISTANT, true],
  [/^(packages|apps)\//, CREW, true],
];

const UNIT_SPEC = /\.spec\.(ts|mts|mjs)$/;

/** A unit spec (any `*.spec.*` outside the Playwright specs), which no Playwright run executes. */
export function isUnitSpec(file) {
  return UNIT_SPEC.test(file) && !isPlaywrightSpec(file);
}

/** A Playwright spec of a normal run: `e2e/**.spec.ts`, not under `fixtures/`. */
export function isPlaywrightSpec(file) {
  return /^e2e\/.+\.spec\.ts$/.test(file) && !/^e2e\/fixtures\//.test(file);
}

/** The effect of a Markdown file: shipped text in a plugin or package, the in-app manual, else none. */
function markdownEffect(file) {
  const plugin = /^plugins\/([^/]+)\//.exec(file)?.[1];
  if (plugin) return { kind: 'blocks', blocks: [`plugin:${plugin}`], reach: false };
  if (/^packages\//.test(file)) return { kind: 'blocks', blocks: CREW, reach: false };
  if (/^docs\/manual\//.test(file)) return { kind: 'blocks', blocks: ['base'], reach: false };
  return { kind: 'inert' };
}

/** `{ kind, blocks?, reach?, why? }` for one changed path (forward slashes, repo-relative). */
export function effectOf(file) {
  if (/\.md$/i.test(file)) return markdownEffect(file);
  if (isUnitSpec(file) || INERT.some((re) => re.test(file))) return { kind: 'inert' };
  const every = EVERY_BLOCK.find(([re]) => re.test(file));
  if (every) return { kind: 'core', why: every[1] };
  if (isPlaywrightSpec(file)) return { kind: 'spec' };
  if (/^e2e\//.test(file)) return { kind: 'helper' };
  const plugin = /^plugins\/([^/]+)\//.exec(file)?.[1];
  if (plugin) return { kind: 'blocks', blocks: [`plugin:${plugin}`], reach: false };
  const hit = BLOCKS.find(([re]) => re.test(file));
  if (hit) return { kind: 'blocks', blocks: hit[1], reach: hit[2] };
  return { kind: 'core', why: 'no rule names this path' };
}

/**
 * The blocks of a file that imports a changed one: its own blocks, or `null` when it reaches every block. The
 * renderer's entry files (`src/main.ts`, which imports all of `src/app/`) are base; a lib adds nothing of its own,
 * its importers say who runs it (`libs/mission-ui` is Mission Control's, not the base window's).
 */
export function importerBlocks(file) {
  if (/^src\/[^/]+$/.test(file)) return ['base'];
  if (/^libs\//.test(file)) return [];
  const effect = effectOf(file);
  if (effect.kind === 'core') return null;
  return effect.kind === 'blocks' ? effect.blocks : [];
}
