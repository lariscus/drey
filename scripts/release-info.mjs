/**
 * electron-builder's `beforePack` hook: the update data of a release (`latest.yml`, `latest-linux.yml`) says which
 * plugin SDK its Drey has. An installed Drey reads it before a download and names the plugins that would stop
 * (`electron/updater/release-lookup.ts`). It also says which service the release has: a running one of the same code goes
 * on through the update (`electron/service/update-handover.ts`).
 */
import { createRequire } from 'node:module';
import path from 'node:path';
import { SERVICE_ENTRY } from './bundle-service.mjs';
import { sdkVersion } from './packages/sdk-version.mjs';

const repoRoot = path.resolve(import.meta.dirname, '..');

/** The hash of the stamp Drey takes of the built service. */
async function serviceStamp() {
  const built = path.join(repoRoot, 'dist-electron');
  const { buildStamp, parseStamp } = createRequire(import.meta.url)(path.join(built, 'packages', 'drey-service', 'src', 'build-stamp.js'));
  return parseStamp(await buildStamp([{ entry: path.join(built, `${SERVICE_ENTRY}.js`) }])).hash;
}

export default async function addReleaseData({ packager }) {
  const { config } = packager;
  config.releaseInfo = { ...config.releaseInfo, vendor: { ...config.releaseInfo?.vendor, sdk: sdkVersion(repoRoot), service: await serviceStamp() } };
}
