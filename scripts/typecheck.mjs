#!/usr/bin/env node
/**
 * `npm run typecheck [-- <file>...] [-- --changed [<base>]] [--no-cache] [--jobs <n>]` -- `tsc --noEmit` for every
 * project of `typecheck-projects.json` (the slowest first), a few at a time. The errors of each project are printed
 * whole, in the order of that list; red when one project is red.
 *
 *   <file>...    only the projects these files can reach: name every file you changed
 *   --changed    the same for what the branch changed since its fork point (or <base>)
 *   --no-cache   from scratch, as the gate runs it; else what is unchanged since the last run of this checkout is
 *                not checked again (`typecheck-cache.mjs`)
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { changedSince, resolveBaseChoice } from './changed-files.mjs';
import { jobLimit, runNode, sideBySide } from './side-by-side.mjs';
import { openCache } from './typecheck-cache.mjs';
import { projectsReaching } from './typecheck-scope.mjs';

const at = process.argv.indexOf('--root');
/** `--root`: another tree with the same layout, for the specs. */
const root = at > 0 ? path.resolve(process.argv.splice(at, 2)[1]) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TSC = fileURLToPath(import.meta.resolve('typescript/bin/tsc'));

function usage(message) {
  console.error(`typecheck: ${message}\nusage: npm run typecheck [-- <file>... | --changed [<base>]] [--no-cache] [--jobs <n>]`);
  process.exit(2);
}

function parse(argv) {
  const args = [...argv];
  const jobsAt = args.indexOf('--jobs');
  const jobs = jobsAt < 0 ? jobLimit() : Number(args.splice(jobsAt, 2)[1]);
  if (!Number.isInteger(jobs) || jobs < 1) usage('--jobs needs a number');
  const rest = args.filter((arg) => arg !== '--changed' && arg !== '--no-cache');
  const unknown = rest.find((arg) => arg.startsWith('-'));
  if (unknown) usage(`unknown option ${unknown}`);
  return { jobs, cached: !args.includes('--no-cache'), changed: args.includes('--changed'), rest };
}

/** The files the run is about, repo-relative; null for everything. */
function scopeOf({ changed, rest }) {
  if (!changed) return rest.length === 0 ? null : rest.map((name) => path.relative(root, path.resolve(root, name)).split(path.sep).join('/'));
  if (rest.length > 1) usage('--changed takes one base, not files');
  const choice = resolveBaseChoice(root, rest[0]);
  if (choice === null) usage('no branch to compare with; name a base');
  return [...changedSince(root, choice.base).changed];
}

async function check(project, cached) {
  const cache = cached ? openCache({ ts, root, project }) : null;
  const incremental = cache ? ['--incremental', '--tsBuildInfoFile', cache.file] : [];
  const run = await runNode([TSC, '-p', path.join(root, project), '--noEmit', '--pretty', String(Boolean(process.stdout.isTTY)), ...incremental], { cwd: root });
  cache?.keep();
  return { project, ...run };
}

const options = parse(process.argv.slice(2));
const all = JSON.parse(readFileSync(path.join(root, 'scripts', 'typecheck-projects.json'), 'utf8'));
const files = scopeOf(options);
const projects = files === null ? all : projectsReaching({ ts, root, projects: all, files });
const started = Date.now();
const runs = await sideBySide(projects, options.jobs, (project) => check(project, options.cached));
for (const { project, code, output } of runs) {
  if (code !== 0) console.log(`\n${project}: exit ${code}\n${output.trimEnd()}`);
}
console.log('');
for (const { project, code, seconds } of runs) console.log(`  ${project.padEnd(42)} ${seconds.toFixed(1).padStart(6)} s  ${code === 0 ? 'ok' : 'RED'}`);
const red = runs.filter(({ code }) => code !== 0);
const scope = files === null ? `${all.length} projects` : `${projects.length} of ${all.length} projects (those ${files.length} file(s) reach)`;
console.log(`typecheck: ${scope}, ${options.jobs} at a time, ${options.cached ? 'cached' : 'from scratch'}, ${((Date.now() - started) / 1000).toFixed(1)} s: ${red.length > 0 ? `RED in ${red.map(({ project }) => project).join(', ')}` : 'ok'}`);
process.exit(red.length > 0 ? 1 : 0);
