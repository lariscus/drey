import type { UpdateChannel } from '../../shared/config/schema';
import { isNewerVersion, isPrerelease } from '../../shared/updates';

/** What a look needs of electron-updater. */
export interface ReleaseSource {
  channel: string | null;
  allowPrerelease: boolean;
  allowDowngrade: boolean;
  checkForUpdates(): Promise<{ updateInfo: { version: string; vendor?: unknown } } | null>;
}

/** A plugin SDK's version. */
export interface SdkVersion {
  readonly major: number;
  readonly minor: number;
}

export interface FoundRelease {
  readonly version: string;
  /** The plugin SDK the release says it has; null when it says nothing. */
  readonly sdk: SdkVersion | null;
  /** The stamp of its Drey Service's code; null when it says nothing. */
  readonly service: string | null;
}

/** Own versions are not on GitHub. */
type GitHubChannel = Exclude<UpdateChannel, 'own'>;

/** The pre-release name of a development state (`0.10.0-dev.20261224.1`) and the library's word for a stable release. */
const LIBRARY_CHANNEL: Record<GitHubChannel, string> = { stable: 'latest', development: 'dev' };

/** No development state is on GitHub, or only its tag is left. */
const NOTHING_THERE = ['ERR_UPDATER_NO_PUBLISHED_VERSIONS', 'ERR_UPDATER_CHANNEL_FILE_NOT_FOUND'];

/**
 * Finds the release to offer. electron-updater looks either at the release GitHub marks as the latest, or, with
 * `allowPrerelease`, at the newest one with a given pre-release name, and then never at a stable one. So Development
 * asks both and takes the newer. What the library found last is what it downloads.
 */
export class ReleaseLookup {
  constructor(
    private readonly source: ReleaseSource,
    private readonly currentVersion: () => string,
  ) {}

  /** The newest release this installation may get, or null when none is newer than what runs. */
  async newest(channel: GitHubChannel): Promise<FoundRelease | null> {
    const stable = await this.look('stable');
    if (channel === 'stable') {
      return stable;
    }
    const development = await this.lookForDevelopment();
    if (stable === null || (development !== null && isNewerVersion(stable.version, development.version))) {
      return development;
    }
    return this.look('stable'); // once more, so that the library downloads this one
  }

  private async lookForDevelopment(): Promise<FoundRelease | null> {
    try {
      return await this.look('development');
    } catch (err) {
      if (NOTHING_THERE.includes((err as { code?: string }).code ?? '')) {
        return null;
      }
      throw err;
    }
  }

  private async look(channel: GitHubChannel): Promise<FoundRelease | null> {
    this.source.channel = LIBRARY_CHANNEL[channel];
    this.source.allowDowngrade = false; // setting the channel switches it on
    this.source.allowPrerelease = channel === 'development';
    const info = (await this.source.checkForUpdates())?.updateInfo;
    if (info === undefined || !isNewerVersion(this.currentVersion(), info.version)) {
      return null;
    }
    if (channel === 'stable' && isPrerelease(info.version)) {
      return null;
    }
    return { version: info.version, sdk: sdkOf(info.vendor), service: serviceOf(info.vendor) };
  }
}

/** The stamp of the service's code our build writes there too: the same one means that a running service may stay. */
function serviceOf(vendor: unknown): string | null {
  const service = (vendor as { service?: unknown } | null | undefined)?.service;
  return typeof service === 'string' && /^[0-9a-f]{16}$/.test(service) ? service : null;
}

/** The SDK version our build writes into the release's data (`scripts/release-info.mjs`). */
function sdkOf(vendor: unknown): SdkVersion | null {
  const sdk = (vendor as { sdk?: unknown } | null | undefined)?.sdk;
  const match = typeof sdk === 'string' ? /^(\d+)\.(\d+)$/.exec(sdk) : null;
  return match === null ? null : { major: Number(match[1]), minor: Number(match[2]) };
}
