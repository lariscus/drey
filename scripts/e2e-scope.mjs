/**
 * The scoped e2e selection (req-997), pure: changed paths in, `{ whole, notNeeded, reason, blocks,
 * leftOut, specs, effects }` out. `e2e-gate.mjs` feeds it the git diff, the spec files on disk and the import
 * graph; `e2e-scope.spec.mjs` feeds fakes. Only `whole` (`--whole`, the release run) selects the whole suite.
 *
 * Per path (`e2e-scope-rules.mjs`): inert paths are skipped; a path that reaches every block adds the core specs
 * (`CORE_SPECS`); a block path adds its blocks, and for `src/app/`, `libs/`, `packages/` and `apps/` also the
 * blocks of every file that imports it, transitively (an importer in `electron/` or `shared/` adds the core
 * specs); a changed spec runs itself; a changed e2e helper reaches the specs that import it, transitively (none
 * found for a file the import graph cannot see, or one the Playwright config loads: the core specs too).
 *
 * Changed and named specs always run. Then each group (a block's rows in `e2e-blocks.mjs`, the specs a path
 * reaches through imports) is added whole, smallest first, while the run stays within `SPEC_LIMIT` files; a
 * group that does not fit is left out, named in the reason, and the core specs run instead.
 */
import { effectOf, importerBlocks, isPlaywrightSpec, isUnitSpec } from './e2e-scope-rules.mjs';
import { CORE_SPECS, SPEC_LIMIT, specsOfBlocks } from './e2e-blocks.mjs';

/** Every file that imports `file`, transitively, unit specs left out (they never run in Playwright). */
export function importersClosure(file, importersOf) {
  const seen = new Set();
  const queue = [file];
  while (queue.length) {
    for (const next of importersOf(queue.pop())) {
      if (seen.has(next) || isUnitSpec(next)) continue;
      seen.add(next);
      queue.push(next);
    }
  }
  return [...seen];
}

/** The effect of a product path whose importers count: `{ blocks, specs, core }`. */
function reachOf(file, blocks, ctx) {
  const out = { blocks: new Set(blocks), specs: new Set(), core: null };
  for (const importer of importersClosure(file, ctx.importersOf)) {
    if (ctx.configRoots.has(importer)) {
      out.core ??= `${file} is loaded by the Playwright config through ${importer}`;
    } else if (isPlaywrightSpec(importer)) {
      out.specs.add(importer);
    } else {
      const more = importerBlocks(importer);
      if (more === null) out.core ??= `${file} is imported by ${importer}, which reaches every block`;
      else for (const block of more) out.blocks.add(block);
    }
  }
  return out;
}

/** The specs an e2e helper reaches: `{ blocks, specs, core }`. */
function helperOf(file, ctx) {
  const seeds = file.endsWith('.ts') ? [file] : [file, ...ctx.mentionsOf(file)];
  const specs = new Set();
  let core = null;
  for (const seed of seeds) {
    if (isPlaywrightSpec(seed)) specs.add(seed);
    for (const importer of [seed, ...importersClosure(seed, ctx.importersOf)]) {
      if (ctx.configRoots.has(importer)) core ??= `${file} is loaded by the Playwright config through ${importer}`;
      if (isPlaywrightSpec(importer)) specs.add(importer);
    }
  }
  if (specs.size === 0 && !file.endsWith('.ts')) core ??= `${file}: no spec is found to use it`;
  return { blocks: new Set(), specs, core };
}

/** One path's contribution: `{ effect, blocks, specs, core }`; `core` says why the core specs are due. */
function contributionOf(file, ctx) {
  const effect = effectOf(file);
  const none = { effect: effect.kind, blocks: new Set(), specs: new Set(), core: null };
  if (effect.kind === 'inert') return none;
  if (effect.kind === 'core') return { ...none, core: `${file}: ${effect.why}` };
  if (effect.kind === 'spec') return { ...none, specs: new Set(ctx.specFiles.has(file) ? [file] : []) };
  if (effect.kind === 'helper') return { effect: effect.kind, ...helperOf(file, ctx) };
  if (effect.reach) return { effect: effect.kind, ...reachOf(file, effect.blocks, ctx) };
  return { ...none, blocks: new Set(effect.blocks) };
}

const sorted = (set) => [...set].sort();

/** `e2e[\\/]flow[\\/]x\.spec\.ts$`: Playwright reads each command-line filter as a RegExp on the absolute path. */
export function fileFilter(spec) {
  return `${spec.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replaceAll('/', '[\\\\/]')}$`;
}

/** What every path adds up to: the specs that run for sure, the groups that run if they fit, the core reasons. */
function gather(changed, ctx) {
  const out = { blocks: new Set(), direct: new Set(), groups: [], core: [], effects: [] };
  for (const file of changed) {
    const part = contributionOf(file, ctx);
    if (part.effect !== 'inert') out.effects.push({ file, effect: part.effect, blocks: sorted(part.blocks), specs: sorted(part.specs) });
    if (part.core) out.core.push(part.core);
    for (const block of part.blocks) out.blocks.add(block);
    if (part.effect === 'spec') for (const spec of part.specs) out.direct.add(spec);
    else if (part.specs.size) out.groups.push({ name: `specs that import ${file}`, specs: sorted(part.specs) });
  }
  return out;
}

/** `start` plus every group that keeps the run within `limit` files, smallest first: `{ specs, leftOut }`. */
function fitGroups(start, groups, limit) {
  const specs = new Set(start);
  const leftOut = [];
  for (const group of [...groups].sort((a, b) => a.specs.length - b.specs.length || a.name.localeCompare(b.name))) {
    const more = group.specs.filter((spec) => !specs.has(spec));
    if (more.length && specs.size + more.length > limit) leftOut.push(group);
    else for (const spec of more) specs.add(spec);
  }
  return { specs, leftOut };
}

/** `scoped: 18 of 165 spec files; blocks base; CORE added (...); left out, over 40 files: base (87)`. */
function reasonOf({ specs, leftOut }, found, total, limit) {
  const tooMany = leftOut.map((group) => `${group.name} (${group.specs.length})`).join(', ');
  const why = found.core.length ? `${found.core[0]}${found.core.length > 1 ? ` and ${found.core.length - 1} more` : ''}` : 'a group is left out';
  return [
    `scoped: ${specs.size} of ${total} spec files`,
    `blocks ${sorted(found.blocks).join(', ') || '(none)'}`,
    ...(found.core.length || leftOut.length ? [`CORE added (${why})`] : []),
    ...(leftOut.length ? [`left out, over ${limit} files: ${tooMany}`] : []),
  ].join('; ');
}

/**
 * `changed`: repo-relative paths. `specFiles`: every Playwright spec (`e2e/...`). `importersOf(file)`: direct
 * importers. `mentionsOf(file)`: e2e files naming a non-TypeScript helper. `configRoots`: the e2e files the
 * Playwright config loads. `table`: the block table; `core` and `limit` as `CORE_SPECS` and `SPEC_LIMIT`.
 * `whole`: the release run. `extra`: path parts that add specs.
 */
export function selectE2eScope({ changed, specFiles, importersOf = () => [], mentionsOf = () => [], configRoots = [], table, core = CORE_SPECS, limit = SPEC_LIMIT, whole = false, extra = [] }) {
  const all = sorted(new Set(specFiles));
  if (whole) return { whole: true, notNeeded: false, reason: '--whole: the release run', blocks: [], leftOut: [], specs: all, effects: [] };
  const ctx = { importersOf, mentionsOf, configRoots: new Set(configRoots), specFiles: new Set(all) };
  const found = gather(changed, ctx);
  for (const filter of extra) for (const spec of all) if (spec.includes(filter)) found.direct.add(spec);
  const onDisk = (specs) => specs.filter((spec) => ctx.specFiles.has(spec));
  const blockGroups = sorted(found.blocks).map((block) => ({ name: block, specs: onDisk(specsOfBlocks([block], table)) }));
  const groups = [...found.groups, ...blockGroups];
  let pick = fitGroups(found.direct, groups, limit);
  if (found.core.length || pick.leftOut.length) pick = fitGroups([...found.direct, ...onDisk(core.map((file) => `e2e/${file}`))], groups, limit);
  const out = { whole: false, notNeeded: false, blocks: sorted(found.blocks), leftOut: pick.leftOut.map((group) => group.name), specs: sorted(pick.specs), effects: found.effects };
  if (pick.specs.size === 0) return { ...out, notNeeded: true, reason: `not needed: ${changed.length} changed path(s), none reaches a spec` };
  return { ...out, reason: reasonOf(pick, found, all.length, limit) };
}
