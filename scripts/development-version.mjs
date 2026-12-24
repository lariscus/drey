/**
 * Gives the checkout the version of a development state, before CI builds one:
 *
 *   node scripts/development-version.mjs <run number>
 *
 * `0.10.0-dev.20261224.57`: the version the next release is expected to have, the day of the commit (UTC) and the number
 * of the CI run. The Windows and the Linux job come to the same version without asking each other. A state sorts after
 * every release so far, before the release it leads to, and after the states of older commits.
 *
 * It writes `package.json`, hides that change from git, so that the build does not call itself changed by hand, prints
 * the version and hands it to the steps after it. For a build machine, not for a checkout somebody works in.
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/** `version` is the one in `package.json`; once it is released, the next one is expected to be a minor. */
export function developmentVersion({ version, released, committedAt, run }) {
  const [, major, minor, patch] = /^(\d+)\.(\d+)\.(\d+)$/.exec(version) ?? [];
  if (major === undefined) throw new Error(`package.json has "${version}", not a release version`);
  if (!/^[1-9]\d*$/.test(run ?? '')) throw new Error('usage: node scripts/development-version.mjs <run number>');
  const next = released ? `${major}.${Number(minor) + 1}.0` : `${major}.${minor}.${patch}`;
  return `${next}-dev.${committedAt.toISOString().slice(0, 10).replaceAll('-', '')}.${run}`;
}

function main(run) {
  const repoRoot = path.resolve(import.meta.dirname, '..');
  const git = (...args) => execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8' }).trim();
  const file = path.join(repoRoot, 'package.json');
  const text = readFileSync(file, 'utf8');
  const { version } = JSON.parse(text);
  const next = developmentVersion({
    version,
    released: git('tag', '--list', `v${version}`) !== '',
    committedAt: new Date(git('log', '-1', '--format=%cI')),
    run,
  });
  writeFileSync(file, text.replace(`"version": "${version}"`, `"version": "${next}"`));
  git('update-index', '--assume-unchanged', 'package.json');
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `version=${next}\n`);
  console.log(next);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main(process.argv[2]);
