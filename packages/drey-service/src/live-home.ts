/**
 * req-1012: the live home a service runs under: the folder outside every checkout that holds the builds the owner
 * runs (`builds/<sha>/`) and `live.json`. Pure: the caller hands the environment, the app root and a file check over.
 */

/** The parent folder of a path, with either slash. */
function parentOf(dir: string): string {
  const trimmed = dir.replace(/[\\/]+$/, '');
  const cut = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
  return cut <= 0 ? trimmed : trimmed.slice(0, cut);
}

function nameOf(dir: string): string {
  const trimmed = dir.replace(/[\\/]+$/, '');
  return trimmed.slice(Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\')) + 1);
}

/** The live home a service runs under: `DREY_LIVE_HOME`, else the home its app root is a build of, else null. */
export function liveHomeOf(env: Readonly<Record<string, string | undefined>>, appRoot: string | null, isLiveHome: (dir: string) => boolean): string | null {
  const named = env['DREY_LIVE_HOME'] ?? '';
  if (named !== '') {
    return named;
  }
  if (appRoot === null) {
    return null;
  }
  const builds = parentOf(appRoot);
  const home = parentOf(builds);
  return nameOf(builds).toLowerCase() === 'builds' && isLiveHome(home) ? home : null;
}
