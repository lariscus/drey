/**
 * What the packed app of `verify:pack` starts with, so that it contacts nothing however long the check runs:
 * no update check (ten seconds after start), no Drey Service started or adopted, and a home of its own, where
 * none of the owner's accounts or engine files are.
 */
import path from 'node:path';

export function packAppConfig() {
  return {
    // The terminal is off by default (defaultEnabled: false, req-601c): switched on here like the owner would.
    plugins: { disabled: [], enabled: ['terminal'] },
    updates: { checkOnStartup: false },
  };
}

export function packEnv(env, userDataDir) {
  const home = path.join(userDataDir, 'home');
  const own = { ...env, USERPROFILE: home, HOME: home, DREY_SERVICE: 'off' };
  delete own['ELECTRON_RUN_AS_NODE']; // would boot Electron as plain Node (see e2e fixture)
  return own;
}
