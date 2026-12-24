/**
 * The Windows build of `os.release()` (`10.0.26200` → 26200), else undefined
 * (req-601b): the spawn reply carries it so xterm.js knows which ConPTY it
 * talks to (`TerminalHandle.setConpty`).
 */
export function windowsBuild(platform: NodeJS.Platform, release: string): number | undefined {
  const build = Number(release.split('.')[2]);
  return platform === 'win32' && Number.isInteger(build) && build > 0 ? build : undefined;
}
