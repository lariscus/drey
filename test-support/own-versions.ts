/** A throw-away computer for the specs of the owner's own versions (`electron/own-versions/`): its folders, a plugin, and files that stand for installers. */
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { installKept } from '../electron/plugin-host';
import { KeptPackages } from '../electron/own-versions/kept-packages';
import { OwnVersions } from '../electron/own-versions/own-versions';
import { ChangeSettlement, type Settled } from '../electron/own-versions/settle-change';
import { SettingsCopy } from '../electron/own-versions/settings-copy';
import { versionDisk, type VersionDisk } from '../electron/own-versions/version-files';
import { VersionsHome } from '../electron/own-versions/versions-home';
import { PLUGIN_API_VERSION, type PluginManifest } from '../shared/plugin-api';
import type { VersionPart, VersionReceipt } from '../shared/own-versions';
import { writePluginZip } from './plugin-zip';

const SDK = `${PLUGIN_API_VERSION.major}.${PLUGIN_API_VERSION.minor}`;
export class Cut extends Error {}

/** Lets `steps` steps through and then nothing more, as when the power goes. */
export function cutAfter(steps: number): VersionDisk {
  const step = async (run: () => Promise<void>): Promise<void> => {
    if (steps-- <= 0) throw new Cut();
    return run();
  };
  return {
    write: (file, text) => step(() => versionDisk.write(file, text)),
    copy: (from, to) => step(() => versionDisk.copy(from, to)),
    move: (from, to) => step(() => versionDisk.move(from, to)),
    remove: (target) => step(() => versionDisk.remove(target)),
  };
}

export class VersionBench {
  readonly root = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-own-versions-'));
  readonly userData = path.join(this.root, 'data');
  readonly serviceHome = path.join(this.root, 'engine');
  readonly folder = path.join(this.root, 'versions');
  readonly setupCopy = path.join(this.root, 'local', 'installer.exe');
  readonly home = new VersionsHome(this.serviceHome);
  /** The version of the installed program. */
  drey = '0.10.0-rc.1';
  /** The version the setup's own copy names. */
  setupVersion: string | null = '0.10.0-rc.1';
  helperStarts = true;
  serviceRuns = false;
  shortcuts = 0;
  private clock = Date.parse('2026-12-25T12:00:00.000Z');

  constructor() {
    for (const folder of [this.folder, path.dirname(this.setupCopy), path.join(this.userData, 'plugins')]) fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(this.setupCopy, 'installer of rc.1');
    this.settings('first');
  }

  dispose(): void {
    fs.rmSync(this.root, { recursive: true, force: true });
  }

  /** Writes every settings file with this word in it. */
  settings(word: string): void {
    for (const file of this.settingsFiles()) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify({ word }));
    }
  }

  settingsFiles(): string[] {
    return [path.join(this.userData, 'app-config.json'), path.join(this.userData, 'plugins', 'crew', 'config.json'), path.join(this.userData, 'plugins', 'files', 'config.json'), path.join(this.serviceHome, 'config.json')];
  }

  /** What stands in each settings file. */
  words(): string[] {
    return this.settingsFiles().map((file) => (JSON.parse(fs.readFileSync(file, 'utf8')) as { word: string }).word);
  }

  manifest(version: string): PluginManifest {
    return { id: 'crew', name: 'Crew', version, apiVersion: PLUGIN_API_VERSION.major, description: 'A plugin of a spec', main: 'main/index.js' } as PluginManifest;
  }

  installPlugin(version: string): void {
    const at = path.join(this.userData, 'plugins', 'crew');
    fs.mkdirSync(path.join(at, 'main'), { recursive: true });
    fs.writeFileSync(path.join(at, 'plugin.json'), JSON.stringify(this.manifest(version)));
    fs.writeFileSync(path.join(at, 'main', 'index.js'), `// ${version}`);
    fs.writeFileSync(path.join(at, '.package-files.json'), JSON.stringify({ files: ['plugin.json', 'main/index.js'] }));
  }

  pluginVersion(): string {
    return (JSON.parse(fs.readFileSync(path.join(this.userData, 'plugins', 'crew', 'plugin.json'), 'utf8')) as PluginManifest).version;
  }

  /** Makes a version as the command does: the files, and the receipt last. */
  make(versions: { readonly drey?: string; readonly crew?: string }, more: Partial<VersionReceipt> & { readonly part?: Partial<VersionPart> } = {}): VersionReceipt {
    const { part = {}, ...rest } = more;
    const parts: VersionPart[] = [];
    if (versions.drey !== undefined) {
      const file = `drey-${versions.drey}-setup.exe`;
      fs.writeFileSync(path.join(this.folder, file), `installer of ${versions.drey}`);
      parts.push(this.part({ id: 'drey', kind: 'program', name: 'Drey', version: versions.drey, file, service: 'a'.repeat(16) }));
    }
    if (versions.crew !== undefined) {
      const file = `crew-${versions.crew}.zip`;
      writePluginZip(path.join(this.folder, file), { 'plugin.json': JSON.stringify(this.manifest(versions.crew)), 'main/index.js': `// ${versions.crew}` });
      parts.push(this.part({ id: 'crew', kind: 'plugin', name: 'Crew', version: versions.crew, file }));
    }
    const receipt: VersionReceipt = { format: 1, name: `${parts[0]!.id}-${parts[0]!.version}`, madeAt: this.now().toISOString(), title: '', ticket: null, checks: [], ...rest, parts: parts.map((one) => ({ ...one, ...part })) };
    const at = path.join(this.home.folder, 'receipts');
    fs.mkdirSync(at, { recursive: true });
    fs.writeFileSync(path.join(at, `${receipt.name}.json`), JSON.stringify(receipt));
    return receipt;
  }

  private part(given: Pick<VersionPart, 'id' | 'kind' | 'name' | 'version' | 'file' | 'service'>): VersionPart {
    const bytes = fs.readFileSync(path.join(this.folder, given.file));
    return { ...given, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), commit: 'b'.repeat(40), changes: '', sdk: SDK };
  }

  now(): Date {
    return new Date((this.clock += 1000));
  }

  /** The parts of a running Drey, on this disk. `read`: the plugins it could read, when that is not what is there. */
  drives(disk: VersionDisk = versionDisk, read?: readonly PluginManifest[]): { readonly versions: OwnVersions; readonly settle: () => Promise<Settled>; readonly settlement: ChangeSettlement; readonly packages: KeptPackages } {
    const home = new VersionsHome(this.serviceHome, disk);
    const places = { userData: this.userData, serviceHome: this.serviceHome };
    const plugins = path.join(this.userData, 'plugins');
    const packages = new KeptPackages({ folder: home.packages, disk, plugins, setupCopy: this.setupCopy, versionOf: () => Promise.resolve(this.setupVersion) });
    const settings = new SettingsCopy(places, disk);
    const versions = new OwnVersions({
      home, packages, settings, places,
      helper: { lay: () => Promise.resolve(), start: () => Promise.resolve(this.helperStarts) },
      cipher: { decrypt: (sealed) => Buffer.from(sealed).toString('utf8').replace(/^\d+:/, '') },
      drey: this.drey, program: path.join(this.root, 'app', 'drey.exe'), log: path.join(this.root, 'drey.log'),
      folder: () => this.folder,
      manifests: () => Promise.resolve(read ?? (fs.existsSync(path.join(plugins, 'crew', 'plugin.json')) ? [this.manifest(this.pluginVersion())] : [])),
      pluginNames: () => Promise.resolve(new Map([['crew', 'Crew']])),
      shortcut: () => (this.shortcuts += 1),
      now: () => this.now(),
    });
    const settlement = new ChangeSettlement({
      home, packages, settings, drey: this.drey,
      installPlugin: (id, kept) => installKept(plugins, id, kept, () => undefined),
      whileServiceRests: async (write) => {
        if (!this.serviceRuns) await write();
        return !this.serviceRuns;
      },
      t: (key) => key, now: () => this.now(), log: () => undefined,
    });
    return { versions, packages, settlement, settle: () => settlement.settle() };
  }
}
