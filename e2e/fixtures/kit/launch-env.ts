import * as path from 'node:path';
import { withoutLiveMarks } from '../live-marks';
import { SHELL_RECORD_ENV } from '../shell-sweep';

export interface LaunchPlaces {
  readonly home: string;
  /** Git looks for a repository no further up than here. */
  readonly gitCeiling: string;
  /** Where the terminal plugin records the shells it starts. */
  readonly shellRecord: string;
  readonly extraPluginDir: string | null;
}

/** The environment of a launch: the caller's own, made safe for a test, then `over` on top (null takes one out). */
export function launchEnvironment(from: NodeJS.ProcessEnv, places: LaunchPlaces, over: Readonly<Record<string, string | null>>): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(from)) {
    if (value !== undefined) {
      env[key] = value;
    }
  }
  // Electron only checks whether ELECTRON_RUN_AS_NODE *exists*, not its value, so it must be deleted, not blanked. It
  // is commonly present when the suite is launched from a terminal inside an Electron host (VS Code). Left in place,
  // Electron boots as plain Node and the launch fails.
  delete env['ELECTRON_RUN_AS_NODE'];
  withoutLiveMarks(env);
  // Force the production `app://` renderer even if the caller's shell still has DREY_RENDERER_URL from `npm run dev`.
  env['DREY_RENDERER_URL'] = '';
  // Drey Service starts no tray icon process for a test (req-165): one Electron window process per test would be noise
  // and could outlive it.
  env['DREY_SERVICE_TRAY'] = 'off';
  // The teardown ends the service before the app: a Drey that brought it back would leave one behind.
  env['DREY_SERVICE_REVIVAL'] = 'off';
  // No list of plugins: a test that opens Settings must not ask GitHub. One about the list names its own.
  env['DREY_E2E_PLUGIN_LIST'] = '';
  // The seeded vault sits under `test-results/` INSIDE a checkout (so a failure uploads it), which makes git's upward
  // discovery find that repository: every test vault would pose as a Git vault of its sources, in CI a full clone with
  // real branches, one confirmed dialog away from merging inside the checkout (bug-12). The git specs init their
  // repositories inside the vault, which the ceiling does not touch.
  env['GIT_CEILING_DIRECTORIES'] = env['GIT_CEILING_DIRECTORIES'] ? `${env['GIT_CEILING_DIRECTORIES']}${path.delimiter}${places.gitCeiling}` : places.gitCeiling;
  if (places.extraPluginDir !== null) {
    env['DREY_EXTRA_PLUGIN_DIR'] = places.extraPluginDir;
  }
  env['USERPROFILE'] = places.home;
  env['HOME'] = places.home;
  // A home of its own has no global git identity for the app's commits.
  env['GIT_AUTHOR_NAME'] ??= 'Drey e2e';
  env['GIT_AUTHOR_EMAIL'] ??= 'e2e@drey.invalid';
  env['GIT_COMMITTER_NAME'] ??= 'Drey e2e';
  env['GIT_COMMITTER_EMAIL'] ??= 'e2e@drey.invalid';
  env[SHELL_RECORD_ENV] = places.shellRecord;
  for (const [key, value] of Object.entries(over)) {
    if (value === null) {
      delete env[key];
    } else {
      env[key] = value;
    }
  }
  return env;
}
