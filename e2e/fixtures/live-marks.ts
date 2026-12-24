/**
 * req-1012: the marks of one of the owner's live builds. A Drey a test launches never carries them — run
 * from a terminal of a live build, it would otherwise adopt every running Drey Service and write its health
 * markers into the owner's live home.
 */
export const LIVE_MARKS = ['DREY_LIVE_HOME', 'DREY_LIVE_BUILD', 'DREY_LIVE_TRIAL'] as const;

/** Removes the live marks from `env` (whatever their case) and returns it. */
export function withoutLiveMarks(env: Record<string, string>): Record<string, string> {
  const marks = new Set<string>(LIVE_MARKS);
  for (const key of Object.keys(env)) {
    if (marks.has(key.toUpperCase())) {
      delete env[key];
    }
  }
  return env;
}
