import { randomBytes } from 'node:crypto';
import { promises as fsp } from 'node:fs';
import * as path from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import type { VersionReceipt } from '../../shared/own-versions';
import type { PluginManifest } from '../../shared/plugin-api';
import type { SecretCipher } from '../config-secrets';
import { hostVersions } from '../plugin-host';
import { changedSince, type ChangedSettings } from './changed-settings';
import type { HelperLaunch } from './helper-launch';
import { changedFile, changeOrder, sameOrder, wayBackOrder, type HelperOrder, type OrderPlaces } from './helper-order';
import type { KeptPackages } from './kept-packages';
import { findOffer, type Offer } from './offer';
import type { SettingsCopy, SettingsPlaces } from './settings-copy';
import { installedAs, seenState } from './seen-state';
import { cameAnotherWay, partsBetween, sameSetup, withReceipt, type Setup, type VersionChange, type VersionState } from './setup';
import type { WayBack } from './version-words';
import { isThere, onlyUnreadable, UnfinishedError } from './version-files';
import { writeReport } from './change-report';
import type { VersionsHome } from './versions-home';

/** How long a report that could not be written waits for the next try. */
const REPORT_AGAIN_MS = 5_000;

export interface OwnVersionsDeps {
  readonly home: VersionsHome;
  readonly packages: KeptPackages;
  readonly settings: SettingsCopy;
  readonly places: SettingsPlaces;
  readonly helper: Pick<HelperLaunch, 'lay' | 'start'>;
  readonly cipher: Pick<SecretCipher, 'decrypt'>;
  /** The running Drey: its version and its program. */
  readonly drey: string;
  readonly program: string;
  /** Its log, which the helper shows. */
  readonly log: string;
  /** The folder the owner chose; empty when he chose none. */
  readonly folder: () => string;
  /** The installed plugins as they lie on the disk. */
  readonly manifests: () => Promise<readonly PluginManifest[]>;
  /** The names of all plugins by id, also of those Drey ships. */
  readonly pluginNames: () => Promise<ReadonlyMap<string, string>>;
  /** Puts the way back into the Start menu. */
  readonly shortcut: () => void;
  readonly now: () => Date;
}

/**
 * The owner's own versions: which one runs, which was the last that worked, and how one comes in place of the other. It
 * asks nobody and shows nothing; `OwnVersionSource` does.
 */
export class OwnVersions {
  /** One step at a time: each reads the notes, and writes them back. */
  private turn: Promise<unknown> = Promise.resolve();
  /** The version whose files are copied already and that waits for the answer. */
  private coming: VersionReceipt | null = null;

  constructor(private readonly deps: OwnVersionsDeps) {}

  /** *My versions* is chosen: what runs now is kept, and the helper lies ready. */
  begin(): Promise<void> {
    return this.inTurn(async () => {
      const kept = await this.keepRunning(await this.current());
      const state = (await this.leadsNowhere(kept)) ? await this.save({ ...kept, worked: kept.running }) : kept;
      await this.deps.helper.lay();
      await this.layWayBack(state);
      await this.clear(state);
      this.deps.shortcut();
    });
  }

  /** Looks only: with another choice in Settings nothing is noted. */
  state(): Promise<VersionState> {
    return this.inTurn(async () => (await this.look()).seen);
  }

  /** The plugins that have to be up. None while the notes cannot be read: this Drey is up all the same. */
  async belonging(): Promise<readonly string[]> {
    const state = await this.state().catch(onlyUnreadable);
    return state === false ? [] : Object.keys(state.running.plugins);
  }

  async find(): Promise<Offer> {
    const folder = this.deps.folder();
    if (folder === '') {
      return { receipt: null, heldBack: null };
    }
    const [{ running }, receipts, manifests] = [await this.state(), await this.deps.home.receipts(), await this.deps.manifests()];
    return findOffer({ receipts, running, manifests, host: hostVersions(this.deps.drey), isThere: ({ file }) => isThere(path.join(folder, file)).catch(() => false) });
  }

  /** Copies the version to its own place and checks the copy; keeps what runs, so that there is a way back. */
  prepare(receipt: VersionReceipt): Promise<void> {
    return this.inTurn(async () => {
      const program = receipt.parts.find(({ kind }) => kind === 'program');
      const [major, minor] = (program?.sdk ?? '').split('.').map(Number);
      const host = hostVersions(this.deps.drey);
      await this.deps.packages.takeIn(receipt, this.deps.folder(), program === undefined ? { version: host.drey, sdk: host.sdk } : { version: program.version, sdk: { major: major!, minor: minor! } });
      this.coming = receipt;
      await this.keepRunning(await this.tracking(receipt));
    });
  }

  /** For what is shown: a way back that cannot be read is none now. */
  async wayBack(): Promise<WayBack & { readonly running: Setup }> {
    const { running, worked } = await this.state();
    return { running, worked, possible: await this.canReturn(running, worked).catch(onlyUnreadable) };
  }

  /** What the owner changed since the version that worked was left; null when that cannot be said. */
  async changed(): Promise<ChangedSettings | null> {
    const [{ worked }, names] = [await this.state(), await this.deps.pluginNames()];
    const copy = this.deps.home.settingsOf(worked);
    if ((await this.deps.settings.list(copy)) === null) {
      return null;
    }
    const nameOfPlugin = (id: string): string => names.get(id) ?? id;
    return changedSince({ copy, places: this.deps.places, cipher: this.deps.cipher, nameOfPlugin });
  }

  /** Writes the names of what was changed for the helper, which cannot compare. */
  async noteChanged(): Promise<void> {
    const { running, worked } = await this.state();
    const { home } = this.deps;
    const changed = sameSetup(running, worked) ? null : await this.changed().catch(() => null); // without the names the helper says that they are unknown
    await this.inTurn(() => (changed === null ? home.disk.remove(home.changedSettings) : home.disk.write(home.changedSettings, changedFile(changed))));
  }

  /** The owner accepts the running version: the way back now leads to it. */
  accept(): Promise<void> {
    return this.inTurn(async () => {
      const state = await this.keepRunning(await this.current());
      const next = { ...state, worked: state.running, problem: null };
      await this.save(next);
      await this.layWayBack(next);
      await this.clear(next);
    });
  }

  /** Rejects when the files that the way back needs are not what they were. */
  async checkWayBack(): Promise<void> {
    const { running, worked } = await this.state();
    await this.deps.packages.check(worked, partsBetween(running, worked));
  }

  /** Drey is about to end: the version comes in once it has. False when the helper did not start; then nothing changes. */
  install(receipt: VersionReceipt): Promise<boolean> {
    return this.inTurn(async () => {
      const state = await this.current();
      const at = this.deps.now();
      const [from, to] = [state.running, withReceipt(state.running, receipt, at)];
      const noted = await this.deps.packages.keep({ ...to, installer: from.drey === to.drey ? from.installer : to.installer }, { runs: false });
      await this.deps.settings.take(this.deps.home.settingsOf(from));
      const worked = sameSetup(state.worked, from) ? { ...from, until: at.toISOString() } : state.worked;
      const way: WayBack = { worked, possible: await this.canReturn(noted, worked) };
      const change = this.changeOf('install', from, noted);
      await this.lay(this.deps.home.wayBack, await this.orderBack(way.possible ? this.changeOf('back', noted, worked) : null, noted));
      return this.start(change, way);
    });
  }

  goBack(): Promise<boolean> {
    return this.inTurn(async () => {
      const { running, worked } = await this.current();
      return this.start(this.changeOf('back', running, worked), null);
    });
  }

  /** Notes for the next start why a change did not begin. */
  failed(problem: string): Promise<void> {
    return this.inTurn(async () => {
      await this.save({ ...(await this.current()), problem, partly: false });
    });
  }

  /** Why the last change was not finished, once: it is told at the start. */
  takeProblem(): Promise<{ readonly text: string; readonly partly: boolean } | null> {
    return this.inTurn(async () => {
      const state = await this.deps.home.state();
      if (state === null || state.problem === null) {
        return null;
      }
      await this.deps.home.saveState({ ...state, problem: null });
      return { text: state.problem, partly: state.partly === true };
    });
  }

  /** The Drey that a change brought is up: its helper need not ask. */
  async up(): Promise<void> {
    for (;;) {
      try {
        return await this.inTurn(() => writeReport(this.deps.home, this.deps.now()));
      } catch (error) {
        // The disk may be full. A helper that waits would ask although Drey is there.
        if (!(await this.deps.home.helperWorks().catch(() => false))) throw error;
        await pause(REPORT_AGAIN_MS);
      }
    }
  }

  private get places(): OrderPlaces {
    return this.deps;
  }

  private changeOf(kind: VersionChange['kind'], from: Setup, to: Setup): VersionChange {
    const at = this.deps.now().toISOString();
    return { id: `${at.replace(/\D/g, '').slice(0, 14)}-${randomBytes(3).toString('hex')}`, kind, at, from, to };
  }

  private async start(change: VersionChange, way: WayBack | null): Promise<boolean> {
    const { home, packages, helper } = this.deps;
    await packages.check(change.to, partsBetween(change.from, change.to));
    await writeReport(this.deps.home, this.deps.now()); // the helper of the change before may still wait for it
    await helper.lay();
    await this.lay(home.order, changeOrder(change, way, this.places));
    await home.saveChange(change);
    if (await helper.start(process.pid)) {
      return true;
    }
    await home.dropChange();
    return false;
  }

  private async look(): Promise<{ readonly noted: VersionState | null; readonly seen: VersionState }> {
    const { home, drey, now, packages } = this.deps;
    if ((await home.change()) !== null) {
      throw new UnfinishedError(home.folder, 'a change is not finished');
    }
    const [noted, manifests] = [await home.state(), await this.deps.manifests()];
    return { noted, seen: await seenState(noted, { drey, manifests, now, isInstalled: async (id) => (await packages.installed(id)) !== null }) };
  }

  /** What runs and what worked, noted when that is new: a step that changes something begins with it. */
  private async current(): Promise<VersionState> {
    const { noted, seen } = await this.look();
    return seen === noted ? seen : this.save(seen);
  }

  private async save(state: VersionState): Promise<VersionState> {
    await this.deps.home.saveState(state);
    return state;
  }

  /** What worked cannot come back, and what runs is no version of the owner's: then the way back begins with it. */
  private async leadsNowhere({ running, worked }: VersionState): Promise<boolean> {
    return cameAnotherWay(running) && !sameSetup(running, worked) && !(await this.canReturn(running, worked));
  }

  /** The state with the plugins of the receipt in every setup: from now on they go back with Drey. */
  private async tracking({ parts }: VersionReceipt): Promise<VersionState> {
    const [state, manifests] = [await this.current(), await this.deps.manifests()];
    const plugins = Object.fromEntries(parts.filter(({ kind }) => kind === 'plugin').flatMap(({ id }) => installedAs(manifests, id)));
    const withThem = (setup: Setup): Setup => ({ ...setup, plugins: { ...plugins, ...setup.plugins } });
    return { ...state, running: withThem(state.running), worked: withThem(state.worked) };
  }

  /** Puts the installer and the packages of what runs aside, and notes them. */
  private async keepRunning(state: VersionState): Promise<VersionState> {
    const running = await this.deps.packages.keep(state.running);
    return this.save({ ...state, running, worked: sameSetup(state.running, state.worked) ? running : await this.deps.packages.keep(state.worked, { runs: false }) });
  }

  private async canReturn(running: Setup, worked: Setup): Promise<boolean> {
    if (sameSetup(running, worked)) {
      return false;
    }
    const { installer, plugins } = partsBetween(running, worked);
    return (!installer || worked.installer !== null) && plugins.every((id) => worked.plugins[id]?.hash != null) && (await this.deps.settings.list(this.deps.home.settingsOf(worked))) !== null;
  }

  private async layWayBack({ running, worked }: VersionState): Promise<void> {
    const change = (await this.canReturn(running, worked)) ? this.changeOf('back', running, worked) : null;
    await this.lay(this.deps.home.wayBack, await this.orderBack(change, running));
  }

  private async orderBack(change: VersionChange | null, running: Setup): Promise<HelperOrder> {
    if (change === null) {
      return sameOrder(running, this.places);
    }
    return wayBackOrder(change, await this.deps.packages.contents(change.to, partsBetween(change.from, change.to).plugins), this.places);
  }

  private lay(file: string, order: HelperOrder): Promise<void> {
    return this.deps.home.disk.write(file, `${JSON.stringify(order, null, 2)}\n`);
  }

  /** At most three versions stay: what runs, what worked, and the one that waits for the answer. */
  private async clear({ running, worked }: VersionState): Promise<void> {
    const { home, packages } = this.deps;
    await packages.clear([running, worked, ...(this.coming === null ? [] : [withReceipt(running, this.coming, this.deps.now())])]);
    const names = new Set([running, worked].map(({ id }) => id));
    for (const name of await fsp.readdir(home.setups).catch(() => [])) {
      if (!names.has(name)) {
        await home.disk.remove(path.join(home.setups, name));
      }
    }
  }

  private inTurn<T>(step: () => Promise<T>): Promise<T> {
    const next = this.turn.then(step, step);
    this.turn = next.catch(() => undefined);
    return next;
  }
}
