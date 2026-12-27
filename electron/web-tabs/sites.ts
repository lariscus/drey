import { createRequire } from 'node:module';
import { extname } from 'node:path';
import { SiteGate, type SiteGateDeps } from '../../packages/web-tools/src/index';
import type { testSites, TEST_SITES_VARIABLE } from './test-sites';

type TestSites = { readonly testSites: typeof testSites; readonly TEST_SITES_VARIABLE: typeof TEST_SITES_VARIABLE };

/** The one decision about sites of this Drey. A test names sites it serves itself; a packaged Drey knows none. */
export function siteGate(packaged: boolean, deps: Omit<SiteGateDeps, 'testSite'>, env: NodeJS.ProcessEnv = process.env, load: () => TestSites = loadTestSites): SiteGate {
  if (packaged) {
    return new SiteGate(deps);
  }
  const { testSites: read, TEST_SITES_VARIABLE: variable } = load();
  const testSite = read(env[variable]);
  return new SiteGate(testSite === undefined ? deps : { ...deps, testSite });
}

/** Beside this file, compiled as it is: a spec runs the source. */
const loadTestSites = (): TestSites => createRequire(__filename)(`./test-sites${extname(__filename)}`) as TestSites;
