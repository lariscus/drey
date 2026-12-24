/**
 * Runs the D-161 measurement over several vault sizes, with and without
 * Git, and prints one Markdown table (after a build).
 *
 * For each size and Git choice: a fresh vault from `gen-vault.mjs` (same
 * seed, so before/after runs measure the same bytes), then
 * `measure-vault-work.mjs` on it. Raw results land as JSON beside the
 * table.
 *
 * Usage:
 *   node scripts/perf/run-matrix.mjs --dir <work dir outside the repo>
 *        [--sizes 2000,8000,20000] [--git both|on|off] [--label <text>]
 */
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const args = { dir: '', sizes: '2000,8000,20000', git: 'both', label: 'run' };
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  const key = argv[i].replace(/^--/, '');
  if (!(key in args)) throw new Error(`unknown argument ${argv[i]}`);
  args[key] = argv[++i];
}
if (args.dir === '') throw new Error('--dir <work dir> is required');
const dir = path.resolve(args.dir);
fs.mkdirSync(dir, { recursive: true });

const sizes = args.sizes.split(',').map(Number);
const gits = args.git === 'both' ? [false, true] : [args.git === 'on'];
const rows = [];
for (const size of sizes) {
  for (const git of gits) {
    const name = `${size}${git ? '-git' : ''}`;
    const vault = path.join(dir, 'vaults', name);
    const out = path.join(dir, `${args.label}-${name}.json`);
    console.log(`\n### ${name}`);
    execFileSync(process.execPath, [path.join(HERE, 'gen-vault.mjs'), '--out', vault, '--notes', String(size), '--force', ...(git ? ['--git'] : [])], { stdio: 'inherit' });
    execFileSync(process.execPath, [path.join(HERE, 'measure-vault-work.mjs'), '--vault', vault, '--out', out, '--label', `${args.label} ${name}`], { stdio: 'inherit' });
    rows.push({ name, result: JSON.parse(fs.readFileSync(out, 'utf8')) });
  }
}

const lines = [
  `| Vault | Step | Reply ms | Work ms | Loop max ms | Read p95 / max ms | Largest op |`,
  `|---|---|---|---|---|---|---|`,
];
for (const { name, result } of rows) {
  const s = result.start;
  const top = (o) => (o.ops[0] ? `${o.ops[0].what} ×${o.ops[0].count}, ${o.ops[0].wallMs} ms` : '');
  lines.push(
    `| ${name} | start: window ${s.windowMs}, tree ${s.treeVisibleMs}, tags ${s.vocabularyMs}, quiet ${s.quietMs} | — | ${s.workMs} | ${s.burstLoopMaxMs} | ${s.pingP95Ms} / ${s.pingMaxMs} | ${top(s)} |`,
  );
  for (const st of result.steps) {
    lines.push(`| ${name} | ${st.step} | ${st.replyMs} | ${st.workMs} | ${st.loopMaxMs} | ${st.pingP95Ms} / ${st.pingMaxMs} | ${top(st)} |`);
  }
  if (result.error) lines.push(`| ${name} | error | ${result.error.split('\n')[0]} | | | | |`);
}
const table = lines.join('\n');
fs.writeFileSync(path.join(dir, `${args.label}-table.md`), `${table}\n`);
console.log(`\n${table}`);
