import { promises as fsp } from 'node:fs';
import * as path from 'node:path';
import type { MessageKey } from '../../shared/i18n';
import { ChangedFileError, type KeptPackages } from './kept-packages';
import type { SettingsCopy } from './settings-copy';
import { partsBetween, type Setup, type VersionChange, type VersionState } from './setup';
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
export type Settled = 'nothing' | 'done' | 'dropped' | 'underway';

/**
 * Finishes the change of a version at the start of Drey, before it reads a setting or a plugin. The program was exchanged
 * by its installer; what is left are the plugins, on a way back the settings, and the note of what runs now. Every step
 * leaves something whole and may be done twice, and the change itself is removed last: a start after a cut begins again.
 */
export class ChangeSettlement {
  constructor(private readonly deps: SettlementDeps) {}

  async settle(): Promise<Settled> {
    const { home } = this.deps;
    const change = await home.change();
    if (change === null) {
      return 'nothing';
    }
    const state = await home.state();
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
      const version = error instanceof ChangedFileError ? error.message : change.to.label;
      return this.halfDone(change, state, this.deps.t('own_versions.problem.changed_file', { version }));
    }
    await this.finish(change, state);
    return 'done';
  }

  private async finish(change: VersionChange, state: VersionState): Promise<void> {
    const { home, packages, settings, installPlugin } = this.deps;
    const back = change.kind === 'back';
    const aside = path.join(home.putAside, change.id);
    if (back && (await settings.list(aside)) === null) {
      await settings.take(aside); // once: after a cut these may be the older ones already
    }
    for (const id of partsBetween(change.from, change.to).plugins) {
      await installPlugin(id, packages.pluginPath(id, change.to.plugins[id]!));
    }
    const problem = back ? await this.returnSettings(change.to) : null;
    await home.saveState(this.after(change, state, problem));
    await home.dropChange();
    await this.clearPutAside();
  }

  private async returnSettings(to: Setup): Promise<string | null> {
    const copy = this.deps.home.settingsOf(to);
    await this.deps.settings.giveBack(copy);
    const rested = await this.deps.whileServiceRests(() => this.deps.settings.giveBackService(copy));
    return rested ? null : this.deps.t('own_versions.problem.service_settings');
  }

  private after({ id, kind, from, to }: VersionChange, state: VersionState, problem: string | null): VersionState {
    const at = this.deps.now().toISOString();
    const running: Setup = { ...to, since: at, until: null };
    const left = kind === 'back' && from.receipt !== null ? [...new Set([...state.left, from.receipt])] : state.left;
    const worked = kind === 'back' ? running : state.worked.id === from.id ? { ...from, until: at } : state.worked;
    return { running, worked, left, problem, unreported: id };
  }

  /** The program is the new one already, and a package is not what it was: what is there stays. */
  private async halfDone(change: VersionChange, state: VersionState, problem: string): Promise<Settled> {
    if (change.from.drey === change.to.drey) {
      return this.drop(state, problem);
    }
    const plugins = { ...change.to.plugins, ...change.from.plugins };
    await this.deps.home.saveState(this.after({ ...change, to: { ...change.to, plugins } }, state, problem));
    await this.deps.home.dropChange();
    return 'dropped';
  }

  private async drop(state: VersionState, problem: string): Promise<Settled> {
    await this.deps.home.saveState({ ...state, problem });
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
