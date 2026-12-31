import { createHash } from 'node:crypto';
import { i18n } from '../../shared/i18n';
import type { OfferedPlugin, OfferedPluginRun, OfferedPluginsView } from '../../shared/ipc/offered-plugins';
import { isNewerVersion } from '../../shared/updates';
import { installedManifest, unmetRequirement, type HostVersions, type PluginInstaller } from '../plugin-host';
import type { KeptList, KnownList } from './kept-list';
import { Stopped, type ListRepository } from './list-repository';
import { readOfferedList, type OfferedEntry } from './offered-list';

export interface OfferedPluginsDeps {
  /** Null: this Drey asks for no list. */
  readonly repository: Pick<ListRepository, 'open' | 'package' | 'clear' | 'stop'> | null;
  readonly kept: Pick<KeptList, 'read' | 'write'>;
  readonly installer: Pick<PluginInstaller, 'judge' | 'put' | 'isWaiting'>;
  /** Where installed plugins lie. */
  readonly userRoot: string;
  readonly versions: HostVersions;
  /** Whether a plugin that Drey ships or the development folder holds goes before an installed one of this id. */
  readonly goesBefore: (id: string) => boolean;
  readonly log: (message: string, level?: 'info' | 'warn' | 'error') => void;
}

/**
 * The publisher's own plugins, each with versions of its own (ADR-0233): what the list says, what of it is installed,
 * and the installation of one at a press. The source is fixed; from outside comes an id and nothing else.
 */
export class OfferedPlugins {
  private known: Promise<KnownList>;
  private looking: Promise<void> | null = null;
  private running: Promise<void> | null = null;
  private run: OfferedPluginRun | null = null;
  private failed: OfferedPluginsView['failed'] = null;
  /** A press on Cancel holds also before Git has begun. */
  private cancelled = false;
  private ended = false;
  private readonly listeners = new Set<(view: OfferedPluginsView) => void>();

  constructor(private readonly deps: OfferedPluginsDeps) {
    this.known = deps.kept.read();
  }

  onChange(listener: (view: OfferedPluginsView) => void): void {
    this.listeners.add(listener);
  }

  async view(): Promise<OfferedPluginsView> {
    const { entries, reachable } = await this.known;
    const plugins = entries.map((entry) => this.offered(entry, reachable)).filter((plugin) => plugin !== null);
    return { plugins, run: this.run, failed: this.failed };
  }

  /** Reads the list anew. Without Git, a connection or access nothing is offered, and nobody is told. */
  look(): Promise<void> {
    if (this.deps.repository === null || this.running !== null || this.ended) {
      return Promise.resolve();
    }
    this.failed = null;
    this.looking ??= this.readList()
      .catch(async (error: unknown) => {
        if (!(error instanceof Stopped)) {
          this.deps.log(`plugin list: ${asString(error)}`);
          await this.keep({ ...(await this.known), reachable: false });
        }
      })
      .then(() => this.deps.repository?.clear())
      .catch((error: unknown) => this.deps.log(`plugin list: ${asString(error)}`, 'warn'))
      .finally(() => (this.looking = null));
    return this.looking;
  }

  /** Fetches the package of a plugin the list offers, checks it and installs it. One at a time: another press meanwhile does nothing. */
  async install(id: string): Promise<void> {
    const plugin = (await this.view()).plugins.find((one) => one.id === id);
    if (plugin === undefined || plugin.act === null || plugin.blocked !== null) {
      throw new Error('This plugin is not offered.');
    }
    if (this.running !== null || this.ended) {
      return this.running ?? undefined;
    }
    this.failed = null;
    this.cancelled = false;
    this.run = { id, phase: 'downloading', loaded: null };
    this.running = this.fetchAndPut(id)
      .catch((error: unknown) => {
        if (!(error instanceof Stopped)) {
          this.deps.log(`plugin "${id}" was not installed: ${asString(error)}`, 'warn');
          this.failed = { id, message: error instanceof Refusal ? error.message : i18n.t('settings.offered.failed.download') };
        }
      })
      .then(() => this.deps.repository?.clear())
      .catch((error: unknown) => this.deps.log(`plugin list: ${asString(error)}`, 'warn'))
      .finally(() => {
        this.running = null;
        this.run = null;
        void this.tell();
      });
    void this.tell();
    return this.running;
  }

  /** Ends the download. What is being installed is brought to its end. */
  cancel(): void {
    if (this.run?.phase === 'downloading') {
      this.cancelled = true;
      this.deps.repository?.stop();
    }
  }

  /** Drey ends: no Git of this goes on without it. */
  close(): void {
    this.ended = true;
    this.deps.repository?.stop(true);
  }

  private async readList(): Promise<void> {
    const text = await this.deps.repository!.open();
    const raw = JSON.parse(text) as unknown;
    const entries = readOfferedList(raw);
    if (entries === null) {
      throw new Error('plugins.json is not a list this Drey can read');
    }
    await this.keep({ entries, raw, reachable: true });
  }

  private async keep(known: KnownList): Promise<void> {
    this.known = Promise.resolve(known);
    await this.tell();
    await this.deps.kept.write(known);
  }

  private async fetchAndPut(id: string): Promise<void> {
    const { installer } = this.deps;
    const repository = this.deps.repository!;
    if (this.looking !== null) {
      repository.stop(); // this reads the list itself
      await this.looking;
    }
    if (this.cancelled || this.ended) {
      throw new Stopped();
    }
    await this.readList();
    const entry = (await this.known).entries.find((one) => one.id === id);
    if (entry === undefined || this.offered(entry, true)?.act == null || unmetRequirement(entry.manifest, this.deps.versions) !== null) {
      return; // the list has changed since the press, and the page shows it as it is now
    }
    const archive = await repository.package(entry.file, entry.size, (loaded) => {
      if (this.run?.phase === 'downloading') { // a last measure can come after the end
        this.run = { id, phase: 'downloading', loaded: Math.min(loaded, entry.size) };
        void this.tell();
      }
    });
    if (archive.length !== entry.size || createHash('sha256').update(archive).digest('hex') !== entry.sha256) {
      throw new Refusal(i18n.t('settings.offered.failed.other_package'));
    }
    const read = installer.judge(archive, entry.file);
    if ('problem' in read) {
      throw new Refusal(read.problem.message);
    }
    if (read.manifest.id !== id || read.manifest.version !== entry.manifest.version) {
      throw new Refusal(i18n.t('settings.offered.failed.other_package'));
    }
    this.run = { id, phase: 'installing', loaded: entry.size };
    await this.tell();
    const done = await installer.put(read);
    if (done.status === 'error') {
      throw new Refusal(done.message);
    }
  }

  private offered(entry: OfferedEntry, reachable: boolean): OfferedPlugin | null {
    const { id, manifest, description, size } = entry;
    const { userRoot, versions, installer, goesBefore } = this.deps;
    const here = installedManifest(userRoot, id);
    if (goesBefore(id) || (here === null && !reachable)) {
      return null;
    }
    const act = !reachable ? null : here === null ? 'install' : isNewerVersion(here.version, manifest.version) ? 'update' : null;
    const reason = act === null ? null : unmetRequirement(manifest, versions);
    return {
      id,
      name: manifest.name,
      description,
      version: manifest.version,
      size,
      installed: here === null ? null : { version: here.version, offByDefault: here.defaultEnabled === false },
      act,
      blocked: reason === null ? null : { newerDrey: manifest.apiVersion >= versions.sdk.major, reason },
      waits: installer.isWaiting(id),
    };
  }

  private async tell(): Promise<void> {
    const view = await this.view();
    for (const listener of this.listeners) {
      listener(view);
    }
  }
}

/** Why Drey does not take the package, in words for the user. */
class Refusal extends Error {}

const asString = (error: unknown): string => (error instanceof Error ? error.message : String(error));
