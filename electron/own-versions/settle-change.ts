import { promises as fsp } from 'node:fs';
import * as path from 'node:path';
import type { MessageKey } from '../../shared/i18n';
import { causeOf } from './change-cause';
import { ChangedFileError, type KeptPackages } from './kept-packages';
import type { SettingsCopy } from './settings-copy';
import { partsBetween, plainSetup, type Setup, type SetupPlugin, type VersionChange, type VersionState } from './setup';
import { DamagedError, isThere } from './version-files';
import type { VersionsHome } from './versions-home';

/** How many copies of settings that a way back replaced stay. */
const PUT_ASIDE_KEPT = 3;

export interface SettlementDeps {
  readonly home: VersionsHome;
  readonly packages: KeptPackages;
  readonly settings: SettingsCopy;
  /** The version of the Drey that starts. */
  readonly drey: string;
  /** Puts a kept package in place of the installed plugin. */
  readonly installPlugin: (id: string, kept: string) => Promise<void>;
  /** Changes the settings of Drey Service while it cannot start; false when one runs. */
  readonly whileServiceRests: (write: () => Promise<void>) => Promise<boolean>;
  readonly t: (key: MessageKey, params?: Record<string, string | number>) => string;
  readonly now: () => Date;
  readonly log: (message: string) => void;
}

/** `underway`: an installation is not done yet, so this Drey must not start now. */
export type Settled = 'nothing' | 'done' | 'dropped' | 'underway' | 'as_it_is';

/** What the owner decides when the change cannot be finished. */
export type StuckAnswer = 'again' | 'as_it_is';

/**
 * Finishes the change of a version at the start of Drey, before it reads a setting or a plugin. The program was exchanged
 * by its installer; what is left are the plugins, on a way back the settings, and the note of what runs now. Every step
 * leaves something whole and may be done twice, and the change itself is removed last: a start after a cut begins again.
 */
export class ChangeSettlement {
  constructor(private readonly deps: SettlementDeps) {}

  /** Settles, and asks as long as that fails: a start never ends without a word. `ask` is told the cause. */
  async settleOrAsk(ask: (cause: string) => Promise<StuckAnswer>): Promise<Settled> {
    for (;;) {
      try {
        return await this.settle();
      } catch (error) {
        this.deps.log(`the change is not finished: ${String(error)}`);
        if ((await ask(causeOf(error, this.deps.t))) === 'as_it_is') {
          await this.startAsItIs().catch((again: unknown) => {
            this.deps.log(`the change stays for the next start: ${String(again)}`);
            return this.keepPutAside();
          });
          return 'as_it_is';
        }
      }
    }
  }

  /**
   * The change stays, but Drey runs meanwhile and settings may be changed. What was put aside gets another name, so that
   * the next start puts those of then aside too. A new name needs no space on the disk.
   */
  private async keepPutAside(): Promise<void> {
    const { home, now } = this.deps;
    const change = await home.change().catch(() => null);
    const aside = change === null ? null : path.join(home.putAside, change.id);
    if (aside !== null && (await isThere(aside))) {
      await home.disk.move(aside, `${aside}-${now().getTime()}`);
    }
  }

  /**
   * Drops the change and notes what is really there. Nothing is called working that was not: what was half exchanged is a
   * setup of its own. Rejects before it drops anything when it cannot tell, and the next start asks again.
   */
  private async startAsItIs(): Promise<void> {
    const { home, packages, drey, now } = this.deps;
    const change = await home.change().catch(() => null);
    const state = await home.state();
    if (state !== null) {
      const plugins: Record<string, SetupPlugin> = {};
      for (const id of Object.keys({ ...state.running.plugins, ...change?.from.plugins, ...change?.to.plugins })) {
        const plugin = await packages.installed(id);
        if (plugin !== null) plugins[id] = plugin;
      }
      const isThis = (setup: Setup): boolean => setup.drey === drey && Object.keys(setup.plugins).length === Object.keys(plugins).length && Object.entries(plugins).every(([id, { version }]) => setup.plugins[id]?.version === version);
      const found = change === null ? undefined : [change.to, change.from].find(isThis);
      const whole = change?.kind === 'install' && found !== undefined; // an installation touches no settings
      const at = now().toISOString();
      const running = whole ? { ...found, since: found.since ?? at } : { ...(found ?? plainSetup(drey, plugins, now())), id: `as-it-is-${now().getTime()}`, since: at, until: null };
      const left = whole && found.id === change.to.id && state.worked.id === change.from.id;
      await home.saveState({ ...state, running, worked: left ? { ...change.from, until: at } : state.worked, problem: null });
    }
    await home.dropChange();
  }

  async settle(): Promise<Settled> {
    const { home } = this.deps;
    const change = await home.change();
    if (change === null) {
      return 'nothing';
    }
    const state = await this.notesFor(change);
    if (state === null) {
      await home.dropChange();
      return 'dropped';
    }
    if (change.to.drey !== this.deps.drey) {
      if (await home.helperWorks()) {
        return 'underway';
      }
      return this.drop(state, this.deps.t('own_versions.problem.not_installed', { version: change.to.label }));
    }
    try {
      await this.deps.packages.check(change.to, { installer: false, plugins: partsBetween(change.from, change.to).plugins });
    } catch (error) {
      this.deps.log(`own versions: ${String(error)}`);
      if (!(error instanceof ChangedFileError)) {
        throw error;
      }
      return this.withoutPlugins(change, state, error.message);
    }
    await this.finish(change, state, partsBetween(change.from, change.to).plugins);
    return 'done';
  }

  /**
   * What is noted. A way back needs no notes: the change names what ran and what worked. So damaged ones do not keep it
   * from its end, and Drey does not ask at every start. Of an installation only the notes know which version worked.
   */
  private async notesFor(change: VersionChange): Promise<VersionState | null> {
    const { home, log } = this.deps;
    try {
      return await home.state();
    } catch (error) {
      if (!(error instanceof DamagedError) || change.kind !== 'back') {
        throw error;
      }
      log(`own versions: ${String(error)}`);
      await home.keepDamaged();
      return { running: change.from, worked: change.to, left: [], problem: null };
    }
  }

  private async finish(change: VersionChange, state: VersionState, plugins: readonly string[], missing?: string): Promise<void> {
    const { home, packages, settings, installPlugin } = this.deps;
    const back = change.kind === 'back';
    const aside = path.join(home.putAside, change.id);
    if (back && (await settings.list(aside)) === null) {
      await settings.take(aside); // once: after a cut these may be the older ones already
    }
    for (const id of plugins) {
      await installPlugin(id, packages.pluginPath(id, change.to.plugins[id]!));
    }
    const problem = back ? await this.returnSettings(change.to) : null;
    await home.saveState(missing === undefined ? { ...this.after(change, state, problem), partly: problem !== null } : this.afterPart(change, state, missing));
    await home.dropChange();
    await this.clearPutAside().catch((error: unknown) => this.deps.log(`own versions: ${String(error)}`));
  }

  private async returnSettings(to: Setup): Promise<string | null> {
    const copy = this.deps.home.settingsOf(to);
    await this.deps.settings.giveBack(copy);
    const rested = await this.deps.whileServiceRests(() => this.deps.settings.giveBackService(copy));
    return rested ? null : this.deps.t('own_versions.problem.service_settings');
  }

  private after({ kind, from, to }: VersionChange, state: VersionState, problem: string | null): VersionState {
    const at = this.deps.now().toISOString();
    const running: Setup = { ...to, since: at, until: null };
    const left = kind === 'back' && from.receipt !== null ? [...new Set([...state.left, from.receipt])] : state.left;
    const worked = kind === 'back' ? running : state.worked.id === from.id ? { ...from, until: at } : state.worked;
    return { running, worked, left, problem };
  }

  /** A package is not what it was. The program may be exchanged already: then its settings go with it, and the plugins that are there stay. */
  private async withoutPlugins(change: VersionChange, state: VersionState, missing: string): Promise<Settled> {
    if (change.from.drey === change.to.drey) {
      return this.drop(state, this.deps.t('own_versions.problem.changed_file', { version: missing }));
    }
    await this.finish(change, state, [], missing);
    return 'dropped';
  }

  /** The program came and the plugins did not. A way back does not count as the version that worked then. */
  private afterPart(change: VersionChange, state: VersionState, missing: string): VersionState {
    const { kind, from, to } = change;
    const back = kind === 'back';
    const id = back ? `${to.id}-partly-${this.deps.now().getTime()}` : to.id;
    const problem = this.deps.t(back ? 'own_versions.problem.back_without' : 'own_versions.problem.came_without', { version: to.label, plugin: missing });
    const next = this.after({ ...change, to: { ...to, id, plugins: { ...to.plugins, ...from.plugins } } }, state, problem);
    return { ...next, worked: back ? state.worked : next.worked, partly: true };
  }

  private async drop(state: VersionState, problem: string): Promise<Settled> {
    await this.deps.home.saveState({ ...state, problem, partly: false });
    await this.deps.home.dropChange();
    return 'dropped';
  }

  private async clearPutAside(): Promise<void> {
    const { home } = this.deps;
    const names = (await fsp.readdir(home.putAside).catch(() => [])).sort();
    for (const name of names.slice(0, -PUT_ASIDE_KEPT)) {
      await home.disk.remove(path.join(home.putAside, name));
    }
  }
}
