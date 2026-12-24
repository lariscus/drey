#!/usr/bin/env node
/**
 * `node scripts/adrs.mjs <check|changed>` -- guards the architecture decision records (`docs/09_architecture_decisions/`).
 *
 *   check            every record in the new form follows it, supersedes and is superseded on both sides, and the
 *                    index lists every record with its title and status; exit 1 on any finding
 *   changed <base>   what happened to decided records since base: a decided record is closed, it can only end (status
 *                    and "Superseded by"); exit 1 when something else changed or a record was removed
 *
 * A record in an older form may be converted and corrected; `changed` reports when it grows or is removed.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkRecords, closedSince } from './adr-check.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function report(findings) {
  for (const f of findings) console.log(`${f.page}: ${f.text}`);
  console.log(findings.length ? `adrs: ${findings.length} finding(s)` : 'adrs: ok');
  return findings.length ? 1 : 0;
}

try {
  const [command, ...args] = process.argv.slice(2);
  if (command === 'check' && !args.length) process.exitCode = report(checkRecords(root));
  else if (command === 'changed' && args.length === 1) {
    const { errors, touched } = closedSince(root, args[0]);
    process.exitCode = report([...errors, ...touched]);
  } else {
    console.error('usage: adrs.mjs <check | changed <base>>');
    process.exitCode = 2;
  }
} catch (error) {
  console.error(`adrs: ${error.message}`);
  process.exitCode = 2;
}
