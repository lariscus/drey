import { test as base, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { endLaunchShells, SHELL_RECORD_DIR } from '../shell-sweep';
import { closeApp } from './close-app';
import { launchEnvironment } from './launch-env';
import { installPlugins, registerVaults, writeAppConfig, writeFiles } from './launch-files';
import { launchHome, stopEngineOf } from './launch-home';
import { moveFromUnderTheCursor, waitForStartupReady } from './start-up';

/** The scratch vault a test's app opens (`vaultDir`): one folder under the test's output. */
export function vaultDirOf(testInfo: { readonly outputDir: string }): string {
  return path.join(testInfo.outputDir, 'vault');
}

/** Where `use:drey` links the app of the kit it took. */
const KIT_APP = path.resolve('.drey-kit', 'app');

export interface DreyFixtures {
  /**
   * A throwaway vault folder on disk, pre-registered as the active vault
   * (see `vaultDir` seeding below). Write `.md` files into it before or
   * during a test and hit the app's refresh to see them.
   */
  vaultDir: string;
  /**
   * Partial `app-config.json` to seed before launch (merged into defaults by
   * the app's own `normalizeAppConfig`). Overridden per file/describe with
   * `test.use({ appConfig: { editor: { fontFamily: 'mono' } } })`; the
   * fixture merges it over `{ plugins: { disabled: ['sample'] } }` so the
   * built-in sample plugin (an extra right-dock panel) stays out of every
   * layout-sensitive test unless a test explicitly re-enables it. The plugins
   * with unit tests only (`scripts/optional-plugins.json`) are off in every
   * launch unless a test lists them in `plugins.enabled` (`plugins-off.ts`).
   */
  appConfig: Record<string, unknown>;
  /**
   * The throwaway `--user-data-dir` of the launched app. Exposed so specs
   * can assert on app-data state (e.g. a plugin package installed under
   * `<userData>/plugins`); cleaned up with the app.
   */
  userDataDir: string;
  /**
   * Files written into `vaultDir` before the app launches (`relativePath ->
   * content`), so they are on disk for the startup vault scan -- plugin
   * indexes (tasks/tags) and the file tree see them from the first build,
   * with no in-app refresh needed. `null`: no vault at all, the first start of a new user.
   */
  seedVault: Record<string, string | Buffer> | null;
  /**
   * More registered vaults next to the seeded one: `{ vaultName: { relativePath:
   * content } }`, created under the test's output dir and registered (ids
   * `v-main`, `v-<name>`) before launch; the seeded vault stays active.
   */
  extraVaults: Record<string, Record<string, string>>;
  /**
   * A plugin directory exposed to the app via `DREY_EXTRA_PLUGIN_DIR`
   * (ADR-0044), or null. `plugins.spec.ts` writes a self-contained plugin
   * (plain JS, no build step) into it before launch.
   */
  extraPluginDir: string | null;
  /**
   * Plugins to install the way a user would: `{ pluginId: { relativePath:
   * content } }`, written under `<userDataDir>/plugins/<pluginId>/` before
   * launch: the app-level discovery root, not a dev override.
   */
  userDataPlugins: Record<string, Record<string, string>> | null;
  /**
   * A folder OUTSIDE the seeded vault (ADR-0054): where `launchFiles` with
   * `dir: 'external'` are written, so a test can tell an out-of-vault open
   * from a vault one.
   */
  externalDir: string;
  /**
   * Files handed to the app on the command line at launch -- what an Explorer
   * double-click on a cold start does (ADR-0054). Written to disk before
   * launch; `dir` picks the seeded vault or `externalDir`.
   */
  launchFiles: Array<{ dir: 'vault' | 'external'; name: string; content: string }>;
  /**
   * Extra Chromium switches for the launch: the fidelity shots pass
   * `--force-device-scale-factor=1`, so a screenshot is 1:1 with its board
   * on a scaled display too.
   */
  launchArgs: string[];
  /**
   * Content-Security-Policy violations the main window reported during the
   * test (console text). The `page` fixture fails a test that leaves any
   * behind; a test that provokes one on purpose empties the array.
   */
  cspViolations: string[];
  /**
   * The folder of the Drey to launch: a built checkout, or the `app` folder of a dev kit. Default: the kit that
   * `use:drey` linked into the current folder.
   */
  dreyApp: string;
  /** Environment of the launch on top of the fixture's own; null takes a variable out. For what a plugin reads. */
  launchEnv: Readonly<Record<string, string | null>>;
  /** The launched Electron app. */
  electronApp: ElectronApplication;
  /** The main window's renderer page. */
  page: Page;
}

type LaunchOptions = Pick<DreyFixtures, 'dreyApp' | 'vaultDir' | 'appConfig' | 'seedVault' | 'extraVaults' | 'userDataPlugins' | 'externalDir' | 'launchFiles' | 'launchArgs' | 'userDataDir'>;

function assertBuilt(dreyApp: string): void {
  if (!fs.existsSync(path.join(dreyApp, 'dist-electron', 'electron', 'main.js'))) {
    throw new Error(`no built Drey in ${dreyApp}: in Drey's own checkout run \`npm run build\` (or \`npm run e2e\`) before the E2E suite, elsewhere \`npm run use:drey\``);
  }
}

/** Starts the app on its seeded folders and hands back what the teardown needs. */
async function launch(options: LaunchOptions, env: Record<string, string>, outputDir: string): Promise<ElectronApplication> {
  const { dreyApp, vaultDir, userDataDir, externalDir } = options;
  if (options.seedVault !== null) {
    writeFiles(vaultDir, options.seedVault);
    registerVaults(userDataDir, vaultDir, options.extraVaults, outputDir);
  }
  installPlugins(userDataDir, options.userDataPlugins ?? {});
  writeAppConfig(userDataDir, options.appConfig);
  const launchPaths = options.launchFiles.map((file) => {
    const folder = file.dir === 'vault' ? vaultDir : externalDir;
    writeFiles(folder, { [file.name]: file.content });
    return path.join(folder, file.name);
  });
  return electron.launch({ args: [dreyApp, `--user-data-dir=${userDataDir}`, ...options.launchArgs, ...launchPaths], env });
}

/** The MAIN window's page. The splash window is created FIRST (milestone 62), so it is not `firstWindow()`: the one that loads the app itself. */
async function mainWindow(electronApp: ElectronApplication): Promise<Page> {
  const isMainWindow = (candidate: Page): boolean => candidate.url().startsWith('app://');
  const deadline = Date.now() + 120_000;
  let page = electronApp.windows().find(isMainWindow) ?? null;
  while (page === null && Date.now() < deadline) {
    await electronApp.waitForEvent('window', { predicate: isMainWindow, timeout: 2_000 }).catch(() => undefined);
    page = electronApp.windows().find(isMainWindow) ?? null;
  }
  if (page === null) {
    throw new Error('the main app:// window never appeared');
  }
  return page;
}

/**
 * Every test gets an isolated `--user-data-dir`, so app config
 * (`vault-config.json`, `app-config.json`) never touches the real profile
 * and never leaks between tests. We seed `vault-config.json` up front
 * because the only other way to set the active vault is the native folder
 * picker, which Playwright cannot drive.
 */
export const test = base.extend<DreyFixtures>({
  dreyApp: [KIT_APP, { option: true }],

  launchEnv: [{}, { option: true }],

  vaultDir: async ({}, use, testInfo) => {
    const dir = vaultDirOf(testInfo);
    fs.mkdirSync(dir, { recursive: true });
    await use(dir);
  },

  appConfig: [{}, { option: true }],

  userDataDir: async ({}, use) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-e2e-'));
    await use(dir);
    // On Windows the app's helper processes and the virus scanner let go of files a moment after the app has ended, and
    // neither tells it: the call itself tries again (about 3 s in all), then fails as before.
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  },

  seedVault: [{}, { option: true }],

  extraVaults: [{}, { option: true }],

  extraPluginDir: [null, { option: true }],

  userDataPlugins: [null, { option: true }],

  launchFiles: [[], { option: true }],

  launchArgs: [[], { option: true }],

  externalDir: async ({}, use, testInfo) => {
    const dir = path.join(testInfo.outputDir, 'external');
    fs.mkdirSync(dir, { recursive: true });
    await use(dir);
  },

  electronApp: async (
    { dreyApp, launchEnv, vaultDir, appConfig, seedVault, extraVaults, extraPluginDir, userDataPlugins, externalDir, launchFiles, launchArgs, userDataDir },
    use,
    testInfo,
  ) => {
    assertBuilt(dreyApp);
    const { home, ownedByFixture } = launchHome();
    // Every shell the terminal plugin starts is recorded here, so the teardown (and a later run's sweep) can end
    // exactly the ones this launch left (D-335): a shell's working directory cannot be read from outside.
    fs.mkdirSync(SHELL_RECORD_DIR, { recursive: true });
    const shellRecord = path.join(SHELL_RECORD_DIR, `${process.pid}-${path.basename(userDataDir)}.jsonl`);
    const env = launchEnvironment(process.env, { home, gitCeiling: path.dirname(testInfo.project.outputDir), shellRecord, extraPluginDir }, launchEnv);
    const app = await launch({ dreyApp, vaultDir, appConfig, seedVault, extraVaults, userDataPlugins, externalDir, launchFiles, launchArgs, userDataDir }, env, testInfo.outputDir);

    await use(app);

    const stopped = new Set<number>();
    await closeApp({ app, home, userDataDir, stopped });
    // A shell that outlived the app keeps its vault under test-results/ open (D-335). Failed and
    // timed-out tests get here too; a teardown Playwright cuts off leaves it to the next run's sweep.
    endLaunchShells(shellRecord, (line) => console.warn(line));
    if (ownedByFixture) {
      await stopEngineOf(home, stopped);
      fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
    // `userDataDir` (own fixture) does the cleanup.
  },

  cspViolations: async ({}, use) => {
    await use([]);
  },

  page: async ({ electronApp, cspViolations }, use) => {
    const page = await mainWindow(electronApp);
    page.on('console', (message) => {
      if (/Content Security Policy/i.test(message.text())) {
        cspViolations.push(message.text());
      }
    });
    await page.waitForLoadState('domcontentloaded');
    // The hidden-until-ready handover: the page is handed over once the renderer has restored the
    // start-up tabs (`data-startup="ready"`) AND main has shown the window. The settle absorbs input dispatched in
    // the gap before the OS window is mapped.
    await waitForStartupReady(page, electronApp);
    await moveFromUnderTheCursor(electronApp);
    await page.waitForTimeout(150);
    await use(page);
    // The policy must not get in the way of anything the app does itself.
    expect(cspViolations).toEqual([]);
  },
});

export const expect = test.expect;
