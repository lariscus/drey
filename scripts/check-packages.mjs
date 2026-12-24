/**
 * `npm run check:packages`: builds the packages twice, unpacks them into a temporary folder outside the repository and
 * proves there that a plugin can be type checked, run, bundled and tested with them. Then it holds every import of Crew
 * against the entries. Exit code 1 and one line per problem when something does not hold.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { packFolders } from './build-packages.mjs';
import { planPackages, writePackages } from './packages/build.mjs';
import { makeConsumer } from './packages/consumer-folder.mjs';
import { unmappedProduct } from './packages/guards.mjs';
import * as sample from './packages/sample-checks.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(repoRoot, 'dist-packages');

/** The archives of one build with their hashes: the archive format forces no date, so whole files are compared. */
function buildAndHash(folder) {
  mkdirSync(folder, { recursive: true });
  const { plan } = writePackages(repoRoot, folder, planPackages(repoRoot));
  const hashes = packFolders(folder).map((file) => `${file} ${createHash('sha256').update(readFileSync(path.join(folder, file))).digest('hex')}`);
  return { plan, hashes };
}

async function step(name, run) {
  const started = Date.now();
  const problems = await run();
  console.log(`${problems.length === 0 ? 'ok  ' : 'FAIL'} ${name} (${((Date.now() - started) / 1000).toFixed(1)} s)`);
  for (const problem of problems) console.log(`     ${problem}`);
  return problems.length;
}

async function main() {
  const first = buildAndHash(out);
  const again = path.join(repoRoot, 'dist-packages', 'again');
  const count = [
    await step('a second build gives the same archives', () => {
      const second = buildAndHash(again);
      rmSync(again, { recursive: true, force: true });
      return second.hashes.filter((line, at) => line !== first.hashes[at]);
    }),
    await step('every file behind a barrel was reviewed', () => first.plan.unreviewed),
    await step('every product import of Crew has an entry', () => unmappedProduct(first.plan.mapped)),
  ];
  const consumer = makeConsumer(repoRoot, out);
  try {
    count.push(await step('the main side type checks without a DOM', () => sample.checkMainTypes(consumer)));
    count.push(await step('the window side and every entry type check', () => sample.checkWindowTypes(consumer)));
    count.push(await step('the main side runs', () => sample.checkMainRuns(consumer)));
    count.push(await step('every entry loads by import and by require, once', () => sample.checkEntriesLoad(consumer)));
    count.push(await step('both sides and the styles bundle', () => sample.checkBundles(consumer)));
    count.push(await step('a spec runs with the fakes', () => sample.checkVitest(consumer)));
  } finally {
    consumer.remove();
  }
  process.exitCode = count.some((problems) => problems > 0) ? 1 : 0;
}

await main();
