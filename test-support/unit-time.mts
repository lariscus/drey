/**
 * How long one unit test may take. On a developer's machine vitest's own 5 s, so that a slow test is noticed. GitHub's
 * shared Windows machines need up to seven times as long, and not the same from run to run: there the limit only ends a
 * test that hangs.
 */
export const UNIT_TIME_MS = process.env['GITHUB_ACTIONS'] === 'true' ? 60_000 : 5_000;
