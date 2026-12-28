/**
 * The kit's Drey with a built plugin, to look at it: home, vault and settings are made for this start and deleted when
 * the window is closed. Nothing of the user's own Drey is read or written.
 *
 *   node node_modules/@drey/plugin-tools/try.mjs <folder of built plugins> [switches for Electron]
 *
 * The notes of `try/` beside `package.json` are copied into the vault and the first one is opened.
 */
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stopEngineOf } from '../../../e2e/fixtures/kit/launch-home';

/** Variables that would lead this Drey to the user's own settings, logins or a running Drey. */
const FOREIGN = /^(?:DREY_|ELECTRON_|CLAUDE|ANTHROPIC_|OPENAI_|CODEX_|XDG_|USERPROFILE$|HOME$|HOMEDRIVE$|HOMEPATH$|APPDATA$|LOCALAPPDATA$)/i;

/** The environment of the start: the caller's without what names its own places, with `home` as the home. */
export function tryEnvironment(from, home, plugins) {
  const env = Object.fromEntries(Object.entries(from).filter(([name]) => !FOREIGN.test(name)));
  return {
    ...env,
    USERPROFILE: home,
    HOME: home,
    APPDATA: path.join(home, 'AppData', 'Roaming'),
    LOCALAPPDATA: path.join(home, 'AppData', 'Local'),
    DREY_EXTRA_PLUGIN_DIR: plugins,
    DREY_SERVICE_TRAY: 'off',
    DREY_SERVICE_REVIVAL: 'off',
  };
}

const WELCOME = '# Try the plugin\n\nThis vault is deleted when the window is closed.\n';

/** Lays out home, user data and vault below `root`; returns the note to open. */
export function preparePlaces(root, project) {
  const [home, userData, vault] = ['home', 'user-data', 'try-vault'].map((name) => path.join(root, name));
  for (const folder of [path.join(home, 'AppData', 'Roaming'), path.join(home, 'AppData', 'Local'), userData, vault]) mkdirSync(folder, { recursive: true });
  const notes = path.join(project, 'try');
  if (existsSync(notes)) cpSync(notes, vault, { recursive: true });
  let first = readdirSync(vault).filter((name) => name.endsWith('.md')).sort()[0];
  if (first === undefined) writeFileSync(path.join(vault, (first = 'Welcome.md')), WELCOME);
  writeFileSync(path.join(userData, 'vault-config.json'), JSON.stringify({ version: 2, vaults: [{ id: 'v-try', name: 'try-vault', path: vault }], activeVaultId: 'v-try' }));
  writeFileSync(path.join(userData, 'app-config.json'), JSON.stringify({ updates: { checkOnStartup: false } }));
  return { home, userData, note: path.join(vault, first) };
}

/** The Electron of the project and the Drey that `use:drey` linked. */
function installed(project) {
  const app = path.join(project, '.drey-kit', 'app');
  if (!existsSync(path.join(app, 'dist-electron', 'electron', 'main.js'))) throw new Error('No Drey is linked here: run npm run use:drey first.');
  return { app, electron: createRequire(path.join(project, 'package.json'))('electron') };
}

const ended = (child) =>
  new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code) => resolve(code ?? 1));
  });

export async function tryPlugin(project, [plugins, ...switches]) {
  if (plugins === undefined) throw new Error('Name the folder that holds the built plugin, such as dist.');
  const { app, electron } = installed(project);
  const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'drey-try-')));
  const places = preparePlaces(root, project);
  console.log(`Drey starts with a vault of its own in ${root}. Close its window to end.`);
  // No pipes: Drey Service outlives Drey and would hold them open.
  const child = spawn(electron, [app, `--user-data-dir=${places.userData}`, ...switches, places.note], { env: tryEnvironment(process.env, places.home, path.resolve(project, plugins)), stdio: 'ignore' });
  const stop = () => child.kill();
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, stop);
  try {
    return await ended(child);
  } finally {
    await stopEngineOf(places.home);
    remove(root);
  }
}

function remove(root) {
  try {
    rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  } catch (error) {
    console.warn(`Delete ${root} yourself: ${error.message}`);
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  tryPlugin(process.cwd(), process.argv.slice(2)).then(
    (code) => (process.exitCode = code),
    (error) => {
      console.error(error.message);
      process.exitCode = 1;
    },
  );
}
