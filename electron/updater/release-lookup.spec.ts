import { HttpError } from 'builder-util-runtime';
import { NsisUpdater } from 'electron-updater';
import { describe, expect, it } from 'vitest';
import { ReleaseLookup } from './release-lookup';

/** A release on the made-up GitHub, newest first, as its feed lists them. */
interface Release {
  readonly version: string;
  /** The version GitHub answers as the latest one. */
  readonly latest?: boolean;
  readonly sdk?: string;
  readonly service?: string;
  /** Only the tag is left. */
  readonly empty?: boolean;
}

/** The answers of github.com for a repository with these releases, as electron-updater asks for them. */
function github(releases: readonly Release[], asked: string[]) {
  const base = '/lariscus/drey/releases';
  const entry = ({ version }: Release): string =>
    `<entry><title>Drey ${version}</title><link rel="alternate" href="https://github.com${base}/tag/v${version}"/><content>No content.</content></entry>`;
  const manifest = ({ version, sdk, service }: Release): string =>
    `version: ${version}\nfiles:\n  - url: drey-${version}-setup.exe\n    sha512: abc\npath: drey-${version}-setup.exe\nsha512: abc\n` + (sdk === undefined ? '' : `vendor:\n  sdk: '${sdk}'\n  service: '${service}'\n`);
  const answers = new Map<string, string>([
    [`${base}.atom`, `<?xml version="1.0"?><feed>${releases.map(entry).join('')}</feed>`],
    [`${base}/latest`, JSON.stringify({ tag_name: `v${releases.find((r) => r.latest)?.version}` })],
    // electron-updater asks for the file of the system the spec runs on.
    ...releases.filter((r) => r.empty !== true).flatMap((r) => ['latest.yml', 'latest-linux.yml'].map((file): [string, string] => [`${base}/download/v${r.version}/${file}`, manifest(r)])),
  ]);
  return {
    request: ({ path = '' }: { path?: string }): Promise<string> => {
      const at = path.split('?')[0]!;
      asked.push(at);
      const answer = answers.get(at);
      return answer === undefined ? Promise.reject(new HttpError(404, at)) : Promise.resolve(answer);
    },
  };
}

/** The real electron-updater on an installed `current`, with that GitHub behind it. */
function installed(current: string, releases: readonly Release[]) {
  const adapter = { version: current, name: 'drey', isPackaged: true, appUpdateConfigPath: '', userDataPath: '', baseCachePath: '', whenReady: () => Promise.resolve(), relaunch: () => undefined, quit: () => undefined, onQuit: () => undefined };
  const updater = new (NsisUpdater as unknown as new (options: null, app: object) => NsisUpdater)(null, adapter);
  const asked: string[] = [];
  Object.assign(updater, { httpExecutor: github(releases, asked), stagingUserIdPromise: { value: Promise.resolve('') } });
  updater.logger = null;
  updater.autoDownload = false;
  updater.setFeedURL({ provider: 'github', owner: 'lariscus', repo: 'drey' });
  /** The version a download would fetch now. */
  const held = (): string | undefined => (updater as unknown as { updateInfoAndProvider: { info: { version: string } } | null }).updateInfoAndProvider?.info.version;
  return { lookup: new ReleaseLookup(updater, () => current), held, asked, updater };
}

const DEV1 = '0.10.0-dev.20261224.1';
const DEV2 = '0.10.0-dev.20261225.2';

describe('the release to offer (the real electron-updater class over a made-up GitHub)', () => {
  it('Stable is never offered a pre-release, not even one marked as the latest', async () => {
    const { lookup, asked } = installed('0.9.0', [{ version: DEV2 }, { version: '0.9.0', latest: true }]);
    await expect(lookup.newest('stable')).resolves.toBeNull();
    expect(asked.some((path) => path.includes('-dev.'))).toBe(false);

    await expect(installed('0.9.0', [{ version: DEV2, latest: true }]).lookup.newest('stable')).resolves.toBeNull();
    // An installed development state must not make the library look for more of them.
    await expect(installed(DEV1, [{ version: DEV2 }, { version: '0.9.0', latest: true }]).lookup.newest('stable')).resolves.toBeNull();
  });

  it('Development gets the newest state, a stable one included, and downloads what it offers', async () => {
    const newer = installed('0.9.0', [{ version: DEV2, sdk: '2.10', service: '0123456789abcdef' }, { version: DEV1 }, { version: '0.9.0', latest: true }]);
    await expect(newer.lookup.newest('development')).resolves.toEqual({ version: DEV2, sdk: { major: 2, minor: 10 }, service: '0123456789abcdef' });
    expect(newer.held()).toBe(DEV2);

    // A fix of the stable line came out after the development state.
    const behind = installed('0.9.0', [{ version: '0.9.1', latest: true }, { version: DEV1 }]);
    await expect(behind.lookup.newest('development')).resolves.toEqual({ version: DEV1, sdk: null, service: null });
    expect(behind.held()).toBe(DEV1);

    const released = installed(DEV1, [{ version: '0.10.0', latest: true }, { version: DEV2 }, { version: DEV1 }]);
    await expect(released.lookup.newest('development')).resolves.toEqual({ version: '0.10.0', sdk: null, service: null });
    expect(released.held()).toBe('0.10.0');
  });

  it('Development without a development state still finds the stable one', async () => {
    const none = installed('0.9.0', [{ version: '0.9.1', latest: true }]);
    await expect(none.lookup.newest('development')).resolves.toMatchObject({ version: '0.9.1' });
    const tagOnly = installed('0.9.0', [{ version: DEV1, empty: true }, { version: '0.9.1', latest: true }]);
    await expect(tagOnly.lookup.newest('development')).resolves.toMatchObject({ version: '0.9.1' });
  });

  it('never goes back: a development state stays until a newer stable version is out', async () => {
    const back = installed(DEV1, [{ version: '0.9.1', latest: true }, { version: DEV1 }]);
    await expect(back.lookup.newest('stable')).resolves.toBeNull();
    expect(back.held()).toBeUndefined();
    expect(back.updater.allowDowngrade).toBe(false);
    await expect(installed(DEV1, [{ version: '0.10.0', latest: true }]).lookup.newest('stable')).resolves.toMatchObject({ version: '0.10.0' });
  });
});
