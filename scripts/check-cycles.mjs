#!/usr/bin/env node
/**
 * Fails on RUNTIME import cycles across the repo parts (apps/, libs/, electron/, shared/,
 * plugins/, packages/, src/) -- the A11 follow-up of the 2026-10-13 architecture review;
 * rebuilt by D-198. `tsc` and esbuild both compile a cycle without complaint; the failure shows
 * up at runtime as an undefined import, depending on which module is loaded first.
 *
 * What an edge is -- a load the importer performs while it is itself being loaded, so dynamic
 * `import()` and a `require()` inside a function do not count, `import type` and type-only
 * names never count -- is set out in `check-cycles-core.mjs`; the rings and the baseline in
 * `check-cycles-rings.mjs`. Nodes and edge targets are keyed the same way (repo-relative), and
 * the repo's tsconfig path aliases resolve.
 *
 * The rings that stood when the checker was fixed are held in `cycles-baseline.json`, which may
 * only shrink. Exit 1 on a new ring or a ring that took in a file (with one chain through it),
 * and on a baseline that lists more than stands now: run `node scripts/check-cycles.mjs
 * --update` to shrink it. `--update` never grows it.
 *
 * Run via `npm run cycles` (the gates run it after lint).
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { runtimeGraph } from './check-cycles-core.mjs';
import { chainOf, compareWithBaseline, rings } from './check-cycles-rings.mjs';

const ROOTS = ['apps', 'libs', 'electron', 'shared', 'plugins', 'packages', 'src'];
const repoRoot = path.resolve(import.meta.dirname, '..');
const baselineFile = path.join(import.meta.dirname, 'cycles-baseline.json');

/** Every .ts source under one root, repo-relative, `/`-separated. */
function tsFiles(dir, out = []) {
  for (const entry of readdirSync(path.join(repoRoot, dir))) {
    const rel = `${dir}/${entry}`;
    if (statSync(path.join(repoRoot, rel)).isDirectory()) tsFiles(rel, out);
    else if (entry.endsWith('.ts') && !entry.endsWith('.d.ts')) out.push(rel);
  }
  return out;
}

const files = [...new Set(ROOTS.flatMap((root) => tsFiles(root)))];
const paths = ts.readConfigFile(path.join(repoRoot, 'tsconfig.json'), ts.sys.readFile).config?.compilerOptions?.paths;
const graph = runtimeGraph({ rootDir: repoRoot, files, paths });
const current = rings(graph);
const baseline = JSON.parse(readFileSync(baselineFile, 'utf8'));
const { grown, stale } = compareWithBaseline(current, baseline);
const edges = [...graph.values()].reduce((n, targets) => n + targets.length, 0);

if (process.argv.includes('--update')) {
  if (grown.length > 0) {
    console.error(`--update only shrinks the baseline; ${grown.length} ring(s) are new or grew -- fix them first`);
    process.exit(1);
  }
  writeFileSync(baselineFile, `${JSON.stringify(current, null, 2)}\n`);
  console.log(`baseline now holds ${current.length} ring(s) over ${current.flat().length} files`);
  process.exit(0);
}

let failed = false;
if (grown.length > 0) {
  failed = true;
  console.error(`runtime import cycles not in the baseline (${grown.length}):`);
  for (const ring of grown) console.error(`  ${ring.length} files, e.g. ${chainOf(graph, ring).join(' -> ')}`);
}
if (stale.length > 0) {
  failed = true;
  console.error(`the baseline lists ${stale.length} ring(s) that shrank or are gone: run \`node scripts/check-cycles.mjs --update\``);
}
if (failed) process.exit(1);
const held = current.flat().length;
console.log(`no runtime import cycle beyond the baseline across ${files.length} files, ${edges} edges (${current.length} held ring(s), ${held} files)`);
