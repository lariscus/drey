import * as path from 'node:path';
import { test as base } from './kit';

/** The e2e fixture of this repository: the kit (`kit/`) launches the Drey this checkout built. Every spec imports from here. */

export { refreshFiles, reloadApp, vaultDirOf, waitForStartup, waitForStartupReady } from './kit';
export type { ElectronApplication, Locator, Page } from './kit';

export const test = base.extend({ dreyApp: path.resolve(__dirname, '..', '..') });

export const expect = test.expect;
