/**
 * electron-builder's `beforePack` hook: the update data of a release (`latest.yml`, `latest-linux.yml`) says which
 * plugin SDK its Drey has. An installed Drey reads it before a download and names the plugins that would stop
 * (`electron/updater/release-lookup.ts`).
 */
import path from 'node:path';
import { sdkVersion } from './packages/sdk-version.mjs';

export default function addSdkVersion({ packager }) {
  const { config } = packager;
  config.releaseInfo = { ...config.releaseInfo, vendor: { ...config.releaseInfo?.vendor, sdk: sdkVersion(path.resolve(import.meta.dirname, '..')) } };
}
