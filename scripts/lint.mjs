#!/usr/bin/env node
/**
 * `npm run lint [-- <file>...] [-- --changed [<base>]] [--jobs <n>]` -- ESLint over the tree, or over the files given.
 *
 *   no file      every `.ts` file of the linted folders (`lint-plan.mjs`)
 *   <file>...    these files
 *   --changed    what the branch changed since its fork point (or <base>), and the direct importers of a file whose
 *                change touches a promise: the only rules that read the types of another file are those about promises
 *
 * It keeps no result from one run to the next. The two rules about promises are 96 % of the rules' time, and what they
 * say of a file depends on the types of everything it imports; ESLint's cache looks at the file alone and would
 * show green where a callee became async. The rules that look at one file only take about two seconds of the whole tree.
 */
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ESLint } from 'eslint';
import ts from 'typescript';
import { changedForLint } from './lint-changed.mjs';
import { groupsOf, homesOf, lintedFiles, partsOf, projectsOf } from './lint-plan.mjs';
import { jobLimit, runNode, sideBySide } from './side-by-side.mjs';

const at = process.argv.indexOf('--root');
/** `--root`: another tree with a configuration of its own, for the specs. */
const root = at > 0 ? path.resolve(process.argv.splice(at, 2)[1]) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WORKER = fileURLToPath(new URL('./lint-worker.mjs', import.meta.url));
/** One part holds the type program of its project: more than node's default heap allows. */
const HEAP = '--max-old-space-size=8192';

function usage(message) {
  console.error(`lint: ${message}\nusage: npm run lint [-- <file>... | --changed [<base>]] [--jobs <n>]`);
  process.exit(2);
}

function parse(argv) {
  const args = [...argv];
  const jobsAt = args.indexOf('--jobs');
  const jobs = jobsAt < 0 ? jobLimit() : Number(args.splice(jobsAt, 2)[1]);
  if (!Number.isInteger(jobs) || jobs < 1) usage('--jobs needs a number');
  const changed = args.includes('--changed');
  const rest = args.filter((arg) => arg !== '--changed');
  const unknown = rest.find((arg) => arg.startsWith('-'));
  if (unknown) usage(`unknown option ${unknown}`);
  if (changed && rest.length > 1) usage('--changed takes one base, not files');
  return { jobs, changed, rest };
}

/** The files as repo-relative paths; one that is no `.ts` file of the checkout is refused, not passed over. */
function given(names) {
  return names.map((name) => {
    const file = path.relative(root, path.resolve(root, name)).split(path.sep).join('/');
    if (!existsSync(path.join(root, file)) || !statSync(path.join(root, file)).isFile()) usage(`"${name}" is no file of this checkout`);
    if (!file.endsWith('.ts')) usage(`"${name}" is no .ts file`);
    return file;
  });
}

const { jobs, changed, rest } = parse(process.argv.slice(2));
const asked = changed ? changedForLint(root, rest[0]) : rest.length > 0 ? given(rest) : lintedFiles(root);
const plain = new ESLint({ cwd: root });
const wanted = [];
for (const file of new Set(asked)) {
  if (!(await plain.isPathIgnored(file))) wanted.push(file);
}
if (wanted.length === 0) {
  console.log('lint: no file to lint');
  process.exit(0);
}

const started = Date.now();
const config = (await import(pathToFileURL(path.join(root, 'eslint.config.mjs')).href)).default;
const parts = partsOf(groupsOf(wanted, homesOf(ts, root, projectsOf(config))));
const runs = await sideBySide(parts, jobs, (groups) => runNode([HEAP, WORKER], { cwd: root, input: { root, groups } }));

const results = runs.flatMap(({ messages }) => messages[0] ?? []).sort((a, b) => (a.filePath < b.filePath ? -1 : 1));
const text = await (await plain.loadFormatter('stylish')).format(results);
if (text) console.log(text);
const seconds = (Date.now() - started) / 1000;
const broken = runs.filter(({ code, messages }) => code !== 0 || messages.length === 0);
for (const { code, output } of broken) console.error(`lint: a part ended with exit ${code} and no result\n${output}`);
// A file nobody answered for is no green file.
const missing = wanted.length - results.length;
if (missing !== 0 && broken.length === 0) console.error(`lint: ${missing} of ${wanted.length} files came back without a result`);
const red = broken.length > 0 || missing !== 0 || results.some(({ errorCount, fatalErrorCount }) => errorCount + fatalErrorCount > 0);
console.log(`lint: ${wanted.length} file(s) in ${parts.length} part(s), ${Math.min(jobs, parts.length)} at a time, ${seconds.toFixed(1)} s: ${red ? 'RED' : 'ok'}`);
process.exit(red ? 1 : 0);
