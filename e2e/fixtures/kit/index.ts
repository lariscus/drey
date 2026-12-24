/**
 * The e2e kit: Drey launched for a test with a home, a vault and settings of its own, and taken down again. It knows no
 * plugin outside this repository; Crew's fixtures extend it (`../drey.ts`). A dev kit ships it as `@drey/e2e`, with the
 * helpers beside this folder that its build lists (`scripts/dev-kit/e2e-package.mjs`).
 */
export { expect, test, vaultDirOf, type DreyFixtures } from './drey-test';
export { refreshFiles, reloadApp, waitForStartup, waitForStartupReady } from './start-up';
export { isRunnerTestCommand, preflight } from '../preflight';
export { sweepLeftoverEngines } from '../engine-sweep';
export { sweepLeftoverShells } from '../shell-sweep';
export type { ElectronApplication, Locator, Page } from '@playwright/test';
